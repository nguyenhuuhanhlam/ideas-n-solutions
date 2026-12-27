//! Windows-only frame: hidden window + tray icon + clipboard listener.
//!
//! Two notifiers hang off `WM_CLIPBOARDUPDATE`: copied text goes to
//! the translator, a copied image (no text) goes to the QR scanner,
//! each on a worker thread. A hit shows a glass pill (classic tray
//! balloon as fallback); a miss shows nothing. Neither notifier
//! writes the clipboard: only a click on a QR pill copies its link.
//!
//! Loop protection: the hash of the last text *we* wrote (a QR link
//! click, or copy/cut from a settings field) is kept in RAM. A
//! clipboard update whose hash matches it is our own write and is
//! ignored, so it never re-triggers the translator.
//!
//! Stale-result protection: every copy gets a sequence number. Only
//! the newest sequence may show its pill; a slow lookup for an older
//! copy is discarded.
//!
//! Settings: the glass panel (see `settings_glass`) applies and
//! saves immediately; the classic window (see `settings_ui`) is the
//! fallback. Both post `WM_CONFIG_RELOADED` here so the core reloads
//! without a restart.

use crate::config::AppConfig;
use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{
    HANDLE, HGLOBAL, HWND, LPARAM, LRESULT, WPARAM,
};
use windows::Win32::System::DataExchange::{
    AddClipboardFormatListener, CloseClipboard, EmptyClipboard, GetClipboardData,
    IsClipboardFormatAvailable, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{
    GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE,
};
use windows::Win32::UI::Shell::{
    Shell_NotifyIconW, NIIF_INFO, NIIF_NONE, NIM_ADD, NIM_DELETE, NIM_MODIFY, NIF_ICON,
    NIF_INFO,
    NIF_MESSAGE, NIF_TIP, NOTIFYICONDATAW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyWindow,
    DispatchMessageW, GetCursorPos, GetMessageW, LoadIconW, PostMessageW,
    PostQuitMessage, RegisterClassW, SetForegroundWindow, TrackPopupMenu, TranslateMessage,
    HMENU, IDI_APPLICATION, MF_STRING, MSG, TPM_RIGHTBUTTON, WINDOW_EX_STYLE,
    WINDOW_STYLE, WM_COMMAND, WM_DESTROY, WM_USER, WNDCLASSW,
};

const CF_UNICODETEXT: u32 = 13;
const CF_DIB: u32 = 8;
const CF_DIBV5: u32 = 17;
const WM_CLIPBOARDUPDATE: u32 = 0x031D;
const WM_RBUTTONUP: u32 = 0x0205;
const WM_LBUTTONDBLCLK: u32 = 0x0203;
// Tray balloon notifications (NIN_BALLOONSHOW/HIDE/TIMEOUT/USERCLICK).
const NIN_BALLOONUSERCLICK: u32 = 0x0405;
const NIN_BALLOONTIMEOUT: u32 = 0x0404;
const WM_TRAY: u32 = WM_USER + 1;
const WM_NOTIFIER_RESULT: u32 = WM_USER + 2;
pub const WM_CONFIG_RELOADED: u32 = WM_USER + 3;
// Developer demo: CLIPTOOL_MENU_DEMO=1 opens the glass menu once at
// startup (near the bottom-right of the work area), so the menu can be
// screenshotted and checked without a human right-clicking the tray.
const WM_MENU_DEMO: u32 = WM_USER + 4;
const WM_PILL_DEMO: u32 = WM_USER + 6;
const WM_SETTINGS_DEMO: u32 = WM_USER + 7;
/// Settings wrote the clipboard itself (copy/cut from a text field):
/// wparam carries the hash so the translator ignores our own write.
pub const WM_GUARD_HASH: u32 = WM_USER + 8;

const MENU_PAUSE: usize = 1001;
const MENU_SETTINGS: usize = 1002;
const MENU_QUIT: usize = 1003;

struct State {
    config: AppConfig,
    config_path: std::path::PathBuf,
    paused: bool,
    last_written_hash: u64,
    seq: u64,
    /// What a click on the balloon currently on screen should copy
    /// to the clipboard (`None` for a translator balloon, which has
    /// no click action, or when no balloon is showing). Set when a
    /// balloon is shown, consumed on click, cleared on timeout.
    last_balloon_action: Option<String>,
}

/// A notifier hit waiting to be shown. It is shown from the Win32
/// thread, never from the worker thread.
///
/// `action` is the text a click on this balloon copies to the
/// clipboard (`Some` for a QR balloon, `None` for a translator
/// balloon, whose click does nothing).
struct BalloonOutput {
    seq: u64,
    title: String,
    body: String,
    action: Option<String>,
}

static STATE: OnceLock<Mutex<State>> = OnceLock::new();
static BALLOON_QUEUE: OnceLock<Mutex<VecDeque<BalloonOutput>>> = OnceLock::new();

fn state() -> &'static Mutex<State> {
    STATE.get_or_init(|| {
        Mutex::new(State {
            config: AppConfig::default(),
            config_path: std::path::PathBuf::from("config.json"),
            paused: false,
            last_written_hash: 0,
            seq: 0,
            last_balloon_action: None,
        })
    })
}

