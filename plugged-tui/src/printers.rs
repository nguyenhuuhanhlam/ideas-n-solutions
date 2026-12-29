//! Printers on this computer: name, driver, port, status.
//!
//! Windows reads the spooler directly (EnumPrintersW /
//! EnumPrinterDriversW level 6 / GetDefaultPrinterW in winspool.drv) â€” no
//! PowerShell, no WMI. Rename goes through OpenPrinterW +
//! SetPrinterW level 2 with the name pointer patched, which needs
//! PRINTER_ACCESS_ADMINISTER; failure is reported, never a crash.
//! macOS / Linux read CUPS (`lpstat`), where queues cannot truly be
//! renamed, so rename reports unsupported there.

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PrinterState {
    Ready,
    Offline,
    Error,
    Other(String),
}

impl PrinterState {
    pub fn label(&self) -> &str {
        match self {
            PrinterState::Ready => "READY",
            PrinterState::Offline => "OFFLINE",
            PrinterState::Error => "ERROR",
            PrinterState::Other(s) => s.as_str(),
        }
    }
}

/// Full driver record for one printer (Windows DRIVER_INFO_6, or the
/// CUPS PPD on macOS/Linux). Empty fields are omitted in the UI.
#[derive(Clone, Debug, Default)]
pub struct DriverInfo {
    /// Driver model version on Windows ("v3" / "v4").
    pub model: String,
    /// Four-part driver version number, e.g. "10.0.26100.10248".
    pub version_number: String,
    /// Driver date, YYYY-MM-DD.
    pub date: String,
    pub provider: String,
    pub manufacturer: String,
    pub environment: String,
    pub driver_file: String,
    pub config_file: String,
    pub data_file: String,
    pub help_file: String,
    pub monitor: String,
    pub default_datatype: String,
    pub oem_url: String,
    pub hardware_id: String,
    /// CUPS only: path of the queue's PPD file.
    pub ppd_path: String,
    /// CUPS only: *ModelName / *NickName from the PPD.
    pub make_model: String,
}

/// dwlDriverVersion packs four u16 parts, most significant first:
/// 0x000A_0000_65F4_2808 -> "10.0.26100.10248".
pub fn format_driver_version(v: u64) -> String {
    if v == 0 {
        return String::new();
    }
    format!(
        "{}.{}.{}.{}",
        (v >> 48) & 0xffff,
        (v >> 32) & 0xffff,
        (v >> 16) & 0xffff,
        v & 0xffff
    )
}

/// FILETIME (100 ns ticks since 1601-01-01) -> "YYYY-MM-DD".
pub fn format_filetime(ticks: u64) -> String {
    if ticks == 0 {
        return String::new();
    }
    let days = (ticks / 864_000_000_000) as i64 - 134_774; // 1601 -> 1970
                                                           // Civil-from-days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    if !(1990..=2100).contains(&y) {
        return String::new();
    }
    format!("{y:04}-{m:02}-{d:02}")
}

#[derive(Clone, Debug)]
pub struct Printer {
    pub name: String,
    pub driver: String,
    /// Driver model version on Windows ("v3" / "v4"), when known.
    pub driver_version: Option<String>,
    pub port: String,
    pub state: PrinterState,
    /// Raw status words (paused, paper out, â€¦), empty when ready.
    pub status_detail: String,
    pub is_default: bool,
    pub shared: bool,
    pub share_name: String,
    pub location: String,
    pub comment: String,
    pub jobs: u32,
    pub print_processor: String,
    pub datatype: String,
    pub driver_info: DriverInfo,
}

impl Printer {
    pub fn driver_label(&self) -> String {
        match &self.driver_version {
            Some(v) if !self.driver.is_empty() => format!("{} ({v})", self.driver),
            _ => self.driver.clone(),
        }
    }
}

/// Names Windows refuses for a printer queue.
pub fn valid_new_name(name: &str) -> Result<String, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Printer name cannot be empty".into());
    }
    if name.chars().count() > 220 {
        return Err("Printer name is too long (max 220 characters)".into());
    }
    if name.chars().any(|c| {
        matches!(
            c,
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '!'
        )
    }) {
        return Err("Printer name cannot contain \\ / : * ? \" < > | !".into());
    }
    Ok(name)
}

