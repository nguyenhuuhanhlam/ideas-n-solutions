//! Classic Win32 settings window: the fallback when the glass panel
//! cannot start. Modeless, same thread as the tray, so the existing
//! message loop pumps it and clipboard handling keeps running while
//! it is open. Closing it never quits the app.
//!
//! It edits a copy of the config; Save validates, writes
//! `config.json` (settings only, never clipboard text), then posts
//! `WM_CONFIG_RELOADED` to the main window. Three tabs: General,
//! Translator, QR Scanner. Only one window at a time; a second
//! Settings click brings the open one to the front.
//!
//! HWNDs are stored as `isize` addresses in the static state, because
//! `HWND` itself is not `Send` and a static must be. All access
//! happens on the Win32 thread.

use crate::config::AppConfig;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use windows::core::{w, PCWSTR, PWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Gdi::{CreateFontW, DeleteObject, HGDIOBJ, HFONT};
use windows::Win32::UI::Controls::{
    InitCommonControlsEx, INITCOMMONCONTROLSEX, ICC_TAB_CLASSES, TCITEMW, TCIF_TEXT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, GetWindowTextW, PostMessageW, RegisterClassW,
    SendMessageW, SetForegroundWindow, SetWindowTextW, ShowWindow, BM_GETCHECK, BM_SETCHECK,
    BN_CLICKED, HMENU, SW_HIDE, SW_SHOW, WINDOW_EX_STYLE, WINDOW_STYLE, WM_CLOSE, WM_COMMAND,
    WM_CREATE, WM_DESTROY, WM_NOTIFY, WM_SETFONT, WNDCLASSW, WS_BORDER, WS_CHILD,
    WS_OVERLAPPEDWINDOW, WS_TABSTOP, WS_VISIBLE,
};

const IDC_TABS: usize = 2000;
const IDC_AUTO_RUN: usize = 2001;
const IDC_SAVE: usize = 2040;
const IDC_CANCEL: usize = 2041;
const IDC_STATUS: usize = 2042;
const IDC_TRANSLATOR: usize = 2050;
const IDC_TR_MAX_WORDS: usize = 2051;
const IDC_TR_MAX_LEN: usize = 2052;
const IDC_QR_ENABLED: usize = 2070;
const IDC_QR_MAX_SIDE: usize = 2071;
const IDC_QR_COPY: usize = 2072;
const LBL_GENERAL_INFO: usize = 2112;
const LBL_TR_WORDS: usize = 2105;
const LBL_TR_LEN: usize = 2106;
const LBL_TR_INFO: usize = 2107;
const LBL_QR_SIDE: usize = 2110;
const LBL_QR_INFO: usize = 2111;

const TCM_GETCURSEL: u32 = 0x130B;
const TCM_INSERTITEMW: u32 = 0x133E;
const TCN_SELCHANGE: i32 = -551;

// (control id, tab index): 0 General, 1 Translator, 2 QR Scanner.
// Save / Cancel / Status / File: / the tab control stay visible.
const TAB_CONTROLS: &[(usize, usize)] = &[
    (IDC_AUTO_RUN, 0),
    (LBL_GENERAL_INFO, 0),
    (IDC_TRANSLATOR, 1),
    (LBL_TR_WORDS, 1),
    (IDC_TR_MAX_WORDS, 1),
    (LBL_TR_LEN, 1),
    (IDC_TR_MAX_LEN, 1),
    (LBL_TR_INFO, 1),
    (IDC_QR_ENABLED, 2),
    (LBL_QR_SIDE, 2),
    (IDC_QR_MAX_SIDE, 2),
    (IDC_QR_COPY, 2),
    (LBL_QR_INFO, 2),
];

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn style_checkbox() -> WINDOW_STYLE {
    // WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_AUTOCHECKBOX(3)
    WINDOW_STYLE(WS_CHILD.0 | WS_VISIBLE.0 | WS_TABSTOP.0 | 3)
}

fn style_button() -> WINDOW_STYLE {
    WINDOW_STYLE(WS_CHILD.0 | WS_VISIBLE.0 | WS_TABSTOP.0)
}

fn style_edit() -> WINDOW_STYLE {
    // WS_CHILD | WS_VISIBLE | WS_TABSTOP | WS_BORDER | ES_AUTOHSCROLL(128)
    WINDOW_STYLE(WS_CHILD.0 | WS_VISIBLE.0 | WS_TABSTOP.0 | WS_BORDER.0 | 128)
}

fn style_static() -> WINDOW_STYLE {
    WINDOW_STYLE(WS_CHILD.0 | WS_VISIBLE.0)
}

struct SettingsState {
    config: AppConfig,
    path: PathBuf,
    main_hwnd_addr: isize,
    settings_hwnd_addr: isize,
    ctrl: std::collections::HashMap<usize, isize>,
    font_addr: isize,
}

static STATE: OnceLock<Mutex<SettingsState>> = OnceLock::new();
static CLASS_REGISTERED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn state() -> &'static Mutex<SettingsState> {
    STATE.get_or_init(|| {
        Mutex::new(SettingsState {
            config: AppConfig::default(),
            path: PathBuf::from("config.json"),
            main_hwnd_addr: 0,
            settings_hwnd_addr: 0,
            ctrl: std::collections::HashMap::new(),
            font_addr: 0,
        })
    })
}