fn balloon_queue() -> &'static Mutex<VecDeque<BalloonOutput>> {
    BALLOON_QUEUE.get_or_init(|| Mutex::new(VecDeque::new()))
}

/// Show a tray balloon (NIF_INFO). Title/body are truncated to the
/// Win32 limits (63 / 255 chars). Clicking the balloon does nothing:
/// the tray handler ignores balloon clicks, and the clipboard is
/// left exactly as the user copied it.
///
/// A balloon that is still on screen is replaced immediately: Windows
/// often ignores a plain NIM_MODIFY with new info while the previous
/// balloon is still showing, so the old balloon is dismissed first
/// (an empty NIF_INFO modify) and the new one is shown right after.
fn show_balloon(hwnd: HWND, title: &str, body: &str) {
    unsafe {
        let mut clear = NOTIFYICONDATAW::default();
        clear.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        clear.hWnd = hwnd;
        clear.uID = 1;
        clear.uFlags = NIF_INFO;
        clear.dwInfoFlags = NIIF_NONE;
        let _ = Shell_NotifyIconW(NIM_MODIFY, &mut clear);

        let mut data = NOTIFYICONDATAW::default();
        data.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        data.hWnd = hwnd;
        data.uID = 1;
        data.uFlags = NIF_INFO;
        data.dwInfoFlags = NIIF_INFO;
        let title_w: Vec<u16> = title.encode_utf16().collect();
        let title_len = title_w.len().min(data.szInfoTitle.len() - 1);
        data.szInfoTitle[..title_len].copy_from_slice(&title_w[..title_len]);
        let body_w: Vec<u16> = body.encode_utf16().collect();
        let body_len = body_w.len().min(data.szInfo.len() - 1);
        data.szInfo[..body_len].copy_from_slice(&body_w[..body_len]);
        let _ = Shell_NotifyIconW(NIM_MODIFY, &mut data);
    }
}

/// FNV-1a 64, loop-guard only, not cryptographic.
pub(crate) fn hash_text(text: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in text.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn read_clipboard_text(hwnd: HWND) -> Option<String> {
    unsafe {
        if OpenClipboard(hwnd).is_err() {
            return None;
        }
        let text = (|| {
            if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
                return None;
            }
            let data = GetClipboardData(CF_UNICODETEXT).ok()?;
            if data.0.is_null() {
                return None;
            }
            let locked = GlobalLock(HGLOBAL(data.0));
            if locked.is_null() {
                return None;
            }
            let ptr = locked as *const u16;
            let mut len = 0usize;
            while *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let text = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(HGLOBAL(data.0));
            Some(text)
        })();
        let _ = CloseClipboard();
        text
    }
}

/// Read a copied image as raw DIB bytes (`CF_DIB`, falling back to
/// `CF_DIBV5`), copied out of the clipboard's global memory so the
/// bytes stay valid after `CloseClipboard`. Returns `None` when the
/// clipboard holds no DIB image. The bytes are the QR scanner's
/// input; they live in RAM only and are never written to disk.
///
/// Note: `CF_BITMAP` alone is not read — a bitmap handle without a
/// DIB would need a `GetDIBits` round-trip through a device context.
/// In practice Print Screen, Snipping Tool and browsers all offer
/// `CF_DIB` for a copied image, so this covers the common cases.
fn read_clipboard_dib(hwnd: HWND) -> Option<Vec<u8>> {
    unsafe {
        if OpenClipboard(hwnd).is_err() {
            return None;
        }
        let bytes = (|| {
            for format in [CF_DIB, CF_DIBV5] {
                if IsClipboardFormatAvailable(format).is_err() {
                    continue;
                }
                let data = GetClipboardData(format).ok()?;
                if data.0.is_null() {
                    continue;
                }
                let size = GlobalSize(HGLOBAL(data.0));
                if size == 0 {
                    continue;
                }
                let locked = GlobalLock(HGLOBAL(data.0));
                if locked.is_null() {
                    continue;
                }
                let slice = std::slice::from_raw_parts(locked as *const u8, size);
                let out = slice.to_vec();
                let _ = GlobalUnlock(HGLOBAL(data.0));
                return Some(out);
            }
            None
        })();
        let _ = CloseClipboard();
        bytes
    }
}