pub fn list() -> Vec<Printer> {
    #[cfg(windows)]
    {
        windows_impl::list()
    }
    #[cfg(not(windows))]
    {
        cups_impl::list()
    }
}

/// Rename a printer queue. Err carries a message fit for the status
/// line (access denied is the common case: it needs admin rights).
pub fn rename(old: &str, new: &str) -> Result<(), String> {
    let new = valid_new_name(new)?;
    #[cfg(windows)]
    {
        windows_impl::rename(old, &new)
    }
    #[cfg(not(windows))]
    {
        let _ = old;
        Err(
            "Renaming a CUPS queue is not supported â€” delete and re-add it in system settings"
                .into(),
        )
    }
}

#[cfg(windows)]
mod windows_impl {
    use super::{Printer, PrinterState};
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    type Handle = *mut core::ffi::c_void;

    #[link(name = "winspool")]
    extern "system" {
        fn EnumPrintersW(
            flags: u32,
            name: *const u16,
            level: u32,
            buf: *mut u8,
            cb_buf: u32,
            needed: *mut u32,
            returned: *mut u32,
        ) -> i32;
        fn EnumPrinterDriversW(
            name: *const u16,
            environment: *const u16,
            level: u32,
            buf: *mut u8,
            cb_buf: u32,
            needed: *mut u32,
            returned: *mut u32,
        ) -> i32;
        fn GetDefaultPrinterW(buf: *mut u16, size: *mut u32) -> i32;
        fn OpenPrinterW(name: *const u16, printer: *mut Handle, defaults: *mut u8) -> i32;
        fn GetPrinterW(
            printer: Handle,
            level: u32,
            buf: *mut u8,
            cb_buf: u32,
            needed: *mut u32,
        ) -> i32;
        fn SetPrinterW(printer: Handle, level: u32, buf: *mut u8, command: u32) -> i32;
        fn ClosePrinter(printer: Handle) -> i32;
        fn GetLastError() -> u32;
    }