fn hwnd_from(addr: isize) -> HWND {
    HWND(addr as *mut std::ffi::c_void)
}

fn create_control(
    parent: HWND,
    class: PCWSTR,
    text: &str,
    style: WINDOW_STYLE,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    id: usize,
) -> Option<HWND> {
    let text_w = wide(text);
    let hwnd = unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class,
            PCWSTR(text_w.as_ptr()),
            style,
            x,
            y,
            w,
            h,
            parent,
            HMENU(id as *mut std::ffi::c_void),
            None,
            None,
        )
        .ok()
    };
    if let Some(h) = hwnd {
        apply_font(h);
    }
    hwnd
}

/// Segoe UI 9pt (-12 = 9pt at 96 DPI). Null on failure; controls
/// then keep their default font.
fn create_ui_font() -> HFONT {
    unsafe {
        CreateFontW(-12, 0, 0, 0, 400, 0, 0, 0, 0, 0, 0, 0, 0, w!("Segoe UI"))
    }
}

fn apply_font(hwnd: HWND) {
    let font_addr = state().lock().map(|s| s.font_addr).unwrap_or(0);
    if font_addr != 0 {
        unsafe {
            let _ = SendMessageW(hwnd, WM_SETFONT, WPARAM(font_addr as usize), LPARAM(1));
        }
    }
}

fn set_text(hwnd: HWND, text: &str) {
    let text_w = wide(text);
    unsafe {
        let _ = SetWindowTextW(hwnd, PCWSTR(text_w.as_ptr()));
    }
}

fn get_text(hwnd: HWND) -> String {
    unsafe {
        let mut buf = vec![0u16; 4096];
        let len = GetWindowTextW(hwnd, &mut buf);
        if len <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..len as usize])
    }
}

fn set_check(hwnd: HWND, checked: bool) {
    unsafe {
        let _ = SendMessageW(
            hwnd,
            BM_SETCHECK,
            WPARAM(if checked { 1 } else { 0 }),
            LPARAM(0),
        );
    }
}

fn get_check(hwnd: HWND) -> bool {
    unsafe { SendMessageW(hwnd, BM_GETCHECK, WPARAM(0), LPARAM(0)).0 == 1 }
}

fn ctrl(id: usize) -> Option<HWND> {
    state()
        .lock()
        .ok()
        .and_then(|s| s.ctrl.get(&id).copied())
        .filter(|a| *a != 0)
        .map(hwnd_from)
}

fn show_tab(index: usize) {
    for (id, tab) in TAB_CONTROLS {
        if let Some(h) = ctrl(*id) {
            unsafe {
                let _ = ShowWindow(h, if *tab == index { SW_SHOW } else { SW_HIDE });
            }
        }
    }
}