fn write_clipboard_text(hwnd: HWND, text: &str) -> bool {
    unsafe {
        if OpenClipboard(hwnd).is_err() {
            return false;
        }
        let ok = (|| {
            if EmptyClipboard().is_err() {
                return false;
            }
            let utf16: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes = utf16.len() * 2;
            let mem = match GlobalAlloc(GMEM_MOVEABLE, bytes).ok() {
                Some(m) => m,
                None => return false,
            };
            let locked = GlobalLock(mem);
            if locked.is_null() {
                return false;
            }
            std::ptr::copy_nonoverlapping(
                utf16.as_ptr(),
                locked as *mut u16,
                utf16.len(),
            );
            let _ = GlobalUnlock(mem);
            SetClipboardData(CF_UNICODETEXT, HANDLE(mem.0)).is_ok()
        })();
        let _ = CloseClipboard();
        ok
    }
}


/// The user clicked the notification on screen (glass pill or classic
/// balloon). For a QR suggestion this copies the suggested link/text
/// to the clipboard (the image the user copied is replaced only now,
/// by an explicit click - never automatically). A translator gloss
/// has no action, so its click does nothing. The write is
/// hash-guarded, so it never re-triggers the translator on itself.
fn balloon_clicked(hwnd: HWND) {
    let (action, copy_on_click) = {
        let mut s = state().lock().unwrap();
        (s.last_balloon_action.take(), s.config.qr_scanner.copy_on_click)
    };
    if copy_on_click {
        if let Some(text) = action {
            {
                let mut s = state().lock().unwrap();
                s.last_written_hash = hash_text(&text);
            }
            write_clipboard_text(hwnd, &text);
        }
    }
}

/// Settings: the glass panel, with the classic Win32 window as
/// fallback when the composition stack is unavailable.
fn open_settings(hwnd: HWND, path: std::path::PathBuf, config: AppConfig) {
    if !crate::settings_glass::open(hwnd, path.clone(), config.clone()) {
        crate::settings_ui::open_settings(hwnd, path, config);
    }
}

/// Tray menu: the glass island (see `glass_menu`) in the style of
/// fursonek/smooth, with the classic popup menu as fallback if the
/// composition stack is unavailable. Either way the chosen item comes
/// back as WM_COMMAND with the same MENU_* id.
fn show_tray_menu(hwnd: HWND) {
    let paused = state().lock().map(|s| s.paused).unwrap_or(false);
    let mut point = windows::Win32::Foundation::POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut point) }.is_ok() {
        let items = vec![
            crate::glass_menu::MenuItem {
                id: MENU_PAUSE,
                label: if paused { "Resume".into() } else { "Pause".into() },
                // Segoe Fluent Icons: Play / Pause.
                glyph: if paused { '\u{e768}' } else { '\u{e769}' },
            },
            crate::glass_menu::MenuItem {
                id: MENU_SETTINGS,
                label: "Settings...".into(),
                glyph: '\u{e713}', // Settings gear
            },
            crate::glass_menu::MenuItem {
                id: MENU_QUIT,
                label: "Quit".into(),
                glyph: '\u{e7e8}', // Power
            },
        ];
        if crate::glass_menu::show(hwnd, point, items) {
            return;
        }
    }
    show_tray_menu_classic(hwnd);
}

fn show_tray_menu_classic(hwnd: HWND) {
    unsafe {
        let menu = match CreatePopupMenu() {
            Ok(m) => m,
            Err(_) => return,
        };
        let paused = state().lock().map(|s| s.paused).unwrap_or(false);
        let pause_label: Vec<u16> = if paused {
            "Resume\0".encode_utf16().collect()
        } else {
            "Pause\0".encode_utf16().collect()
        };
        let _ = AppendMenuW(
            menu,
            MF_STRING,
            MENU_PAUSE,
            PCWSTR(pause_label.as_ptr()),
        );
        let _ = AppendMenuW(
            menu,
            MF_STRING,
            MENU_SETTINGS,
            w!("Settings..."),
        );
        let _ = AppendMenuW(menu, MF_STRING, MENU_QUIT, w!("Quit"));
        let mut point = windows::Win32::Foundation::POINT { x: 0, y: 0 };
        if GetCursorPos(&mut point).is_ok() {
            let _ = SetForegroundWindow(hwnd);
            let _ = TrackPopupMenu(
                menu,
                TPM_RIGHTBUTTON,
                point.x,
                point.y,
                0,
                hwnd,
                None,
            );
        }
        let _ = DestroyMenu(menu);
    }
}