    const PRINTER_ENUM_LOCAL: u32 = 0x0000_0002;
    const PRINTER_ENUM_CONNECTIONS: u32 = 0x0000_0004;
    /// PRINTER_INFO_2W size on 64-bit (13 pointers + 8 u32, padded).
    const INFO2_SIZE: usize = 136;

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain([0]).collect()
    }

    unsafe fn wstr(ptr: *const u16) -> String {
        if ptr.is_null() {
            return String::new();
        }
        let mut len = 0usize;
        while *ptr.add(len) != 0 && len < 4096 {
            len += 1;
        }
        String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len))
    }

    unsafe fn ptr_at(buf: *const u8, offset: usize) -> *const u16 {
        *(buf.add(offset) as *const *const u16)
    }
    unsafe fn u32_at(buf: *const u8, offset: usize) -> u32 {
        *(buf.add(offset) as *const u32)
    }

    fn default_printer() -> String {
        unsafe {
            let mut size: u32 = 0;
            GetDefaultPrinterW(std::ptr::null_mut(), &mut size);
            if size == 0 {
                return String::new();
            }
            let mut buf = vec![0u16; size as usize];
            if GetDefaultPrinterW(buf.as_mut_ptr(), &mut size) == 0 {
                return String::new();
            }
            wstr(buf.as_ptr())
        }
    }

    /// Driver name -> full DRIVER_INFO_6 record. 64-bit layout:
    /// cVersion u32, padding, 10 pointers, FILETIME, u64 version,
    /// 4 pointers = 136 bytes.
    fn driver_infos() -> std::collections::HashMap<String, super::DriverInfo> {
        const DRIVER6_SIZE: usize = 136;
        let mut out: std::collections::HashMap<String, super::DriverInfo> =
            std::collections::HashMap::new();
        unsafe {
            let (mut needed, mut returned) = (0u32, 0u32);
            EnumPrinterDriversW(
                std::ptr::null(),
                std::ptr::null(),
                6,
                std::ptr::null_mut(),
                0,
                &mut needed,
                &mut returned,
            );
            if needed == 0 {
                return out;
            }
            let mut buf = vec![0u8; needed as usize];
            if EnumPrinterDriversW(
                std::ptr::null(),
                std::ptr::null(),
                6,
                buf.as_mut_ptr(),
                needed,
                &mut needed,
                &mut returned,
            ) == 0
            {
                return out;
            }
            for i in 0..returned as usize {
                let base = buf.as_ptr().add(i * DRIVER6_SIZE);
                let name = wstr(ptr_at(base, 8));
                if name.is_empty() {
                    continue;
                }
                let model = u32_at(base, 0);
                let info = super::DriverInfo {
                    model: if model > 0 {
                        format!("v{model}")
                    } else {
                        String::new()
                    },
                    environment: wstr(ptr_at(base, 16)),
                    driver_file: wstr(ptr_at(base, 24)),
                    data_file: wstr(ptr_at(base, 32)),
                    config_file: wstr(ptr_at(base, 40)),
                    help_file: wstr(ptr_at(base, 48)),
                    monitor: wstr(ptr_at(base, 64)),
                    default_datatype: wstr(ptr_at(base, 72)),
                    date: super::format_filetime(*(base.add(88) as *const u64)),
                    version_number: super::format_driver_version(*(base.add(96) as *const u64)),
                    manufacturer: wstr(ptr_at(base, 104)),
                    oem_url: wstr(ptr_at(base, 112)),
                    hardware_id: wstr(ptr_at(base, 120)),
                    provider: wstr(ptr_at(base, 128)),
                    ppd_path: String::new(),
                    make_model: String::new(),
                };
                // Same driver name can exist per environment (x64 + x86);
                // keep the x64 record for this 64-bit build.
                let keep_existing = out
                    .get(&name)
                    .is_some_and(|old| old.environment.contains("x64"))
                    && !info.environment.contains("x64");
                if !keep_existing {
                    out.insert(name, info);
                }
            }
        }
        out
    }

    fn status_words(status: u32, attributes: u32) -> (PrinterState, String) {
        // PRINTER_STATUS_* / PRINTER_ATTRIBUTE_WORK_OFFLINE
        const OFFLINE: u32 = 0x0000_0080;
        const NOT_AVAILABLE: u32 = 0x0000_1000;
        const WORK_OFFLINE: u32 = 0x0000_0400;
        const ERROR_BITS: u32 = 0x0000_0002  // error
            | 0x0000_0008  // paper jam
            | 0x0000_0010  // paper out
            | 0x0000_0040  // paper problem
            | 0x0000_0800  // output bin full
            | 0x0004_0000  // no toner
            | 0x0010_0000  // user intervention
            | 0x0020_0000  // out of memory
            | 0x0040_0000; // door open
        let words: [(u32, &str); 14] = [
            (0x0000_0001, "paused"),
            (0x0000_0002, "error"),
            (0x0000_0004, "pending deletion"),
            (0x0000_0008, "paper jam"),
            (0x0000_0010, "paper out"),
            (0x0000_0020, "manual feed"),
            (0x0000_0040, "paper problem"),
            (OFFLINE, "offline"),
            (0x0000_0200, "busy"),
            (0x0000_0400, "printing"),
            (NOT_AVAILABLE, "not available"),
            (0x0001_0000, "warming up"),
            (0x0002_0000, "toner low"),
            (0x0004_0000, "no toner"),
        ];
        let mut detail: Vec<&str> = words
            .iter()
            .filter(|(bit, _)| status & bit != 0)
            .map(|(_, w)| *w)
            .collect();
        if attributes & WORK_OFFLINE != 0 && !detail.contains(&"offline") {
            detail.push("work offline");
        }
        let state = if status & ERROR_BITS != 0 {
            PrinterState::Error
        } else if status & (OFFLINE | NOT_AVAILABLE) != 0 || attributes & WORK_OFFLINE != 0 {
            PrinterState::Offline
        } else if status == 0 {
            PrinterState::Ready
        } else {
            PrinterState::Other(detail.first().copied().unwrap_or("busy").to_uppercase())
        };
        (state, detail.join(", "))
    }

    pub fn list() -> Vec<Printer> {
        let default = default_printer();
        let infos = driver_infos();
        let mut out = Vec::new();
        unsafe {
            let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
            let (mut needed, mut returned) = (0u32, 0u32);
            EnumPrintersW(
                flags,
                std::ptr::null(),
                2,
                std::ptr::null_mut(),
                0,
                &mut needed,
                &mut returned,
            );
            if needed == 0 {
                return out;
            }
            let mut buf = vec![0u8; needed as usize];
            if EnumPrintersW(
                flags,
                std::ptr::null(),
                2,
                buf.as_mut_ptr(),
                needed,
                &mut needed,
                &mut returned,
            ) == 0
            {
                return out;
            }
            for i in 0..returned as usize {
                let base = buf.as_ptr().add(i * INFO2_SIZE);
                // PRINTER_INFO_2W pointer fields, then u32 fields.
                let name = wstr(ptr_at(base, 8));
                if name.is_empty() {
                    continue;
                }
                let driver = wstr(ptr_at(base, 32));
                let attributes = u32_at(base, 104);
                let status = u32_at(base, 124); // after Attributes/Priority/â€¦/UntilTime
                let (state, detail) = status_words(status, attributes);
                let driver_info = infos.get(&driver).cloned().unwrap_or_default();
                out.push(Printer {
                    is_default: !default.is_empty() && name.eq_ignore_ascii_case(&default),
                    driver_version: if driver_info.model.is_empty() {
                        None
                    } else {
                        Some(driver_info.model.clone())
                    },
                    print_processor: wstr(ptr_at(base, 72)),
                    datatype: wstr(ptr_at(base, 80)),
                    driver_info,
                    name,
                    driver,
                    port: wstr(ptr_at(base, 24)),
                    state,
                    status_detail: detail,
                    shared: attributes & 0x0000_0008 != 0,
                    share_name: wstr(ptr_at(base, 16)),
                    location: wstr(ptr_at(base, 48)),
                    comment: wstr(ptr_at(base, 40)),
                    jobs: u32_at(base, 128),
                });
            }
        }
        out.sort_by(|a, b| {
            b.is_default
                .cmp(&a.is_default)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        out
    }

    pub fn rename(old: &str, new: &str) -> Result<(), String> {
        unsafe {
            // PRINTER_DEFAULTS { pDatatype, pDevMode, DesiredAccess }
            let mut defaults = [0usize; 3];
            defaults[2] = 0x000F_000C; // PRINTER_ALL_ACCESS
            let old_w = wide(old);
            let mut handle: Handle = std::ptr::null_mut();
            if OpenPrinterW(
                old_w.as_ptr(),
                &mut handle,
                defaults.as_mut_ptr() as *mut u8,
            ) == 0
            {
                return Err(error_message("open printer", GetLastError()));
            }
            let result = (|| {
                let mut needed: u32 = 0;
                GetPrinterW(handle, 2, std::ptr::null_mut(), 0, &mut needed);
                if needed == 0 {
                    return Err(error_message("read printer", GetLastError()));
                }
                let mut buf = vec![0u8; needed as usize];
                if GetPrinterW(handle, 2, buf.as_mut_ptr(), needed, &mut needed) == 0 {
                    return Err(error_message("read printer", GetLastError()));
                }
                let new_w = wide(new);
                // Patch pPrinterName (offset 8 in PRINTER_INFO_2W).
                *(buf.as_mut_ptr().add(8) as *mut *const u16) = new_w.as_ptr();
                if SetPrinterW(handle, 2, buf.as_mut_ptr(), 0) == 0 {
                    return Err(error_message("rename printer", GetLastError()));
                }
                Ok(())
            })();
            ClosePrinter(handle);
            result
        }
    }

    fn error_message(what: &str, code: u32) -> String {
        match code {
            5 => format!("Cannot {what}: access denied â€” renaming needs administrator rights"),
            1801 => format!("Cannot {what}: invalid printer name"),
            1797 => format!("Cannot {what}: unknown printer driver"),
            _ => format!("Cannot {what}: Windows error {code}"),
        }
    }
}

#[cfg(not(windows))]
mod cups_impl {
    use super::{Printer, PrinterState};
    use std::process::Command;

    fn run(args: &[&str]) -> String {
        Command::new("lpstat")
            .args(args)
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
            .unwrap_or_default()
    }

    /// (driver label, DriverInfo) from the queue's PPD file.
    fn ppd_info(name: &str) -> (String, super::DriverInfo) {
        let mut info = super::DriverInfo::default();
        for dir in ["/etc/cups/ppd", "/private/etc/cups/ppd"] {
            let path = format!("{dir}/{name}.ppd");
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            info.ppd_path = path;
            for line in text.lines() {
                let value = |key: &str| {
                    line.strip_prefix(key)
                        .map(|rest| rest.trim().trim_matches('"').trim().to_string())
                        .filter(|v| !v.is_empty())
                };
                if info.make_model.is_empty() {
                    if let Some(v) = value("*NickName:").or_else(|| value("*ModelName:")) {
                        info.make_model = v;
                    }
                }
                if info.manufacturer.is_empty() {
                    if let Some(v) = value("*Manufacturer:") {
                        info.manufacturer = v;
                    }
                }
                if info.version_number.is_empty() {
                    if let Some(v) = value("*cupsVersion:") {
                        info.version_number = v;
                    }
                }
            }
            break;
        }
        (info.make_model.clone(), info)
    }

    pub fn list() -> Vec<Printer> {
        // lpstat -d: "system default destination: NAME"
        let default = run(&["-d"])
            .split(':')
            .nth(1)
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        // lpstat -v: "device for NAME: URI"
        let mut ports = std::collections::HashMap::new();
        for line in run(&["-v"]).lines() {
            if let Some(rest) = line.strip_prefix("device for ") {
                if let Some((name, uri)) = rest.split_once(':') {
                    ports.insert(name.trim().to_string(), uri.trim().to_string());
                }
            }
        }
        // lpstat -p: "printer NAME is idle.  enabled since â€¦"
        //            "printer NAME disabled since â€¦ - reason"
        let mut out = Vec::new();
        for line in run(&["-p"]).lines() {
            let Some(rest) = line.strip_prefix("printer ") else {
                continue;
            };
            let mut parts = rest.splitn(2, ' ');
            let name = parts.next().unwrap_or_default().to_string();
            let tail = parts.next().unwrap_or_default();
            if name.is_empty() {
                continue;
            }
            let state = if tail.starts_with("disabled") {
                PrinterState::Offline
            } else if tail.contains("is idle") || tail.contains("now printing") {
                PrinterState::Ready
            } else {
                PrinterState::Other("UNKNOWN".into())
            };
            let (driver, driver_info) = ppd_info(&name);
            out.push(Printer {
                is_default: name == default,
                driver,
                print_processor: String::new(),
                datatype: String::new(),
                driver_info,
                driver_version: None,
                port: ports.get(&name).cloned().unwrap_or_default(),
                state,
                status_detail: tail.trim().to_string(),
                shared: false,
                share_name: String::new(),
                location: String::new(),
                comment: String::new(),
                jobs: 0,
                name,
            });
        }
        out.sort_by(|a, b| {
            b.is_default
                .cmp(&a.is_default)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn driver_version_and_date_formatting() {
        // Real values read from the desktop spooler (Get-PrinterDriver).
        assert_eq!(
            format_driver_version(2_814_751_477_606_408),
            "10.0.26100.10248"
        );
        assert_eq!(format_driver_version(844_437_815_033_856), "3.3.0.0");
        assert_eq!(format_driver_version(0), "");
        // 2024-01-15 00:00 UTC as FILETIME ticks.
        assert_eq!(format_filetime(133_497_504_000_000_000), "2024-01-15");
        assert_eq!(format_filetime(0), "");
    }

    #[test]
    fn new_name_validation() {
        assert_eq!(valid_new_name("  Office A3  ").unwrap(), "Office A3");
        assert!(valid_new_name("").is_err());
        assert!(valid_new_name("bad\\name").is_err());
        assert!(valid_new_name("bad/name").is_err());
    }
}