fn create_tab_control(parent: HWND) -> Option<HWND> {
    // WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS (numeric: the windows
    // crate swaps the CLIPCHILDREN/CLIPSIBLINGS constants).
    let style = WINDOW_STYLE(WS_CHILD.0 | WS_VISIBLE.0 | 0x02000000);
    let tabs = create_control(parent, w!("SysTabControl32"), "", style, 12, 40, 456, 300, IDC_TABS)?;
    for (i, title) in ["General", "Translator", "QR Scanner"].iter().enumerate() {
        let text_w = wide(title);
        let mut item = TCITEMW::default();
        item.mask = TCIF_TEXT;
        item.pszText = PWSTR(text_w.as_ptr() as *mut u16);
        unsafe {
            let _ = SendMessageW(
                tabs,
                TCM_INSERTITEMW,
                WPARAM(i),
                LPARAM(&item as *const TCITEMW as isize),
            );
        }
    }
    Some(tabs)
}

fn create_controls(parent: HWND) {
    let (config, path) = {
        let s = state().lock().unwrap();
        (s.config.clone(), s.path.clone())
    };
    let font = create_ui_font();
    if !font.0.is_null() {
        if let Ok(mut s) = state().lock() {
            s.font_addr = font.0 as isize;
        }
    }
    let mut ctrls: std::collections::HashMap<usize, isize> = std::collections::HashMap::new();
    let mut put = |id: usize, hwnd: Option<HWND>| {
        if let Some(h) = hwnd {
            ctrls.insert(id, h.0 as isize);
        }
    };

    put(
        0,
        create_control(
            parent,
            w!("STATIC"),
            &format!("File: {}", path.display()),
            style_static(),
            16,
            12,
            440,
            20,
            0,
        ),
    );
    put(IDC_TABS, create_tab_control(parent));

    // General
    put(
        IDC_AUTO_RUN,
        create_control(
            parent,
            w!("BUTTON"),
            "Run automatically",
            style_checkbox(),
            16,
            80,
            300,
            22,
            IDC_AUTO_RUN,
        ),
    );
    put(
        LBL_GENERAL_INFO,
        create_control(
            parent,
            w!("STATIC"),
            "Copy a word or short phrase to see its translation, or copy an image holding a QR code to get its link. Clipboard content is never written to disk.",
            style_static(),
            16,
            112,
            420,
            60,
            LBL_GENERAL_INFO,
        ),
    );

    // Translator
    put(
        IDC_TRANSLATOR,
        create_control(
            parent,
            w!("BUTTON"),
            "Show translation pill",
            style_checkbox(),
            16,
            80,
            300,
            22,
            IDC_TRANSLATOR,
        ),
    );
    put(
        LBL_TR_WORDS,
        create_control(parent, w!("STATIC"), "Max words:", style_static(), 16, 112, 160, 20, LBL_TR_WORDS),
    );
    put(
        IDC_TR_MAX_WORDS,
        create_control(
            parent,
            w!("EDIT"),
            &config.translator.max_words.to_string(),
            style_edit(),
            190,
            108,
            100,
            22,
            IDC_TR_MAX_WORDS,
        ),
    );
    put(
        LBL_TR_LEN,
        create_control(parent, w!("STATIC"), "Max chars:", style_static(), 16, 140, 160, 20, LBL_TR_LEN),
    );
    put(
        IDC_TR_MAX_LEN,
        create_control(
            parent,
            w!("EDIT"),
            &config.translator.max_len.to_string(),
            style_edit(),
            190,
            136,
            100,
            22,
            IDC_TR_MAX_LEN,
        ),
    );
    put(
        LBL_TR_INFO,
        create_control(
            parent,
            w!("STATIC"),
            "The translator never overwrites the clipboard. On a miss it shows nothing.",
            style_static(),
            16,
            172,
            420,
            40,
            LBL_TR_INFO,
        ),
    );

    // QR Scanner
    put(
        IDC_QR_ENABLED,
        create_control(
            parent,
            w!("BUTTON"),
            "Scan copied images",
            style_checkbox(),
            16,
            80,
            300,
            22,
            IDC_QR_ENABLED,
        ),
    );
    put(
        IDC_QR_COPY,
        create_control(
            parent,
            w!("BUTTON"),
            "Click copies the link",
            style_checkbox(),
            16,
            108,
            300,
            22,
            IDC_QR_COPY,
        ),
    );
    put(
        LBL_QR_SIDE,
        create_control(
            parent,
            w!("STATIC"),
            "Skip images over (px):",
            style_static(),
            16,
            140,
            160,
            20,
            LBL_QR_SIDE,
        ),
    );
    put(
        IDC_QR_MAX_SIDE,
        create_control(
            parent,
            w!("EDIT"),
            &config.qr_scanner.max_side.to_string(),
            style_edit(),
            190,
            136,
            100,
            22,
            IDC_QR_MAX_SIDE,
        ),
    );
    put(
        LBL_QR_INFO,
        create_control(
            parent,
            w!("STATIC"),
            "The link is never opened automatically and the image is never overwritten: only a click on the pill copies the link.",
            style_static(),
            16,
            172,
            420,
            40,
            LBL_QR_INFO,
        ),
    );

    // Save / Cancel / Status below the tab control.
    put(
        IDC_SAVE,
        create_control(parent, w!("BUTTON"), "Save", style_button(), 16, 356, 90, 26, IDC_SAVE),
    );
    put(
        IDC_CANCEL,
        create_control(parent, w!("BUTTON"), "Cancel", style_button(), 114, 356, 90, 26, IDC_CANCEL),
    );
    put(
        IDC_STATUS,
        create_control(parent, w!("STATIC"), "", style_static(), 16, 390, 440, 20, IDC_STATUS),
    );

    if let Ok(mut s) = state().lock() {
        s.ctrl = ctrls;
    }
    if let Some(h) = ctrl(IDC_AUTO_RUN) {
        set_check(h, config.auto_run);
    }
    if let Some(h) = ctrl(IDC_TRANSLATOR) {
        set_check(h, config.translator.enabled);
    }
    if let Some(h) = ctrl(IDC_QR_ENABLED) {
        set_check(h, config.qr_scanner.enabled);
    }
    if let Some(h) = ctrl(IDC_QR_COPY) {
        set_check(h, config.qr_scanner.copy_on_click);
    }
    show_tab(0);
}