use windows::Win32::UI::WindowsAndMessaging::DestroyMenu;

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_CLIPBOARDUPDATE => {
            let (paused, auto_run, config) = {
                let s = state().lock().unwrap();
                (s.paused, s.config.auto_run, s.config.clone())
            };
            crate::glass::debug_log(&format!(
                "clipboard update paused={} auto_run={} qr_enabled={}",
                paused, auto_run, config.qr_scanner.enabled
            ));
            if !paused && auto_run {
                if let Some(text) = read_clipboard_text(hwnd) {
                    crate::glass::debug_log(&format!(
                        "text path: {} chars, dib also present: {}",
                        text.chars().count(),
                        read_clipboard_dib(hwnd).map(|d| d.len()).unwrap_or(0)
                    ));
                    if !text.is_empty() && hash_text(&text) != state().lock().unwrap().last_written_hash
                    {
                        let seq = {
                            let mut s = state().lock().unwrap();
                            s.seq += 1;
                            s.seq
                        };
                        // HWND itself is not Send, so pass its address
                        // across the thread boundary and rebuild it there.
                        let hwnd_addr = hwnd.0 as isize;
                        std::thread::spawn(move || {
                            // Translator: never writes the clipboard.
                            // A miss (or a non-candidate) pushes
                            // nothing, so there is no pill spam.
                            if config.translator.enabled {
                                if let Some((word, gloss)) =
                                    crate::translator::translate(
                                        &text,
                                        config.translator.max_words,
                                        config.translator.max_len,
                                    )
                                {
                                    balloon_queue().lock().unwrap().push_back(BalloonOutput {
                                        seq,
                                        title: word,
                                        body: gloss,
                                        action: None,
                                    });
                                }
                            }
                            unsafe {
                                let hwnd2 = HWND(hwnd_addr as *mut std::ffi::c_void);
                                let _ =
                                    PostMessageW(hwnd2, WM_NOTIFIER_RESULT, WPARAM(0), LPARAM(0));
                            }
                        });
                    }
                } else if config.qr_scanner.enabled {
                    // No text on the clipboard: it may be an image.
                    // Decode it on a worker thread (a 4K screenshot
                    // must never stall the Win32 message loop) and,
                    // only on a QR hit, suggest the decoded link in
                    // a balloon. A miss pushes nothing: no balloon
                    // spam for every screenshot. The image itself is
                    // never overwritten.
                    let dib = read_clipboard_dib(hwnd);
                    crate::glass::debug_log(&format!(
                        "image path: dib bytes = {}",
                        dib.as_ref().map(|d| d.len()).unwrap_or(0)
                    ));
                    if let Some(dib) = dib {
                        let seq = {
                            let mut s = state().lock().unwrap();
                            s.seq += 1;
                            s.seq
                        };
                        let qr_config = config.qr_scanner.clone();
                        let hwnd_addr = hwnd.0 as isize;
                        std::thread::spawn(move || {
                            let max_side = if qr_config.max_side == 0 {
                                4000
                            } else {
                                qr_config.max_side
                            };
                            crate::glass::debug_log(&format!(
                                "dib header={} w={} h={} planes={} bitcount={} compression={} colors_used={} size_image={}",
                                u32::from_le_bytes([dib[0], dib[1], dib[2], dib[3]]),
                                i32::from_le_bytes([dib[4], dib[5], dib[6], dib[7]]),
                                i32::from_le_bytes([dib[8], dib[9], dib[10], dib[11]]),
                                u16::from_le_bytes([dib[12], dib[13]]),
                                u16::from_le_bytes([dib[14], dib[15]]),
                                u32::from_le_bytes([dib[16], dib[17], dib[18], dib[19]]),
                                u32::from_le_bytes([dib[32], dib[33], dib[34], dib[35]]),
                                u32::from_le_bytes([dib[20], dib[21], dib[22], dib[23]])
                            ));
                            let t_parse = std::time::Instant::now();
                            let hit = (|| {
                                let (gray, w, h) =
                                    crate::qr_scanner::parse_dib_to_grayscale(
                                        &dib,
                                    )?;
                                let dark = gray.iter().filter(|&&g| g < 128).count();
                                crate::glass::debug_log(&format!(
                                    "dib parsed {}x{} dark={:.1}% header={} bitcount={}",
                                    w,
                                    h,
                                    dark as f32 * 100.0 / gray.len() as f32,
                                    u32::from_le_bytes([dib[0], dib[1], dib[2], dib[3]]),
                                    u16::from_le_bytes([dib[14], dib[15]])
                                ));
                                if w > max_side || h > max_side {
                                    return None;
                                }
                                crate::glass::debug_log(&format!(
                                    "qr stage parse {}ms",
                                    t_parse.elapsed().as_millis()
                                ));
                                crate::qr_scanner::decode_grayscale(&gray, w, h)
                            })();
                            crate::glass::debug_log(&format!(
                                "qr decode hit: {}",
                                hit.is_some()
                            ));
                            if let Some(raw) = hit {
                                let (title, body, copy_text) =
                                    crate::qr_scanner::balloon_for(&raw);
                                balloon_queue().lock().unwrap().push_back(BalloonOutput {
                                    seq,
                                    title,
                                    body,
                                    action: Some(copy_text),
                                });
                                unsafe {
                                    let hwnd2 = HWND(hwnd_addr as *mut std::ffi::c_void);
                                    let _ = PostMessageW(
                                        hwnd2,
                                        WM_NOTIFIER_RESULT,
                                        WPARAM(0),
                                        LPARAM(0),
                                    );
                                }
                            }
                        });
                    }
                }
            }
            LRESULT(0)
        }
        WM_NOTIFIER_RESULT => {
            // Balloons: only the newest copy's balloon is shown, so a
            // slow lookup never pops up a translation for an older copy.
            let balloons: Vec<BalloonOutput> = {
                let mut q = balloon_queue().lock().unwrap();
                std::mem::take(&mut *q).into_iter().collect()
            };
            let current_seq = state().lock().unwrap().seq;
            for b in balloons {
                if b.seq == current_seq {
                    // Glass pill first, classic balloon as fallback.
                    // An action means a QR suggestion; no action means
                    // a translator gloss.
                    let kind = if b.action.is_some() {
                        crate::pill::PillKind::Qr
                    } else {
                        crate::pill::PillKind::Translator
                    };
                    if !crate::pill::show(hwnd, kind, &b.title, &b.body, b.action.is_some()) {
                        show_balloon(hwnd, &b.title, &b.body);
                    }
                    // Remember what a click on this balloon should do
                    // (a QR link to copy, or nothing for a translator
                    // balloon). Set here, on the Win32 thread, so a
                    // click can never race a worker thread's push.
                    if let Ok(mut s) = state().lock() {
                        s.last_balloon_action = b.action.clone();
                    }
                }
            }
            LRESULT(0)
        }
        WM_TRAY => {
            let code = lparam.0 as u32;
            if code == WM_RBUTTONUP {
                show_tray_menu(hwnd);
            } else if code == WM_LBUTTONDBLCLK {
                let (config, path) = {
                    let s = state().lock().unwrap();
                    (s.config.clone(), s.config_path.clone())
                };
                open_settings(hwnd, path, config);
            } else if code == NIN_BALLOONUSERCLICK {
                balloon_clicked(hwnd);
            } else if code == NIN_BALLOONTIMEOUT {
                // The balloon is gone, so its click action is gone
                // with it. (Deliberately not cleared on
                // NIN_BALLOONHIDE: showing a new balloon dismisses
                // the old one first, and that hide notification
                // would arrive after the new action was stored.)
                if let Ok(mut s) = state().lock() {
                    s.last_balloon_action = None;
                }
            }
            LRESULT(0)
        }
        WM_MENU_DEMO => {
            // Open the glass menu at the current cursor position, as
            // if the tray icon had just been right-clicked there.
            show_tray_menu(hwnd);
            LRESULT(0)
        }
        WM_PILL_DEMO => {
            // Show a sample translator pill, as if a word had just
            // been copied and translated.
            let _ = crate::pill::show(
                hwnd,
                crate::pill::PillKind::Translator,
                "machine learning",
                "học máy",
                false,
            );
            LRESULT(0)
        }
        WM_GUARD_HASH => {
            if let Ok(mut s) = state().lock() {
                s.last_written_hash = wparam.0 as u64;
            }
            LRESULT(0)
        }
        WM_SETTINGS_DEMO => {
            let (config, path) = {
                let s = state().lock().unwrap();
                (s.config.clone(), s.config_path.clone())
            };
            open_settings(hwnd, path, config);
            LRESULT(0)
        }
        msg if msg == crate::pill::WM_PILL_CLICKED => {
            balloon_clicked(hwnd);
            LRESULT(0)
        }
        WM_CONFIG_RELOADED => {
            // Settings window saved config.json; reload it now.
            // `paused` is runtime state, not settings, so it is kept.
            let path = state().lock().unwrap().config_path.clone();
            if let Ok(new_config) = AppConfig::load_or_default(&path) {
                if let Ok(mut s) = state().lock() {
                    s.config = new_config;
                }
            }
            LRESULT(0)
        }
        WM_COMMAND => {
            let id = (wparam.0 & 0xffff) as usize;
            match id {
                MENU_QUIT => {
                    let _ = DestroyWindow(hwnd);
                }
                MENU_PAUSE => {
                    if let Ok(mut s) = state().lock() {
                        s.paused = !s.paused;
                    }
                }
                MENU_SETTINGS => {
                    let (config, path) = {
                        let s = state().lock().unwrap();
                        (s.config.clone(), s.config_path.clone())
                    };
                    open_settings(hwnd, path, config);
                }
                _ => {}
            }
            LRESULT(0)
        }
        WM_DESTROY => {
            unsafe {
                let mut data = NOTIFYICONDATAW::default();
                data.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
                data.hWnd = hwnd;
                data.uID = 1;
                let _ = Shell_NotifyIconW(NIM_DELETE, &mut data);
                PostQuitMessage(0);
            }
            LRESULT(0)
        }
        _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    }
}

/// Run the Windows tray app. Blocks until Quit.
pub fn run(config: AppConfig, config_path: std::path::PathBuf) -> Result<(), String> {
    {
        let mut s = state().lock().map_err(|e| e.to_string())?;
        s.config = config;
        s.config_path = config_path;
    }
    unsafe {
        let class_name = w!("ClipToolHidden");
        let wc = WNDCLASSW {
            style: Default::default(),
            lpfnWndProc: Some(wnd_proc),
            hInstance: Default::default(),
            lpszClassName: class_name,
            ..Default::default()
        };
        if RegisterClassW(&wc) == 0 {
            return Err("RegisterClassW failed".to_string());
        }
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class_name,
            w!(""),
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            None,
            None,
            None,
            None,
        )
        .map_err(|e| format!("CreateWindowExW failed: {:?}", e))?;

        // Tray icon.
        let mut data = NOTIFYICONDATAW::default();
        data.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        data.hWnd = hwnd;
        data.uID = 1;
        data.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        data.uCallbackMessage = WM_TRAY;
        data.hIcon = LoadIconW(None, IDI_APPLICATION).unwrap_or_default();
        let tip: Vec<u16> = "Clipboard Tool\0".encode_utf16().collect();
        let tip_len = tip.len().min(data.szTip.len());
        data.szTip[..tip_len].copy_from_slice(&tip[..tip_len]);
        if !Shell_NotifyIconW(NIM_ADD, &mut data).as_bool() {
            return Err("Shell_NotifyIconW failed".to_string());
        }

        // Clipboard listener (Win32::System::DataExchange in windows 0.58).
        AddClipboardFormatListener(hwnd)
            .map_err(|e| format!("AddClipboardFormatListener failed: {:?}", e))?;

        if std::env::var_os("CLIPTOOL_MENU_DEMO").is_some() {
            let _ = PostMessageW(hwnd, WM_MENU_DEMO, WPARAM(0), LPARAM(0));
        }
        if std::env::var_os("CLIPTOOL_PILL_DEMO").is_some() {
            let _ = PostMessageW(hwnd, WM_PILL_DEMO, WPARAM(0), LPARAM(0));
        }
        if std::env::var_os("CLIPTOOL_SETTINGS_DEMO").is_some() {
            let _ = PostMessageW(hwnd, WM_SETTINGS_DEMO, WPARAM(0), LPARAM(0));
        }

        let mut msg = MSG::default();
        loop {
            let ret = GetMessageW(&mut msg, None, 0, 0);
            if ret.0 == 0 || ret.0 == -1 {
                break;
            }
            let _ = TranslateMessage(&msg);
            let _ = DispatchMessageW(&msg);
        }
        Ok(())
    }
}

// Keep HMENU import used in signatures above on all windows builds.
#[allow(dead_code)]
fn _menu_marker(_m: HMENU) {}