fn read_positive(id: usize, label: &str, status: HWND) -> Option<usize> {
    match ctrl(id).map(get_text) {
        Some(t) => match t.trim().parse::<usize>() {
            Ok(v) if v >= 1 => Some(v),
            _ => {
                set_text(status, &format!("Error: {} must be an integer >= 1.", label));
                None
            }
        },
        None => {
            set_text(status, &format!("Error: Could not read the {} field.", label));
            None
        }
    }
}

fn do_save(hwnd: HWND) {
    let Some(status) = ctrl(IDC_STATUS) else { return };
    let Some(tr_max_words) = read_positive(IDC_TR_MAX_WORDS, "Translator max words", status) else {
        return;
    };
    let Some(tr_max_len) = read_positive(IDC_TR_MAX_LEN, "Translator max chars", status) else {
        return;
    };
    let Some(qr_max_side) = read_positive(IDC_QR_MAX_SIDE, "QR max side", status) else {
        return;
    };

    let (path, main_addr, mut config) = {
        let s = state().lock().unwrap();
        (s.path.clone(), s.main_hwnd_addr, s.config.clone())
    };
    config.auto_run = ctrl(IDC_AUTO_RUN).map(get_check).unwrap_or(config.auto_run);
    config.translator.enabled = ctrl(IDC_TRANSLATOR).map(get_check).unwrap_or(config.translator.enabled);
    config.translator.max_words = tr_max_words;
    config.translator.max_len = tr_max_len;
    config.qr_scanner.enabled = ctrl(IDC_QR_ENABLED).map(get_check).unwrap_or(config.qr_scanner.enabled);
    config.qr_scanner.copy_on_click = ctrl(IDC_QR_COPY).map(get_check).unwrap_or(config.qr_scanner.copy_on_click);
    config.qr_scanner.max_side = qr_max_side;

    let json = match serde_json::to_string_pretty(&config) {
        Ok(j) => j,
        Err(e) => {
            set_text(status, &format!("Error: {}", e));
            return;
        }
    };
    if let Err(e) = std::fs::write(&path, json) {
        set_text(status, &format!("Error writing {}: {}", path.display(), e));
        return;
    }
    if let Ok(mut s) = state().lock() {
        s.config = config;
    }
    if main_addr != 0 {
        unsafe {
            let _ = PostMessageW(
                hwnd_from(main_addr),
                crate::win::WM_CONFIG_RELOADED,
                WPARAM(0),
                LPARAM(0),
            );
        }
    }
    set_text(status, "Saved.");
    let _ = hwnd;
}

unsafe extern "system" fn settings_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_CREATE => {
            create_controls(hwnd);
            LRESULT(0)
        }
        WM_NOTIFY => {
            // NMHDR layout (64-bit): hwndFrom at 0, idFrom at 8,
            // code (i32) at 16.
            let base = lparam.0 as *const u8;
            let id_from = unsafe { *(base.add(8) as *const usize) };
            let code = unsafe { *(base.add(16) as *const i32) };
            if id_from == IDC_TABS && code == TCN_SELCHANGE {
                if let Some(tabs) = ctrl(IDC_TABS) {
                    let cur = unsafe { SendMessageW(tabs, TCM_GETCURSEL, WPARAM(0), LPARAM(0)).0 };
                    if cur >= 0 {
                        show_tab(cur as usize);
                    }
                }
            }
            LRESULT(0)
        }
        WM_COMMAND => {
            let id = (wparam.0 & 0xffff) as usize;
            let code = ((wparam.0 >> 16) & 0xffff) as u32;
            if code == BN_CLICKED {
                match id {
                    IDC_SAVE => do_save(hwnd),
                    IDC_CANCEL => {
                        let _ = DestroyWindow(hwnd);
                    }
                    _ => {}
                }
            }
            LRESULT(0)
        }
        WM_CLOSE => {
            unsafe {
                let _ = DestroyWindow(hwnd);
            }
            LRESULT(0)
        }
        WM_DESTROY => {
            if let Ok(mut s) = state().lock() {
                s.settings_hwnd_addr = 0;
                s.ctrl.clear();
                if s.font_addr != 0 {
                    unsafe {
                        let _ = DeleteObject(HGDIOBJ(s.font_addr as *mut std::ffi::c_void));
                    }
                    s.font_addr = 0;
                }
            }
            LRESULT(0)
        }
        _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    }
}

/// Open the classic settings window on the Win32 thread, or bring
/// the open one to the front.
pub fn open_settings(hwnd: HWND, path: PathBuf, config: AppConfig) {
    {
        let mut s = state().lock().unwrap();
        if s.settings_hwnd_addr != 0 {
            let existing = hwnd_from(s.settings_hwnd_addr);
            unsafe {
                let _ = ShowWindow(existing, SW_SHOW);
                let _ = SetForegroundWindow(existing);
            }
            return;
        }
        s.config = config;
        s.path = path;
        s.main_hwnd_addr = hwnd.0 as isize;
        s.ctrl.clear();
    }
    unsafe {
        let icc = INITCOMMONCONTROLSEX {
            dwSize: std::mem::size_of::<INITCOMMONCONTROLSEX>() as u32,
            dwICC: ICC_TAB_CLASSES,
        };
        let _ = InitCommonControlsEx(&icc);
        if !CLASS_REGISTERED.swap(true, std::sync::atomic::Ordering::SeqCst) {
            let wc = WNDCLASSW {
                style: Default::default(),
                lpfnWndProc: Some(settings_wnd_proc),
                hInstance: Default::default(),
                lpszClassName: w!("ClipToolSettings"),
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);
        }
        if let Ok(win_hwnd) = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("ClipToolSettings"),
            w!("Clipboard Tool - Settings"),
            WS_OVERLAPPEDWINDOW,
            100,
            100,
            500,
            470,
            None,
            None,
            None,
            None,
        ) {
            let _ = ShowWindow(win_hwnd, SW_SHOW);
            if let Ok(mut s) = state().lock() {
                s.settings_hwnd_addr = win_hwnd.0 as isize;
            }
        }
    }
}
