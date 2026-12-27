//! Glass settings panel, in the style of fursonek/smooth's settings
//! (learned, not copied; square corners per the user's preference).
//!
//! The rules that keep it fast and light, taken from Smooth:
//! - No widget tree. A page is a function that draws itself and, in
//!   the same pass, records the clickable spots. Hit testing, hover
//!   and keyboard focus all read that record, so the picture and the
//!   clickable area can never disagree.
//! - What moves is moved by the compositor. Hover, the focus ring,
//!   scrolling and the scrollbar thumb are separate visuals; moving
//!   them repaints nothing.
//! - Repaints are minimal: a change repaints only the page body (one
//!   reused surface), a page switch repaints chrome and body. Text
//!   formats and measured widths are cached.
//! - Nothing runs when nothing happens: no frame loop, no polling.
//!   Closing the panel destroys its window and surfaces, so memory
//!   returns to the tray idle level.
//! - Every change applies and saves at once, like Smooth. There is
//!   no Save/Cancel. Text fields (step 2) will commit on Enter or
//!   focus-out with validation; until then they show their value.
//!
//! If the glass stack is unavailable, `open` returns false and the
//! caller falls back to the classic Win32 settings window.

use crate::config::AppConfig;
use crate::textbox::{Move, TextBox};
use crate::glass::{
    attach, color, compositor, create_glass_window, debug_log, dwrite, fade, glass_island,
    monitor_at, palette, reduced_motion, shape_visual, spring_scalar, spring_scale, Layer,
    Palette, SPRING_CLOSE, SPRING_FOLLOW, SPRING_OPEN,
};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use windows::core::{w, HSTRING};
use windows::Foundation::Numerics::{Vector2, Vector3};
use windows::UI::Composition::Desktop::DesktopWindowTarget;
use windows::UI::Composition::{ContainerVisual, SpriteVisual};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_COLOR_F, D2D_RECT_F};
use windows::Win32::Graphics::Direct2D::{ID2D1RenderTarget, D2D1_DRAW_TEXT_OPTIONS_NONE};
use windows::Win32::Graphics::DirectWrite::{
    IDWriteFactory, IDWriteTextFormat, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL,
    DWRITE_FONT_WEIGHT,
    DWRITE_MEASURING_MODE_NATURAL, DWRITE_PARAGRAPH_ALIGNMENT_CENTER, DWRITE_TEXT_ALIGNMENT_CENTER,
    DWRITE_TEXT_ALIGNMENT_LEADING, DWRITE_TEXT_ALIGNMENT_TRAILING, DWRITE_TEXT_METRICS,
};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::UI::Input::Ime::{
    ImmGetCompositionStringW, ImmGetContext, ImmReleaseContext, ImmSetCompositionWindow,
    COMPOSITIONFORM, GCS_COMPSTR, GCS_CURSORPOS, GCS_RESULTSTR, IME_COMPOSITION_STRING,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, ReleaseCapture, TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT, VK_CONTROL, VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DefWindowProcW, DestroyWindow, GetCursorPos, KillTimer, LoadCursorW, PostMessageW,
    SendMessageW, SetCursor, SetForegroundWindow, SetTimer, ShowWindow, IDC_ARROW, IDC_HAND,
    SW_SHOW, WM_ACTIVATE, WM_CHAR, WM_DESTROY, WM_IME_COMPOSITION, WM_IME_ENDCOMPOSITION,
    WM_IME_SETCONTEXT, WM_IME_STARTCOMPOSITION, WM_KEYDOWN, WM_LBUTTONDOWN, WM_LBUTTONUP,
    WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_NCLBUTTONDOWN, WM_SETCURSOR, WM_TIMER,
};

// Geometry, device-independent pixels (scaled by the monitor DPI).
const PANEL_W: f32 = 840.0;
const PANEL_H: f32 = 600.0;
const NAV_W: f32 = 208.0;
const MARGIN: f32 = 44.0; // transparent room for the shadow
const CONTENT_PAD: f32 = 26.0;
const HEADER_H: f32 = 72.0;
const ROW_H: f32 = 56.0;
const ROW_GAP: f32 = 6.0;
const ROW_PAD: f32 = 16.0;

const TIMER_CLOSE: usize = 1;
const TIMER_THUMB: usize = 2;
const TIMER_CARET: usize = 3;
const WM_MOUSELEAVE: u32 = 0x02A3;
const HTCAPTION: usize = 2;
const VK_ESCAPE: usize = 0x1B;
const VK_RETURN: usize = 0x0D;
const VK_SPACE: usize = 0x20;
const VK_UP: usize = 0x26;
const VK_DOWN: usize = 0x28;
const VK_PRIOR: usize = 0x21;
const VK_NEXT: usize = 0x22;
const VK_BACK: usize = 0x08;
const VK_DELETE: usize = 0x2E;
const VK_HOME: usize = 0x24;
const VK_END: usize = 0x23;
const VK_LEFT: usize = 0x25;
const VK_RIGHT: usize = 0x27;
const VK_TAB: usize = 0x09;

const PAGES: [(&str, char); 6] = [
    ("General", '\u{e713}'),
    ("Link Detector", '\u{e71b}'),
    ("Facebook", '\u{e72d}'),
    ("Translator", '\u{e774}'),
    ("Query Stripper", '\u{e721}'),
    ("QR Scanner", '\u{e714}'),
];

#[derive(Clone, Copy, PartialEq)]
enum Toggle {
    AutoRun,
    Overwrite,
    ModuleEnabled(&'static str),
    ParamBool(&'static str, &'static str, bool),
    TranslatorEnabled,
    QrEnabled,
    QrCopy,
}

#[derive(Clone, Copy, PartialEq)]
enum Field {
    MaxChars,
    LinkMaxLen,
    FbStrip,
    TrWords,
    TrLen,
    QsHosts,
    QrSide,
}

#[derive(Clone, PartialEq)]
enum Act {
    Page(usize),
    Close,
    Toggle(Toggle),
    Scheme(&'static str),
    MoveModule(&'static str, i32),
    Field(Field),
}

#[derive(Clone)]
struct Spot {
    // Device-independent pixels, in panel coordinates for chrome
    // spots and in body-content coordinates for body spots.
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    body: bool,
    act: Act,
}

impl Spot {
    fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
}

struct Edit {
    field: Field,
    text: TextBox,
    // Field rect in body-content coordinates, DIP.
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

struct Settings {
    hwnd: HWND,
    main: HWND,
    config: AppConfig,
    path: PathBuf,
    page: usize,
    scale: f32,
    pal: Palette,
    status: String,
    spots: Vec<Spot>,
    hover: Option<usize>,
    focus: Option<usize>,
    hover_pos: Option<(bool, f32, f32)>,
    ring_pos: Option<(bool, f32, f32)>,
    scroll: f32,        // current target, DIP
    body_total: f32,    // content height, DIP
    chrome: Layer,
    body_layer: Layer,
    scroller: ContainerVisual,
    hover_chrome: ContainerVisual,
    hover_body: ContainerVisual,
    ring_chrome: ContainerVisual,
    ring_body: ContainerVisual,
    thumb: SpriteVisual,
    caret: SpriteVisual,
    caret_on: bool,
    editing: Option<Edit>,
    root: ContainerVisual,
    closing: bool,
    reduced_motion: bool,
    _target: DesktopWindowTarget,
}

thread_local! {
    static SETTINGS: RefCell<Option<Settings>> = const { RefCell::new(None) };
    static FORMATS: RefCell<HashMap<(u32, u16, u8, bool), IDWriteTextFormat>> =
        RefCell::new(HashMap::new());
    static WIDTHS: RefCell<HashMap<(String, u32, u16), f32>> = RefCell::new(HashMap::new());
}

fn body_area() -> (f32, f32, f32, f32) {
    // x, y, w, h in DIP.
    (
        NAV_W + CONTENT_PAD,
        HEADER_H,
        PANEL_W - NAV_W - CONTENT_PAD * 2.0,
        PANEL_H - HEADER_H - 18.0,
    )
}

fn text_format(size: f32, weight: u16, align: u8, icon: bool) -> Option<IDWriteTextFormat> {
    let key = ((size * 10.0) as u32, weight, align, icon);
    if let Some(f) = FORMATS.with(|c| c.borrow().get(&key).cloned()) {
        return Some(f);
    }
    let dwrite = dwrite()?;
    let family = if icon { w!("Segoe Fluent Icons") } else { w!("Segoe UI Variable Text") };
    let fallback = if icon { w!("Segoe MDL2 Assets") } else { w!("Segoe UI") };
    let format = unsafe {
        dwrite
            .CreateTextFormat(
                family,
                None,
                DWRITE_FONT_WEIGHT(weight as i32),
                DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                size,
                w!("en-us"),
            )
            .or_else(|_| {
                dwrite.CreateTextFormat(
                    fallback,
                    None,
                    DWRITE_FONT_WEIGHT(weight as i32),
                    DWRITE_FONT_STYLE_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    size,
                    w!("en-us"),
                )
            })
            .ok()?
    };
    unsafe {
        let _ = format.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
        let _ = format.SetTextAlignment(match align {
            1 => DWRITE_TEXT_ALIGNMENT_CENTER,
            2 => DWRITE_TEXT_ALIGNMENT_TRAILING,
            _ => DWRITE_TEXT_ALIGNMENT_LEADING,
        });
        let _ = format.SetWordWrapping(windows::Win32::Graphics::DirectWrite::DWRITE_WORD_WRAPPING_NO_WRAP);
    }
    FORMATS.with(|c| {
        c.borrow_mut().insert(key, format.clone());
    });
    Some(format)
}

fn measure(text: &str, size: f32, weight: u16) -> f32 {
    let key = (text.to_string(), (size * 10.0) as u32, weight);
    if let Some(w) = WIDTHS.with(|c| c.borrow().get(&key).copied()) {
        return w;
    }
    let width = (|| {
        let dwrite: IDWriteFactory = dwrite()?;
        let format = text_format(size, weight, 0, false)?;
        let wide: Vec<u16> = text.encode_utf16().collect();
        let layout = unsafe { dwrite.CreateTextLayout(&wide, &format, 10000.0, 100.0).ok()? };
        let mut metrics = DWRITE_TEXT_METRICS::default();
        unsafe {
            let _ = layout.GetMetrics(&mut metrics);
        }
        Some(metrics.width.ceil())
    })()
    .unwrap_or(0.0);
    WIDTHS.with(|c| {
        let mut map = c.borrow_mut();
        if map.len() > 512 {
            map.clear();
        }
        map.insert(key, width);
    });
    width
}

/// The painter handed to a page function. Coordinates are DIP; the
/// scale to physical pixels happens here, once.
struct Painter<'a> {
    rt: &'a ID2D1RenderTarget,
    scale: f32,
    pal: &'a Palette,
}

impl Painter<'_> {
    fn fill(&self, x: f32, y: f32, w: f32, h: f32, c: D2D1_COLOR_F) {
        unsafe {
            if let Ok(brush) = self.rt.CreateSolidColorBrush(&c, None) {
                self.rt.FillRectangle(
                    &D2D_RECT_F {
                        left: x * self.scale,
                        top: y * self.scale,
                        right: (x + w) * self.scale,
                        bottom: (y + h) * self.scale,
                    },
                    &brush,
                );
            }
        }
    }
    fn accent_color(&self) -> D2D1_COLOR_F {
        let a = self.pal.accent;
        D2D1_COLOR_F {
            r: a.R as f32 / 255.0,
            g: a.G as f32 / 255.0,
            b: a.B as f32 / 255.0,
            a: 1.0,
        }
    }
    fn text(&self, s: &str, x: f32, y: f32, w: f32, h: f32, size: f32, weight: u16, c: D2D1_COLOR_F) {
        self.text_align(s, x, y, w, h, size, weight, c, 0);
    }
    fn center(&self, s: &str, x: f32, y: f32, w: f32, h: f32, size: f32, weight: u16, c: D2D1_COLOR_F) {
        self.text_align(s, x, y, w, h, size, weight, c, 1);
    }
    fn text_align(&self, s: &str, x: f32, y: f32, w: f32, h: f32, size: f32, weight: u16, c: D2D1_COLOR_F, align: u8) {
        let Some(format) = text_format(size * self.scale, weight, align, false) else {
            return;
        };
        unsafe {
            if let Ok(brush) = self.rt.CreateSolidColorBrush(&c, None) {
                let wide: Vec<u16> = s.encode_utf16().collect();
                self.rt.DrawText(
                    &wide,
                    &format,
                    &D2D_RECT_F {
                        left: x * self.scale,
                        top: y * self.scale,
                        right: (x + w) * self.scale,
                        bottom: (y + h) * self.scale,
                    },
                    &brush,
                    D2D1_DRAW_TEXT_OPTIONS_NONE,
                    DWRITE_MEASURING_MODE_NATURAL,
                );
            }
        }
    }
    fn para(&self, s: &str, x: f32, y: f32, w: f32, size: f32, c: D2D1_COLOR_F) -> f32 {
        // Wrapped paragraph; returns its height in DIP.
        let Some(dwrite) = dwrite() else { return 0.0 };
        let Some(format) = text_format(size * self.scale, 400, 0, false) else {
            return 0.0;
        };
        unsafe {
            let _ = format.SetWordWrapping(windows::Win32::Graphics::DirectWrite::DWRITE_WORD_WRAPPING_WRAP);
            let wide: Vec<u16> = s.encode_utf16().collect();
            let Ok(layout) = dwrite.CreateTextLayout(&wide, &format, w * self.scale, 10000.0) else {
                return 0.0;
            };
            let mut metrics = DWRITE_TEXT_METRICS::default();
            let _ = layout.GetMetrics(&mut metrics);
            if let Ok(brush) = self.rt.CreateSolidColorBrush(&c, None) {
                self.rt.DrawTextLayout(
                    windows::Win32::Graphics::Direct2D::Common::D2D_POINT_2F {
                        x: x * self.scale,
                        y: y * self.scale,
                    },
                    &layout,
                    &brush,
                    D2D1_DRAW_TEXT_OPTIONS_NONE,
                );
            }
            let _ = format.SetWordWrapping(windows::Win32::Graphics::DirectWrite::DWRITE_WORD_WRAPPING_NO_WRAP);
            metrics.height / self.scale
        }
    }
    fn clip(&self, x: f32, y: f32, w: f32, h: f32) {
        unsafe {
            self.rt.PushAxisAlignedClip(
                &D2D_RECT_F {
                    left: x * self.scale,
                    top: y * self.scale,
                    right: (x + w) * self.scale,
                    bottom: (y + h) * self.scale,
                },
                windows::Win32::Graphics::Direct2D::D2D1_ANTIALIAS_MODE_ALIASED,
            );
        }
    }
    fn unclip(&self) {
        unsafe {
            self.rt.PopAxisAlignedClip();
        }
    }
    fn glyph(&self, g: char, x: f32, y: f32, w: f32, h: f32, size: f32, c: D2D1_COLOR_F) {
        let Some(format) = text_format(size * self.scale, 400, 1, true) else {
            return;
        };
        unsafe {
            if let Ok(brush) = self.rt.CreateSolidColorBrush(&c, None) {
                let wide: Vec<u16> = g.encode_utf16(&mut [0u16; 2]).to_vec();
                self.rt.DrawText(
                    &wide,
                    &format,
                    &D2D_RECT_F {
                        left: x * self.scale,
                        top: y * self.scale,
                        right: (x + w) * self.scale,
                        bottom: (y + h) * self.scale,
                    },
                    &brush,
                    D2D1_DRAW_TEXT_OPTIONS_NONE,
                    DWRITE_MEASURING_MODE_NATURAL,
                );
            }
        }
    }
}

fn param_bool(config: &AppConfig, module: &str, key: &str, default: bool) -> bool {
    config
        .modules
        .iter()
        .find(|m| m.id == module)
        .and_then(|m| m.params.get(key))
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}
fn param_string(config: &AppConfig, module: &str, key: &str, default: &str) -> String {
    config
        .modules
        .iter()
        .find(|m| m.id == module)
        .and_then(|m| m.params.get(key))
        .and_then(|v| v.as_str())
        .unwrap_or(default)
        .to_string()
}
fn param_u64(config: &AppConfig, module: &str, key: &str, default: u64) -> u64 {
    config
        .modules
        .iter()
        .find(|m| m.id == module)
        .and_then(|m| m.params.get(key))
        .and_then(|v| v.as_u64())
        .unwrap_or(default)
}
fn param_list(config: &AppConfig, module: &str, key: &str) -> String {
    config
        .modules
        .iter()
        .find(|m| m.id == module)
        .and_then(|m| m.params.get(key))
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default()
}
fn module_enabled(config: &AppConfig, module: &str) -> bool {
    config
        .modules
        .iter()
        .find(|m| m.id == module)
        .map(|m| m.enabled)
        .unwrap_or(true)
}
fn module_name(id: &str) -> &'static str {
    match id {
        "link_detector" => "Link Detector",
        "fbclid_stripper" => "Facebook",
        "query_stripper" => "Query Stripper",
        _ => "Module",
    }
}

fn para_height(s: &str, w: f32, size: f32, scale: f32) -> f32 {
    let Some(dwrite) = dwrite() else { return 0.0 };
    let Some(format) = text_format(size * scale, 400, 0, false) else {
        return 0.0;
    };
    unsafe {
        let _ = format.SetWordWrapping(windows::Win32::Graphics::DirectWrite::DWRITE_WORD_WRAPPING_WRAP);
        let wide: Vec<u16> = s.encode_utf16().collect();
        let height = dwrite
            .CreateTextLayout(&wide, &format, w * scale, 10000.0)
            .map(|layout| {
                let mut metrics = DWRITE_TEXT_METRICS::default();
                let _ = layout.GetMetrics(&mut metrics);
                metrics.height / scale
            })
            .unwrap_or(0.0);
        let _ = format.SetWordWrapping(windows::Win32::Graphics::DirectWrite::DWRITE_WORD_WRAPPING_NO_WRAP);
        height
    }
}

/// Builds one page: draws rows and records their spots in one pass.
/// With `painter: None` it only measures (dry run), so the body
/// surface can be sized before painting.
struct List<'a> {
    painter: Option<&'a Painter<'a>>,
    editing: Option<(Field, &'a TextBox)>,
    scale: f32,
    pal: &'a Palette,
    config: &'a AppConfig,
    w: f32,
    y: f32,
    spots: Vec<Spot>,
}

impl List<'_> {
    fn section(&mut self, title: &str) {
        self.y += 10.0;
        if let Some(p) = self.painter {
            p.text(title, 4.0, self.y, self.w - 8.0, 24.0, 12.5, 600, self.pal.dim);
        }
        self.y += 30.0;
    }
    fn card(&mut self, title: &str, sub: &str, ctl_w: f32) -> Option<(f32, f32, f32, f32)> {
        // Returns the card rect (x, y, w, h) in body coordinates.
        let h = if sub.is_empty() { 48.0 } else { ROW_H };
        let rect = (0.0, self.y, self.w, h);
        self.y += h + ROW_GAP;
        if let Some(p) = self.painter {
            p.fill(rect.0, rect.1, rect.2, rect.3, self.pal.card);
            let text_w = self.w - ROW_PAD * 2.0 - ctl_w - 14.0;
            if sub.is_empty() {
                p.text(title, ROW_PAD, rect.1, text_w, h, 13.5, 400, self.pal.text);
            } else {
                p.text(title, ROW_PAD, rect.1 + 7.0, text_w, 20.0, 13.5, 400, self.pal.text);
                p.text(sub, ROW_PAD, rect.1 + 27.0, text_w, 18.0, 12.0, 400, self.pal.faint);
            }
        }
        Some(rect)
    }
    fn toggle(&mut self, title: &str, sub: &str, on: bool, toggle: Toggle) {
        let Some((x, y, w, h)) = self.card(title, sub, 44.0) else { return };
        if let Some(p) = self.painter {
            // Square switch: track + knob, accent when on.
            let tx = x + w - ROW_PAD - 42.0;
            let ty = y + h / 2.0 - 12.0;
            let track = if on { p.accent_color() } else { self.pal.track };
            p.fill(tx, ty, 42.0, 24.0, track);
            let knob_x = if on { tx + 42.0 - 3.0 - 18.0 } else { tx + 3.0 };
            let knob = if on { self.pal.on_accent } else { self.pal.dim };
            p.fill(knob_x, ty + 3.0, 18.0, 18.0, knob);
        }
        // The whole row is the spot, like Smooth.
        self.spots.push(Spot { x, y, w, h, body: true, act: Act::Toggle(toggle) });
    }
    fn segments(&mut self, title: &str, sub: &str, items: &[(&'static str, bool)]) {
        let cell_w = items
            .iter()
            .map(|(label, _)| measure(label, 12.5, 600) + 28.0)
            .fold(0.0f32, f32::max);
        let total_w = cell_w * items.len() as f32 + 6.0;
        let Some((x, y, w, h)) = self.card(title, sub, total_w) else { return };
        let sx = x + w - ROW_PAD - total_w;
        let sy = y + h / 2.0 - 17.0;
        if let Some(p) = self.painter {
            p.fill(sx, sy, total_w, 34.0, self.pal.well);
        }
        for (i, (label, on)) in items.iter().enumerate() {
            let cx = sx + 3.0 + cell_w * i as f32;
            if let Some(p) = self.painter {
                if *on {
                    p.fill(cx, sy + 3.0, cell_w - 3.0, 28.0, self.pal.card);
                    // Accent underline marks the chosen cell.
                    p.fill(cx, sy + 31.0, cell_w - 3.0, 2.0, p.accent_color());
                }
                let c = if *on { self.pal.text } else { self.pal.dim };
                p.center(label, cx, sy, cell_w - 3.0, 34.0, 12.5, if *on { 600 } else { 400 }, c);
            }
            self.spots.push(Spot {
                x: cx,
                y: sy,
                w: cell_w - 3.0,
                h: 34.0,
                body: true,
                act: Act::Scheme(label),
            });
        }
    }
    fn field(&mut self, title: &str, sub: &str, value: &str, field: Field) {
        let ctl_w = (self.w * 0.38).min(300.0);
        let Some((x, y, w, h)) = self.card(title, sub, ctl_w) else { return };
        let fx = x + w - ROW_PAD - ctl_w;
        let fy = y + h / 2.0 - 17.0;
        if let Some(p) = self.painter {
            p.fill(fx, fy, ctl_w, 34.0, self.pal.well);
            match self.editing.filter(|(f, _)| *f == field) {
                Some((_, draft)) => {
                    // Editing: draft text, selection, IME composition
                    // underlined, caret kept in view by shifting.
                    p.fill(fx, fy + 32.0, ctl_w, 2.0, p.accent_color());
                    let shown = draft.display_text();
                    let prefix_w = |at: usize| {
                        let prefix: String = shown.chars().take(at).collect();
                        measure(&prefix, 13.0, 400)
                    };
                    let caret_x = prefix_w(draft.display_caret());
                    let shift = (caret_x - (ctl_w - 28.0)).max(0.0);
                    p.clip(fx + 2.0, fy, ctl_w - 4.0, 34.0);
                    if let Some((a, b)) = draft.preedit_range() {
                        let (lx, rx) = (prefix_w(a), prefix_w(b));
                        p.fill(fx + 12.0 + lx - shift, fy + 26.0, (rx - lx).max(2.0), 1.5, p.accent_color());
                    } else {
                        let (a, b) = draft.selection();
                        if a != b {
                            let (lx, rx) = (prefix_w(a), prefix_w(b));
                            let mut sel = p.accent_color();
                            sel.a = 0.35;
                            p.fill(fx + 12.0 + lx - shift, fy + 5.0, rx - lx, 24.0, sel);
                        }
                    }
                    p.text(&shown, fx + 12.0 - shift, fy, ctl_w + shift + 200.0, 34.0, 13.0, 400, self.pal.text);
                    p.unclip();
                }
                None => {
                    p.text(value, fx + 12.0, fy, ctl_w - 40.0, 34.0, 13.0, 400, self.pal.text);
                    p.glyph('\u{e70f}', fx + ctl_w - 32.0, fy, 24.0, 34.0, 13.0, self.pal.faint);
                }
            }
        }
        self.spots.push(Spot { x: fx, y: fy, w: ctl_w, h: 34.0, body: true, act: Act::Field(field) });
    }
    fn module_row(&mut self, id: &'static str, enabled: bool, first: bool, last: bool) {
        let Some((x, y, w, h)) = self.card(module_name(id), id, 84.0) else { return };
        for (i, (glyph, delta, disabled)) in [
            ('\u{e70e}', -1i32, first),
            ('\u{e70d}', 1i32, last),
        ]
        .iter()
        .enumerate()
        {
            let bx = x + w - ROW_PAD - 76.0 + i as f32 * 40.0;
            let by = y + h / 2.0 - 16.0;
            if let Some(p) = self.painter {
                p.fill(bx, by, 36.0, 32.0, self.pal.track);
                let c = if *disabled { self.pal.faint } else { self.pal.text };
                p.glyph(*glyph, bx, by, 36.0, 32.0, 13.0, c);
            }
            if !disabled {
                self.spots.push(Spot {
                    x: bx,
                    y: by,
                    w: 36.0,
                    h: 32.0,
                    body: true,
                    act: Act::MoveModule(id, *delta),
                });
            }
        }
        if let Some(p) = self.painter {
            if !enabled {
                p.text("off", x + w - ROW_PAD - 116.0, y, 32.0, h, 12.0, 600, self.pal.faint);
            }
        }
    }
    fn note(&mut self, text: &str) {
        let w = self.w - 8.0;
        let h = match self.painter {
            Some(p) => p.para(text, 4.0, self.y + 4.0, w, 12.5, self.pal.dim),
            None => para_height(text, w, 12.5, self.scale),
        };
        self.y += h + 14.0;
    }
}

fn page_rows(list: &mut List, page: usize) {
    let cfg = list.config;
    match page {
        0 => {
            list.section("Basics");
            list.toggle("Run automatically", "The pipeline runs on every copy", cfg.auto_run, Toggle::AutoRun);
            list.toggle(
                "Overwrite clipboard",
                "Off is dry-run: modules run, the clipboard is untouched",
                cfg.overwrite_clipboard,
                Toggle::Overwrite,
            );
            list.field(
                "Max chars",
                "Longer text skips the pipeline entirely",
                &cfg.max_chars.to_string(),
                Field::MaxChars,
            );
            list.section("Module order");
            let mut modules: Vec<&crate::config::ModuleConfig> = cfg.modules.iter().collect();
            modules.sort_by_key(|m| m.order);
            let count = modules.len();
            for (i, m) in modules.iter().enumerate() {
                let id: &'static str = match m.id.as_str() {
                    "link_detector" => "link_detector",
                    "fbclid_stripper" => "fbclid_stripper",
                    "query_stripper" => "query_stripper",
                    _ => continue,
                };
                list.module_row(id, m.enabled, i == 0, i + 1 == count);
            }
            list.note("Modules run top to bottom on copied text. Changes apply and save immediately; there is no Save button.");
        }
        1 => {
            list.section("Link Detector");
            list.toggle("Enable this module", "", module_enabled(cfg, "link_detector"), Toggle::ModuleEnabled("link_detector"));
            list.toggle(
                "Allow missing scheme",
                "example.com becomes https://example.com",
                param_bool(cfg, "link_detector", "allow_missing_scheme", true),
                Toggle::ParamBool("link_detector", "allow_missing_scheme", true),
            );
            list.toggle(
                "Allow localhost",
                "",
                param_bool(cfg, "link_detector", "allow_localhost", true),
                Toggle::ParamBool("link_detector", "allow_localhost", true),
            );
            list.toggle(
                "Allow IP addresses",
                "",
                param_bool(cfg, "link_detector", "allow_ip", true),
                Toggle::ParamBool("link_detector", "allow_ip", true),
            );
            let scheme = param_string(cfg, "link_detector", "default_scheme", "https");
            list.segments(
                "Default scheme",
                "Added when a link has none",
                &[("http", scheme == "http"), ("https", scheme == "https")],
            );
            list.field(
                "Max length",
                "Longer text is not treated as a link",
                &param_u64(cfg, "link_detector", "max_len", 2048).to_string(),
                Field::LinkMaxLen,
            );
        }
        2 => {
            list.section("Facebook");
            list.toggle("Enable this module", "", module_enabled(cfg, "fbclid_stripper"), Toggle::ModuleEnabled("fbclid_stripper"));
            list.field(
                "Parameters to strip",
                "Comma-separated",
                &param_list(cfg, "fbclid_stripper", "strip"),
                Field::FbStrip,
            );
            list.toggle(
                "Case-insensitive",
                "Match parameter names regardless of case",
                param_bool(cfg, "fbclid_stripper", "case_insensitive", true),
                Toggle::ParamBool("fbclid_stripper", "case_insensitive", true),
            );
        }
        3 => {
            list.section("Translator");
            list.toggle("Show translation pill", "Copy a word or short phrase to see its meaning", cfg.translator.enabled, Toggle::TranslatorEnabled);
            list.field("Max words", "In a copied phrase", &cfg.translator.max_words.to_string(), Field::TrWords);
            list.field("Max chars", "In a copied phrase", &cfg.translator.max_len.to_string(), Field::TrLen);
            list.note("The translator never overwrites the clipboard: it only shows a pill with the translation of the copied word or short phrase. On a miss it shows nothing.");
        }
        4 => {
            list.section("Query Stripper");
            list.toggle("Enable this module", "", module_enabled(cfg, "query_stripper"), Toggle::ModuleEnabled("query_stripper"));
            list.field(
                "Hosts",
                "Comma-separated",
                &param_list(cfg, "query_stripper", "hosts"),
                Field::QsHosts,
            );
            list.note("For these hosts, everything after the ? is removed, including the ? itself. Other hosts are left untouched.");
        }
        _ => {
            list.section("QR Scanner");
            list.toggle("Scan copied images", "Look for QR codes in copied images", cfg.qr_scanner.enabled, Toggle::QrEnabled);
            list.toggle(
                "Click copies the link",
                "Clicking the pill copies the suggested link",
                cfg.qr_scanner.copy_on_click,
                Toggle::QrCopy,
            );
            list.field(
                "Skip images over",
                "Longest side in pixels; larger images are not scanned",
                &cfg.qr_scanner.max_side.to_string(),
                Field::QrSide,
            );
            list.note("The link is never opened automatically and the image is never overwritten: only a click on the pill copies the link. Images without a QR code show nothing.");
        }
    }
}

fn frame_visual(
    compositor: &windows::UI::Composition::Compositor,
    pal: &Palette,
    ring: bool,
) -> Option<ContainerVisual> {
    // Unit-size frame scaled by transform? Composition visuals scale
    // their children, which would stretch the stroke. Instead the
    // frame is built at panel size and clipped/moved by offset with
    // size set per spot via SetSize on children is complex; simpler:
    // a glow sprite + ring shape rebuilt per spot size is wasteful.
    // Compromise used here: one glow sprite whose Size is set per
    // spot (sprites stretch cleanly), plus a ring shape visual whose
    // geometry is replaced per spot (cheap, no surface).
    let container = compositor.CreateContainerVisual().ok()?;
    container.SetOpacity(0.0).ok()?;
    let glow = compositor.CreateSpriteVisual().ok()?;
    glow.SetBrush(&compositor.CreateColorBrushWithColor(color(18, 255, 255, 255)).ok()?)
        .ok()?;
    if pal.dark {
        // keep light glow on dark
    } else {
        glow.SetBrush(&compositor.CreateColorBrushWithColor(color(14, 0, 0, 0)).ok()?)
            .ok()?;
    }
    container.Children().ok()?.InsertAtTop(&glow).ok()?;
    if ring {
        let shape = shape_visual(compositor, 10.0, 10.0, None, Some((pal.accent, 1.5)))?;
        container.Children().ok()?.InsertAtTop(&shape).ok()?;
    }
    Some(container)
}

fn place_frame(frame: &ContainerVisual, spot: &Spot, scale: f32, glide_from: Option<(f32, f32)>, reduced: bool, accent: windows::UI::Color) {
    let (x, y) = (spot.x * scale, spot.y * scale);
    let (w, h) = (spot.w * scale, spot.h * scale);
    if let Ok(children) = frame.Children() {
        if let Ok(first) = children.First() {
            if let Ok(glow) = first.Current() {
                let _ = glow.SetSize(Vector2 { X: w, Y: h });
            }
        }
    }
    // Ring shape: second child, geometry replaced to spot size.
    if let Some(compositor) = compositor() {
        if let Ok(children) = frame.Children() {
            if let Ok(iter) = children.First() {
                if iter.MoveNext().unwrap_or(false) {
                    if let Ok(ring_visual) = iter.Current() {
                        if let Ok(shape_visual) =
                            windows::core::Interface::cast::<windows::UI::Composition::ShapeVisual>(&ring_visual)
                        {
                            if let Ok(shapes) = shape_visual.Shapes() {
                                shapes.Clear().ok();
                                if let Some(geo) = crate::glass::rect_geometry(&compositor, w, h) {
                                    if let Ok(shape) = compositor.CreateSpriteShapeWithGeometry(&geo) {
                                        if let Ok(brush) =
                                            compositor.CreateColorBrushWithColor(accent)
                                        {
                                            let _ = shape.SetStrokeBrush(&brush);
                                        }
                                        let _ = shape.SetStrokeThickness(1.5 * scale);
                                        let _ = shapes.Append(&shape);
                                    }
                                }
                            }
                            let _ = shape_visual.SetSize(Vector2 { X: w, Y: h });
                        }
                    }
                }
            }
        }
    }
    if reduced || glide_from.is_none() {
        // Put it there at once. A spring from a value to itself is
        // skipped by the compositor and would leave the frame at its
        // old offset (Smooth's DESIGN.md calls this out).
        let _ = frame.SetOffset(Vector3 { X: x, Y: y, Z: 0.0 });
        if let Some(compositor) = compositor() {
            for (axis, value) in [("Offset.X", x), ("Offset.Y", y)] {
                if let Ok(anim) = compositor.CreateScalarKeyFrameAnimation() {
                    let _ = anim.InsertKeyFrame(1.0, value);
                    let _ = anim.SetDuration(windows::Foundation::TimeSpan { Duration: 10_000 });
                    let _ = frame.StartAnimation(&HSTRING::from(axis), &anim);
                }
            }
            fade(&compositor, frame, 0.0, 1.0, 100);
        } else {
            let _ = frame.SetOpacity(1.0);
        }
        return;
    }
    if let Some(compositor) = compositor() {
        let (fx, fy) = glide_from.unwrap();
        for (axis, from, to) in [("Offset.X", fx, x), ("Offset.Y", fy, y)] {
            if (from - to).abs() > 0.5 {
                if let Some(anim) = spring_scalar(&compositor, SPRING_FOLLOW, from, to) {
                    let _ = frame.StartAnimation(&HSTRING::from(axis), &anim);
                }
            }
        }
        fade(&compositor, frame, 0.0, 1.0, 100);
    }
}

fn hide_frame(frame: &ContainerVisual, reduced: bool) {
    if reduced {
        let _ = frame.SetOpacity(0.0);
    } else if let Some(compositor) = compositor() {
        fade(&compositor, frame, 1.0, 0.0, 100);
    }
}

/// Open the glass settings panel centred on the monitor under the
/// cursor. Returns false if the glass stack is unavailable.
pub fn open(main: HWND, path: PathBuf, config: AppConfig) -> bool {
    // Already open: bring it to the front, refresh its config copy.
    let existing = SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        if let Some(s) = slot.as_mut() {
            s.config = config.clone();
            Some(s.hwnd)
        } else {
            None
        }
    });
    if let Some(hwnd) = existing {
        unsafe {
            let _ = ShowWindow(hwnd, SW_SHOW);
            let _ = SetForegroundWindow(hwnd);
        }
        paint_body();
        return true;
    }
    debug_log("settings open");
    let Some(compositor) = compositor() else {
        debug_log("host failed");
        return false;
    };
    let pal = palette();
    let reduced = reduced_motion();
    let mut cursor = POINT { x: 0, y: 0 };
    unsafe {
        let _ = GetCursorPos(&mut cursor);
    }
    let (work, scale) = monitor_at(cursor);
    let panel_w = PANEL_W * scale;
    let panel_h = PANEL_H * scale;
    let margin = MARGIN * scale;
    let panel_x = ((work.left + work.right) as f32 / 2.0 - panel_w / 2.0).round();
    let panel_y = ((work.top + work.bottom) as f32 / 2.0 - panel_h / 2.0).round();

    let Some(hwnd) = create_glass_window(
        w!("ClipToolGlassSettings"),
        settings_wnd_proc,
        (panel_x - margin) as i32,
        (panel_y - margin) as i32,
        (panel_w + margin * 2.0) as i32,
        (panel_h + margin * 2.0) as i32,
        true,
    ) else {
        debug_log("window create failed");
        return false;
    };

    let built = build(&compositor, &pal, scale, panel_w, panel_h);
    let Some((root, chrome, body_layer, scroller, hover_chrome, hover_body, ring_chrome, ring_body, thumb, caret)) = built else {
        debug_log("build failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };
    let _ = root.SetOffset(Vector3 { X: margin, Y: margin, Z: 0.0 });
    let _ = root.SetCenterPoint(Vector3 { X: panel_w / 2.0, Y: panel_h / 2.0, Z: 0.0 });
    let Some(target) = attach(hwnd, &compositor, &root) else {
        debug_log("attach failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };

    SETTINGS.with(|cell| {
        *cell.borrow_mut() = Some(Settings {
            hwnd,
            main,
            config,
            path,
            page: 0,
            scale,
            pal,
            status: "Changes apply immediately".to_string(),
            spots: Vec::new(),
            hover: None,
            focus: None,
            hover_pos: None,
            ring_pos: None,
            scroll: 0.0,
            body_total: 0.0,
            chrome,
            body_layer,
            scroller,
            hover_chrome,
            hover_body,
            ring_chrome,
            ring_body,
            thumb,
            caret,
            caret_on: false,
            editing: None,
            root: root.clone(),
            closing: false,
            reduced_motion: reduced,
            _target: target,
        });
    });
    paint_chrome();
    paint_body();
    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = SetForegroundWindow(hwnd);
    }
    if !reduced {
        let _ = root.SetOpacity(0.0);
        fade(&compositor, &root, 0.0, 1.0, 140);
        spring_scale(&compositor, &root, SPRING_OPEN, 0.96, 1.0);
    }
    true
}

#[allow(clippy::type_complexity)]
fn build(
    compositor: &windows::UI::Composition::Compositor,
    pal: &Palette,
    scale: f32,
    panel_w: f32,
    panel_h: f32,
) -> Option<(
    ContainerVisual,
    Layer,
    Layer,
    ContainerVisual,
    ContainerVisual,
    ContainerVisual,
    ContainerVisual,
    ContainerVisual,
    SpriteVisual,
    SpriteVisual,
)> {
    let (root, body) = glass_island(compositor, pal, panel_w, panel_h, scale)?;
    let children = body.Children().ok()?;

    let chrome = Layer::new(compositor)?;
    children.InsertAtTop(&chrome.visual).ok()?;

    // Body clip + scroller: scrolling moves the scroller, nothing
    // repaints.
    let (bx, by, bw, bh) = body_area();
    let clip = compositor.CreateContainerVisual().ok()?;
    clip.SetOffset(Vector3 { X: bx * scale, Y: by * scale, Z: 0.0 }).ok()?;
    clip.SetSize(Vector2 { X: bw * scale, Y: bh * scale }).ok()?;
    clip.SetClip(&compositor.CreateInsetClip().ok()?).ok()?;
    let scroller = compositor.CreateContainerVisual().ok()?;
    clip.Children().ok()?.InsertAtTop(&scroller).ok()?;
    children.InsertAtTop(&clip).ok()?;

    let body_layer = Layer::new(compositor)?;
    scroller.Children().ok()?.InsertAtTop(&body_layer.visual).ok()?;

    let hover_body = frame_visual(compositor, pal, false)?;
    scroller.Children().ok()?.InsertAtTop(&hover_body).ok()?;
    let ring_body = frame_visual(compositor, pal, true)?;
    scroller.Children().ok()?.InsertAtTop(&ring_body).ok()?;

    let hover_chrome = frame_visual(compositor, pal, false)?;
    children.InsertAtTop(&hover_chrome).ok()?;
    let ring_chrome = frame_visual(compositor, pal, true)?;
    children.InsertAtTop(&ring_chrome).ok()?;

    // Scrollbar thumb.
    let thumb = compositor.CreateSpriteVisual().ok()?;
    thumb.SetBrush(&compositor.CreateColorBrushWithColor(color(90, 160, 160, 170)).ok()?).ok()?;
    thumb.SetOpacity(0.0).ok()?;
    children.InsertAtTop(&thumb).ok()?;

    // Text caret: a thin accent sprite in the scroller, blinked by a
    // timer only while a field is being edited.
    let caret = compositor.CreateSpriteVisual().ok()?;
    caret
        .SetBrush(&compositor.CreateColorBrushWithColor(pal.accent).ok()?)
        .ok()?;
    caret.SetOpacity(0.0).ok()?;
    scroller.Children().ok()?.InsertAtTop(&caret).ok()?;

    Some((root, chrome, body_layer, scroller, hover_chrome, hover_body, ring_chrome, ring_body, thumb, caret))
}

fn paint_chrome() {
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        let scale = s.scale;
        let page = s.page;
        let status = s.status.clone();
        let path_text = s.path.display().to_string();
        let mut spots: Vec<Spot> = Vec::new();
        let pal = &s.pal;
        let painted = s.chrome.paint(PANEL_W * scale, PANEL_H * scale, |rt| {
            let p = Painter { rt, scale, pal };
            // Nav header.
            p.glyph('\u{e77f}', 20.0, 18.0, 28.0, 32.0, 18.0, p.accent_color());
            p.text("Clipboard Tool", 52.0, 18.0, NAV_W - 60.0, 32.0, 15.0, 600, pal.text);
            // Nav items.
            let mut y = 66.0;
            for (i, (name, glyph)) in PAGES.iter().enumerate() {
                let on = i == page;
                if on {
                    p.fill(12.0, y, NAV_W - 24.0, 40.0, pal.card);
                    p.fill(12.0, y, 3.0, 40.0, p.accent_color());
                }
                let gc = if on { p.accent_color() } else { pal.dim };
                p.glyph(*glyph, 24.0, y, 24.0, 40.0, 15.0, gc);
                p.text(name, 56.0, y, NAV_W - 68.0, 40.0, 13.0, if on { 600 } else { 400 }, pal.text);
                spots.push(Spot { x: 12.0, y, w: NAV_W - 24.0, h: 40.0, body: false, act: Act::Page(i) });
                y += 44.0;
            }
            // Divider.
            p.fill(NAV_W, 16.0, 1.0, PANEL_H - 32.0, pal.line);
            // Header: page title + close.
            p.text(PAGES[page].0, NAV_W + CONTENT_PAD, 16.0, 400.0, 36.0, 20.0, 600, pal.text);
            let close_x = PANEL_W - CONTENT_PAD - 32.0;
            p.glyph('\u{e711}', close_x, 18.0, 32.0, 32.0, 14.0, pal.dim);
            spots.push(Spot { x: close_x, y: 18.0, w: 32.0, h: 32.0, body: false, act: Act::Close });
            // Footer status + file path, in the nav column.
            p.text(&status, 20.0, PANEL_H - 64.0, NAV_W - 36.0, 20.0, 11.5, 400, pal.dim);
            p.text(&path_text, 20.0, PANEL_H - 42.0, NAV_W - 36.0, 20.0, 11.0, 400, pal.faint);
            Some(())
        });
        if painted.is_some() {
            // Chrome spots first, body spots appended by paint_body.
            s.spots.retain(|spot| spot.body);
            let mut all = spots;
            all.append(&mut s.spots);
            s.spots = all;
        }
    });
}

fn paint_body() {
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        let scale = s.scale;
        let page = s.page;
        let (_, _, bw, bh) = body_area();
        // Dry run to size the surface.
        let total = {
            let mut list = List { painter: None, editing: None, scale, pal: &s.pal, config: &s.config, w: bw, y: 0.0, spots: Vec::new() };
            page_rows(&mut list, page);
            list.y + 12.0
        };
        s.body_total = total;
        let max_scroll = (total - bh).max(0.0);
        if s.scroll > max_scroll {
            s.scroll = max_scroll;
            set_scroll_offset(s, true);
        }
        let mut spots: Vec<Spot> = Vec::new();
        let pal = &s.pal;
        let config = &s.config;
        let editing = s.editing.as_ref().map(|e| (e.field, &e.text));
        let painted = s.body_layer.paint(bw * scale, total.max(bh) * scale, |rt| {
            let p = Painter { rt, scale, pal };
            let mut list = List { painter: Some(&p), editing, scale, pal, config, w: bw, y: 0.0, spots: Vec::new() };
            page_rows(&mut list, page);
            spots = list.spots;
            Some(())
        });
        if painted.is_some() {
            s.spots.retain(|spot| !spot.body);
            s.spots.extend(spots);
        }
        update_thumb(s, false);
    });
}

fn set_scroll_offset(s: &Settings, instant: bool) {
    let target = -s.scroll * s.scale;
    if instant || s.reduced_motion {
        let _ = s.scroller.SetOffset(Vector3 { X: 0.0, Y: target, Z: 0.0 });
        return;
    }
    if let Some(compositor) = compositor() {
        // Spring from the previous target: interrupting a scroll
        // still lands smoothly because the spring is re-aimed.
        if let Some(anim) = spring_scalar(&compositor, SPRING_FOLLOW, target + 1.0, target) {
            // from is corrected by the caller storing prev; see scroll_to
            let _ = anim;
        }
    }
}

fn scroll_to(new_scroll: f32) {
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        let (_, _, _, bh) = body_area();
        let max_scroll = (s.body_total - bh).max(0.0);
        let clamped = new_scroll.clamp(0.0, max_scroll);
        let from = -s.scroll * s.scale;
        s.scroll = clamped;
        let to = -clamped * s.scale;
        if s.reduced_motion {
            let _ = s.scroller.SetOffset(Vector3 { X: 0.0, Y: to, Z: 0.0 });
        } else if let Some(compositor) = compositor() {
            if let Some(anim) = spring_scalar(&compositor, SPRING_FOLLOW, from, to) {
                let _ = s.scroller.StartAnimation(&HSTRING::from("Offset.Y"), &anim);
            }
        }
        update_thumb(s, true);
    });
}

fn update_thumb(s: &Settings, show: bool) {
    let (bx, by, bw, bh) = body_area();
    let scale = s.scale;
    if s.body_total <= bh {
        let _ = s.thumb.SetOpacity(0.0);
        return;
    }
    let thumb_h = (bh * bh / s.body_total).max(36.0);
    let max_scroll = s.body_total - bh;
    let thumb_y = by + (bh - thumb_h) * (s.scroll / max_scroll);
    let _ = s.thumb.SetSize(Vector2 { X: 4.0 * scale, Y: thumb_h * scale });
    let _ = s.thumb.SetOffset(Vector3 {
        X: (bx + bw + 10.0) * scale,
        Y: thumb_y * scale,
        Z: 0.0,
    });
    if show {
        let _ = s.thumb.SetOpacity(1.0);
        unsafe {
            let _ = SetTimer(s.hwnd, TIMER_THUMB, 900, None);
        }
    }
}

fn set_param(config: &mut AppConfig, module: &str, key: &str, value: serde_json::Value) {
    if let Some(m) = config.modules.iter_mut().find(|m| m.id == module) {
        if !m.params.is_object() {
            m.params = serde_json::json!({});
        }
        if let Some(obj) = m.params.as_object_mut() {
            obj.insert(key.to_string(), value);
        }
    }
}

fn save_and_reload() {
    let (main, result) = SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return (None, Ok(())) };
        let result = serde_json::to_string_pretty(&s.config)
            .map_err(|e| format!("Could not serialize config: {}", e))
            .and_then(|text| {
                std::fs::write(&s.path, text)
                    .map_err(|e| format!("Could not write {}: {}", s.path.display(), e))
            });
        match &result {
            Ok(()) => s.status = "Saved, applied immediately".to_string(),
            Err(e) => s.status = e.clone(),
        }
        (Some(s.main), result)
    });
    if let (Some(main), Ok(())) = (main, result) {
        unsafe {
            let _ = PostMessageW(main, crate::win::WM_CONFIG_RELOADED, WPARAM(0), LPARAM(0));
        }
    }
    paint_chrome();
}

fn field_value(config: &AppConfig, field: Field) -> String {
    match field {
        Field::MaxChars => config.max_chars.to_string(),
        Field::LinkMaxLen => param_u64(config, "link_detector", "max_len", 2048).to_string(),
        Field::FbStrip => param_list(config, "fbclid_stripper", "strip"),
        Field::TrWords => config.translator.max_words.to_string(),
        Field::TrLen => config.translator.max_len.to_string(),
        Field::QsHosts => param_list(config, "query_stripper", "hosts"),
        Field::QrSide => config.qr_scanner.max_side.to_string(),
    }
}

fn parse_list(text: &str) -> Vec<String> {
    text.split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

/// Validate and write one field into the config. The rules are the
/// same ones the classic settings window enforced on Save.
fn commit_field(config: &mut AppConfig, field: Field, text: &str) -> Result<(), String> {
    let text = text.trim();
    match field {
        Field::MaxChars => {
            config.max_chars = text
                .parse()
                .map_err(|_| "Max chars must be an integer".to_string())?;
        }
        Field::LinkMaxLen => {
            let v: u64 = text
                .parse()
                .map_err(|_| "Link max length must be an integer".to_string())?;
            set_param(config, "link_detector", "max_len", serde_json::json!(v));
        }
        Field::FbStrip => {
            let list = parse_list(text);
            if list.is_empty() {
                return Err("Strip list is empty; disable the module instead".to_string());
            }
            set_param(config, "fbclid_stripper", "strip", serde_json::json!(list));
        }
        Field::TrWords => {
            config.translator.max_words = text
                .parse::<usize>()
                .ok()
                .filter(|v| *v >= 1)
                .ok_or("Translator max words must be an integer >= 1".to_string())?;
        }
        Field::TrLen => {
            config.translator.max_len = text
                .parse::<usize>()
                .ok()
                .filter(|v| *v >= 1)
                .ok_or("Translator max chars must be an integer >= 1".to_string())?;
        }
        Field::QsHosts => {
            let list = parse_list(text);
            if list.is_empty() {
                return Err("Hosts list is empty; disable the module instead".to_string());
            }
            set_param(config, "query_stripper", "hosts", serde_json::json!(list));
        }
        Field::QrSide => {
            config.qr_scanner.max_side = text
                .parse::<usize>()
                .ok()
                .filter(|v| *v >= 1)
                .ok_or("QR max side must be an integer >= 1".to_string())?;
        }
    }
    Ok(())
}

fn position_caret() {
    SETTINGS.with(|cell| {
        let slot = cell.borrow();
        let Some(s) = slot.as_ref() else { return };
        let Some(edit) = s.editing.as_ref() else {
            let _ = s.caret.SetOpacity(0.0);
            return;
        };
        let shown = edit.text.display_text();
        let prefix: String = shown.chars().take(edit.text.display_caret()).collect();
        let caret_x = measure(&prefix, 13.0, 400);
        let shift = (caret_x - (edit.w - 28.0)).max(0.0);
        let scale = s.scale;
        let _ = s.caret.SetSize(Vector2 { X: 1.6 * scale, Y: 18.0 * scale });
        let _ = s.caret.SetOffset(Vector3 {
            X: (edit.x + 12.0 + caret_x - shift) * scale,
            Y: (edit.y + 8.0) * scale,
            Z: 0.0,
        });
        let _ = s.caret.SetOpacity(1.0);
    });
}

fn refresh_edit() {
    paint_body();
    position_caret();
    // Restart the blink so the caret is solid while typing.
    SETTINGS.with(|cell| {
        if let Some(s) = cell.borrow_mut().as_mut() {
            s.caret_on = true;
            unsafe {
                let _ = SetTimer(s.hwnd, TIMER_CARET, 530, None);
            }
        }
    });
}

fn start_edit(field: Field, spot: &Spot, click_body_x: Option<f32>) {
    // Commit any previous edit first.
    if !commit_edit(false) {
        return;
    }
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        let value = field_value(&s.config, field);
        let mut text = TextBox::new(&value);
        if let Some(click_x) = click_body_x {
            // Place the caret at the clicked character.
            let local = click_x - spot.x - 12.0;
            let mut best = text.len();
            let mut prev_w = 0.0;
            for i in 0..=text.len() {
                let prefix: String = value.chars().take(i).collect();
                let w = measure(&prefix, 13.0, 400);
                if local < (prev_w + w) / 2.0 {
                    best = i.saturating_sub(1);
                    break;
                }
                prev_w = w;
                best = i;
            }
            text.set_caret(best, false);
        }
        s.editing = Some(Edit {
            field,
            text,
            x: spot.x,
            y: spot.y,
            w: spot.w,
            h: spot.h,
        });
        s.status = "Enter to apply, Esc to cancel".to_string();
    });
    paint_chrome();
    refresh_edit();
}

/// End the current edit. With `keep_on_error`, an invalid value
/// keeps editing (Enter); without it, the value reverts (clicking
/// away, switching page, closing). Returns false only when editing
/// continues because the value is invalid.
fn commit_edit(keep_on_error: bool) -> bool {
    let outcome = SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return None };
        let edit = s.editing.take()?;
        let mut config = s.config.clone();
        match commit_field(&mut config, edit.field, &edit.text.text) {
            Ok(()) => {
                s.config = config;
                Some(true)
            }
            Err(message) => {
                if keep_on_error {
                    s.editing = Some(edit);
                    s.status = message;
                    Some(false)
                } else {
                    s.status = format!("{} (reverted)", message);
                    Some(true)
                }
            }
        }
    });
    match outcome {
        None => true,
        Some(false) => {
            paint_chrome();
            refresh_edit();
            false
        }
        Some(true) => {
            stop_caret();
            save_and_reload();
            paint_body();
            true
        }
    }
}

fn cancel_edit() {
    SETTINGS.with(|cell| {
        if let Some(s) = cell.borrow_mut().as_mut() {
            s.editing = None;
            s.status = "Changes apply immediately".to_string();
        }
    });
    stop_caret();
    paint_chrome();
    paint_body();
}

fn stop_caret() {
    SETTINGS.with(|cell| {
        if let Some(s) = cell.borrow().as_ref() {
            let _ = s.caret.SetOpacity(0.0);
            unsafe {
                let _ = KillTimer(s.hwnd, TIMER_CARET);
            }
        }
    });
}

fn is_editing() -> bool {
    SETTINGS.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|s| s.editing.is_some())
            .unwrap_or(false)
    })
}

fn edit_key(key: usize, ctrl: bool, shift: bool) -> bool {
    // Returns true when the key was consumed by the edit.
    let mut changed = false;
    let mut action: Option<&str> = None;
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        let Some(edit) = s.editing.as_mut() else { return };
        let t = &mut edit.text;
        match (key, ctrl) {
            (VK_BACK, _) => {
                t.backspace();
                changed = true;
            }
            (VK_DELETE, _) => {
                t.delete();
                changed = true;
            }
            (VK_LEFT, true) => {
                t.move_caret(Move::WordLeft, shift);
                changed = true;
            }
            (VK_RIGHT, true) => {
                t.move_caret(Move::WordRight, shift);
                changed = true;
            }
            (VK_LEFT, false) => {
                t.move_caret(Move::Left, shift);
                changed = true;
            }
            (VK_RIGHT, false) => {
                t.move_caret(Move::Right, shift);
                changed = true;
            }
            (VK_HOME, _) => {
                t.move_caret(Move::Start, shift);
                changed = true;
            }
            (VK_END, _) => {
                t.move_caret(Move::End, shift);
                changed = true;
            }
            (0x41, true) => {
                t.select_all(); // Ctrl+A
                changed = true;
            }
            (0x43, true) => action = Some("copy"),  // Ctrl+C
            (0x58, true) => action = Some("cut"),   // Ctrl+X
            (0x56, true) => action = Some("paste"), // Ctrl+V
            _ => {}
        }
    });
    match action {
        Some("copy") => {
            copy_selection(false);
            return true;
        }
        Some("cut") => {
            copy_selection(true);
            return true;
        }
        Some("paste") => {
            paste_clipboard();
            return true;
        }
        _ => {}
    }
    if changed {
        refresh_edit();
        return true;
    }
    false
}

fn copy_selection(cut: bool) {
    let (main, hwnd, selected) = SETTINGS.with(|cell| {
        let slot = cell.borrow();
        match slot.as_ref() {
            Some(s) => (
                Some(s.main),
                Some(s.hwnd),
                s.editing.as_ref().map(|e| e.text.selected()).unwrap_or_default(),
            ),
            None => (None, None, String::new()),
        }
    });
    if selected.is_empty() {
        return;
    }
    if let (Some(main), Some(hwnd)) = (main, hwnd) {
        // Guard first, so the pipeline ignores our own clipboard write.
        unsafe {
            let _ = PostMessageW(
                main,
                crate::win::WM_GUARD_HASH,
                WPARAM(crate::win::hash_text(&selected) as usize),
                LPARAM(0),
            );
        }
        write_clipboard(hwnd, &selected);
    }
    if cut {
        SETTINGS.with(|cell| {
            if let Some(s) = cell.borrow_mut().as_mut() {
                if let Some(edit) = s.editing.as_mut() {
                    edit.text.backspace();
                }
            }
        });
        refresh_edit();
    }
}

fn paste_clipboard() {
    let hwnd = SETTINGS.with(|cell| cell.borrow().as_ref().map(|s| s.hwnd));
    let Some(hwnd) = hwnd else { return };
    let Some(text) = read_clipboard(hwnd) else { return };
    // Single-line field: collapse line breaks to spaces.
    let text: String = text
        .chars()
        .map(|c| if c == '\r' || c == '\n' { ' ' } else { c })
        .collect();
    let text = text.trim().to_string();
    if text.is_empty() {
        return;
    }
    SETTINGS.with(|cell| {
        if let Some(s) = cell.borrow_mut().as_mut() {
            if let Some(edit) = s.editing.as_mut() {
                edit.text.insert(&text);
            }
        }
    });
    refresh_edit();
}

const CF_UNICODETEXT: u32 = 13;

fn write_clipboard(hwnd: HWND, text: &str) {
    unsafe {
        if OpenClipboard(hwnd).is_err() {
            return;
        }
        let _ = EmptyClipboard();
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes = wide.len() * 2;
        if let Ok(handle) = GlobalAlloc(GMEM_MOVEABLE, bytes) {
            let ptr = GlobalLock(handle) as *mut u16;
            if !ptr.is_null() {
                std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
                let _ = GlobalUnlock(handle);
                let _ = SetClipboardData(
                    CF_UNICODETEXT,
                    windows::Win32::Foundation::HANDLE(handle.0),
                );
            }
        }
        let _ = CloseClipboard();
    }
}

fn read_clipboard(hwnd: HWND) -> Option<String> {
    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
            return None;
        }
        OpenClipboard(hwnd).ok()?;
        let result = (|| {
            let handle = GetClipboardData(CF_UNICODETEXT).ok()?;
            let global = windows::Win32::Foundation::HGLOBAL(handle.0);
            let ptr = GlobalLock(global) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let max = (GlobalSize(global) / 2) as usize;
            let mut len = 0;
            while len < max && *ptr.add(len) != 0 {
                len += 1;
            }
            let text = String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len));
            let _ = GlobalUnlock(global);
            Some(text)
        })();
        let _ = CloseClipboard();
        result
    }
}

fn ime_string(
    himc: windows::Win32::UI::Input::Ime::HIMC,
    kind: IME_COMPOSITION_STRING,
) -> Option<String> {
    unsafe {
        let bytes = ImmGetCompositionStringW(himc, kind, None, 0);
        if bytes <= 0 {
            return None;
        }
        let mut buf = vec![0u16; (bytes as usize / 2) + 1];
        let written = ImmGetCompositionStringW(
            himc,
            kind,
            Some(buf.as_mut_ptr() as *mut core::ffi::c_void),
            bytes as u32,
        );
        if written <= 0 {
            return None;
        }
        buf.truncate(written as usize / 2);
        Some(String::from_utf16_lossy(&buf))
    }
}

fn ime_composition(hwnd: HWND, lparam: LPARAM) {
    if !is_editing() {
        return;
    }
    unsafe {
        let himc = ImmGetContext(hwnd);
        if himc.is_invalid() {
            return;
        }
        let flags = lparam.0 as u32;
        if flags & GCS_RESULTSTR.0 != 0 {
            if let Some(text) = ime_string(himc, GCS_RESULTSTR) {
                SETTINGS.with(|cell| {
                    if let Some(s) = cell.borrow_mut().as_mut() {
                        if let Some(edit) = s.editing.as_mut() {
                            edit.text.commit_preedit(&text);
                        }
                    }
                });
            }
        }
        if flags & GCS_COMPSTR.0 != 0 {
            let text = ime_string(himc, GCS_COMPSTR).unwrap_or_default();
            let cursor = ImmGetCompositionStringW(himc, GCS_CURSORPOS, None, 0);
            let cursor = if cursor < 0 {
                text.chars().count()
            } else {
                cursor as usize
            };
            SETTINGS.with(|cell| {
                if let Some(s) = cell.borrow_mut().as_mut() {
                    if let Some(edit) = s.editing.as_mut() {
                        edit.text.set_preedit(&text, cursor);
                    }
                }
            });
        }
        let _ = ImmReleaseContext(hwnd, himc);
    }
    refresh_edit();
}

fn ime_place_candidate(hwnd: HWND) {
    // Put the IME candidate window under the field being edited.
    SETTINGS.with(|cell| {
        let slot = cell.borrow();
        let Some(s) = slot.as_ref() else { return };
        let Some(edit) = s.editing.as_ref() else { return };
        let (bx, by, _, _) = body_area();
        let x = ((MARGIN + bx + edit.x) * s.scale) as i32;
        let y = ((MARGIN + by + edit.y - s.scroll + edit.h) * s.scale) as i32;
        unsafe {
            let himc = ImmGetContext(hwnd);
            if !himc.is_invalid() {
                let form = COMPOSITIONFORM {
                    dwStyle: windows::Win32::UI::Input::Ime::CFS_POINT,
                    ptCurrentPos: POINT { x, y },
                    rcArea: Default::default(),
                };
                let _ = ImmSetCompositionWindow(himc, &form);
                let _ = ImmReleaseContext(hwnd, himc);
            }
        }
    });
}

fn apply(act: &Act, spot: Option<&Spot>, click_body_x: Option<f32>) {
    match act {
        Act::Page(page) => {
            commit_edit(false);
            let changed = SETTINGS.with(|cell| {
                let mut slot = cell.borrow_mut();
                match slot.as_mut() {
                    Some(s) if s.page != *page => {
                        s.page = *page;
                        s.scroll = 0.0;
                        s.hover = None;
                        let _ = s.scroller.SetOffset(Vector3 { X: 0.0, Y: 0.0, Z: 0.0 });
                        hide_frame(&s.hover_body.clone(), s.reduced_motion);
                        true
                    }
                    _ => false,
                }
            });
            if changed {
                paint_chrome();
                paint_body();
            }
        }
        Act::Close => {
            commit_edit(false);
            close_animated();
        }
        Act::Field(field) => {
            if let Some(spot) = spot {
                start_edit(*field, spot, click_body_x);
            }
        }
        Act::Toggle(toggle) => {
            SETTINGS.with(|cell| {
                let mut slot = cell.borrow_mut();
                let Some(s) = slot.as_mut() else { return };
                match toggle {
                    Toggle::AutoRun => s.config.auto_run ^= true,
                    Toggle::Overwrite => s.config.overwrite_clipboard ^= true,
                    Toggle::ModuleEnabled(id) => {
                        if let Some(m) = s.config.modules.iter_mut().find(|m| m.id == *id) {
                            m.enabled ^= true;
                        }
                    }
                    Toggle::ParamBool(module, key, default) => {
                        let now = param_bool(&s.config, module, key, *default);
                        set_param(&mut s.config, module, key, serde_json::json!(!now));
                    }
                    Toggle::TranslatorEnabled => s.config.translator.enabled ^= true,
                    Toggle::QrEnabled => s.config.qr_scanner.enabled ^= true,
                    Toggle::QrCopy => s.config.qr_scanner.copy_on_click ^= true,
                }
            });
            save_and_reload();
            paint_body();
        }
        Act::Scheme(scheme) => {
            SETTINGS.with(|cell| {
                if let Some(s) = cell.borrow_mut().as_mut() {
                    set_param(
                        &mut s.config,
                        "link_detector",
                        "default_scheme",
                        serde_json::Value::String(scheme.to_string()),
                    );
                }
            });
            save_and_reload();
            paint_body();
        }
        Act::MoveModule(id, delta) => {
            SETTINGS.with(|cell| {
                let mut slot = cell.borrow_mut();
                let Some(s) = slot.as_mut() else { return };
                let mut order: Vec<String> = {
                    let mut modules: Vec<&crate::config::ModuleConfig> =
                        s.config.modules.iter().collect();
                    modules.sort_by_key(|m| m.order);
                    modules.iter().map(|m| m.id.clone()).collect()
                };
                if let Some(pos) = order.iter().position(|m| m == id) {
                    let target = pos as i32 + delta;
                    if target >= 0 && (target as usize) < order.len() {
                        order.swap(pos, target as usize);
                        for (i, module_id) in order.iter().enumerate() {
                            if let Some(m) =
                                s.config.modules.iter_mut().find(|m| &m.id == module_id)
                            {
                                m.order = (i + 1) as u32;
                            }
                        }
                    }
                }
            });
            save_and_reload();
            paint_body();
        }
    }
}

fn spot_at(x_dip: f32, y_dip: f32) -> Option<usize> {
    SETTINGS.with(|cell| {
        let slot = cell.borrow();
        let s = slot.as_ref()?;
        let (bx, by, bw, bh) = body_area();
        // Body spots first (they sit above chrome).
        if x_dip >= bx && x_dip < bx + bw && y_dip >= by && y_dip < by + bh {
            let lx = x_dip - bx;
            let ly = y_dip - by + s.scroll;
            for (i, spot) in s.spots.iter().enumerate() {
                if spot.body && spot.contains(lx, ly) {
                    return Some(i);
                }
            }
            return None;
        }
        for (i, spot) in s.spots.iter().enumerate() {
            if !spot.body && spot.contains(x_dip, y_dip) {
                return Some(i);
            }
        }
        None
    })
}

fn set_hover(index: Option<usize>) {
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        if s.hover == index || s.closing {
            return;
        }
        let prev = s.hover;
        s.hover = index;
        let scale = s.scale;
        let reduced = s.reduced_motion;
        let _ = prev;
        let prev_pos = s.hover_pos;
        match index.and_then(|i| s.spots.get(i).cloned()) {
            Some(spot) if spot.body => {
                hide_frame(&s.hover_chrome.clone(), reduced);
                let glide = prev_pos
                    .filter(|(body, _, _)| *body)
                    .map(|(_, x, y)| (x, y));
                place_frame(&s.hover_body.clone(), &spot, scale, glide, reduced, s.pal.accent);
                s.hover_pos = Some((true, spot.x * scale, spot.y * scale));
            }
            Some(spot) => {
                hide_frame(&s.hover_body.clone(), reduced);
                let glide = prev_pos
                    .filter(|(body, _, _)| !*body)
                    .map(|(_, x, y)| (x, y));
                place_frame(&s.hover_chrome.clone(), &spot, scale, glide, reduced, s.pal.accent);
                s.hover_pos = Some((false, spot.x * scale, spot.y * scale));
            }
            None => {
                hide_frame(&s.hover_body.clone(), reduced);
                hide_frame(&s.hover_chrome.clone(), reduced);
                s.hover_pos = None;
            }
        }
    });
}

fn set_focus(index: Option<usize>) {
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(s) = slot.as_mut() else { return };
        s.focus = index;
        let scale = s.scale;
        let reduced = s.reduced_motion;
        match index.and_then(|i| s.spots.get(i).cloned()) {
            Some(spot) if spot.body => {
                hide_frame(&s.ring_chrome.clone(), reduced);
                let glide = s.ring_pos.filter(|(body, _, _)| *body).map(|(_, x, y)| (x, y));
                place_frame(&s.ring_body.clone(), &spot, scale, glide, reduced, s.pal.accent);
                s.ring_pos = Some((true, spot.x * scale, spot.y * scale));
                // Keep the focused row in view.
                let (_, _, _, bh) = body_area();
                if spot.y < s.scroll {
                    drop(slot);
                    scroll_to(spot.y - 8.0);
                    return;
                }
                if spot.y + spot.h > s.scroll + bh {
                    let target = spot.y + spot.h - bh + 8.0;
                    drop(slot);
                    scroll_to(target);
                    return;
                }
            }
            Some(spot) => {
                hide_frame(&s.ring_body.clone(), reduced);
                let glide = s.ring_pos.filter(|(body, _, _)| !*body).map(|(_, x, y)| (x, y));
                place_frame(&s.ring_chrome.clone(), &spot, scale, glide, reduced, s.pal.accent);
                s.ring_pos = Some((false, spot.x * scale, spot.y * scale));
            }
            None => {
                hide_frame(&s.ring_body.clone(), reduced);
                hide_frame(&s.ring_chrome.clone(), reduced);
                s.ring_pos = None;
            }
        }
    });
}

fn close_animated() {
    commit_edit(false);
    let Some(compositor) = compositor() else {
        close_now();
        return;
    };
    let mut destroy: Option<HWND> = None;
    SETTINGS.with(|cell| {
        let mut slot = cell.borrow_mut();
        if let Some(s) = slot.as_mut() {
            if s.closing {
                return;
            }
            s.closing = true;
            if s.reduced_motion {
                destroy = Some(s.hwnd);
            } else {
                fade(&compositor, &s.root, 1.0, 0.0, 120);
                spring_scale(&compositor, &s.root, SPRING_CLOSE, 1.0, 0.98);
                unsafe {
                    let _ = SetTimer(s.hwnd, TIMER_CLOSE, 150, None);
                }
            }
        }
    });
    if let Some(hwnd) = destroy {
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
    }
}

fn close_now() {
    let hwnd = SETTINGS.with(|cell| cell.borrow().as_ref().map(|s| s.hwnd));
    if let Some(hwnd) = hwnd {
        unsafe {
            let _ = KillTimer(hwnd, TIMER_CLOSE);
            let _ = DestroyWindow(hwnd);
        }
    }
}

fn local_dip(lparam: LPARAM) -> (f32, f32) {
    let x = (lparam.0 & 0xffff) as i16 as f32;
    let y = ((lparam.0 >> 16) & 0xffff) as i16 as f32;
    SETTINGS.with(|cell| {
        let slot = cell.borrow();
        match slot.as_ref() {
            Some(s) => (x / s.scale - MARGIN, y / s.scale - MARGIN),
            None => (x, y),
        }
    })
}

unsafe extern "system" fn settings_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_MOUSEMOVE => {
            let (x, y) = local_dip(lparam);
            set_hover(spot_at(x, y));
            unsafe {
                let mut tme = TRACKMOUSEEVENT {
                    cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                let _ = TrackMouseEvent(&mut tme);
            }
            LRESULT(0)
        }
        WM_MOUSELEAVE => {
            set_hover(None);
            LRESULT(0)
        }
        WM_LBUTTONDOWN => {
            let (x, y) = local_dip(lparam);
            if spot_at(x, y).is_none() && (y < HEADER_H || x < NAV_W) {
                // Drag the panel by its header / nav background.
                unsafe {
                    let _ = ReleaseCapture();
                    let _ = SendMessageW(hwnd, WM_NCLBUTTONDOWN, WPARAM(HTCAPTION), lparam);
                }
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let (x, y) = local_dip(lparam);
            let index = spot_at(x, y);
            let spot = index.and_then(|i| {
                SETTINGS.with(|cell| {
                    cell.borrow()
                        .as_ref()
                        .and_then(|s| s.spots.get(i).cloned())
                })
            });
            let (bx, _, _, _) = body_area();
            let click_body_x = spot.as_ref().filter(|sp| sp.body).map(|_| x - bx);
            match spot {
                Some(spot) => {
                    // Clicking elsewhere commits the current edit;
                    // clicking the same field just moves the caret.
                    let same_field = SETTINGS.with(|cell| {
                        let slot = cell.borrow();
                        match (slot.as_ref().and_then(|s| s.editing.as_ref()), &spot.act) {
                            (Some(edit), Act::Field(f)) => edit.field == *f,
                            _ => false,
                        }
                    });
                    if is_editing() && !same_field {
                        commit_edit(false);
                    }
                    set_focus(None);
                    apply(&spot.act.clone(), Some(&spot), click_body_x);
                }
                None => {
                    if is_editing() {
                        commit_edit(false);
                    }
                }
            }
            LRESULT(0)
        }
        WM_MOUSEWHEEL => {
            let delta = ((wparam.0 >> 16) & 0xffff) as i16 as f32;
            let current = SETTINGS.with(|cell| {
                cell.borrow().as_ref().map(|s| s.scroll).unwrap_or(0.0)
            });
            scroll_to(current - delta / 120.0 * 96.0);
            LRESULT(0)
        }
        WM_KEYDOWN => {
            let key = wparam.0;
            if is_editing() {
                let ctrl = unsafe { GetKeyState(VK_CONTROL.0 as i32) } < 0;
                let shift = unsafe { GetKeyState(VK_SHIFT.0 as i32) } < 0;
                match key {
                    VK_RETURN => {
                        commit_edit(true);
                        return LRESULT(0);
                    }
                    VK_ESCAPE => {
                        cancel_edit();
                        return LRESULT(0);
                    }
                    VK_TAB => {
                        commit_edit(false);
                        // Fall through to focus movement below.
                    }
                    _ => {
                        if edit_key(key, ctrl, shift) {
                            return LRESULT(0);
                        }
                    }
                }
            }
            match key {
                VK_ESCAPE => close_animated(),
                VK_DOWN | VK_UP | VK_TAB => {
                    let (focus, count) = SETTINGS.with(|cell| {
                        cell.borrow()
                            .as_ref()
                            .map(|s| (s.focus, s.spots.len()))
                            .unwrap_or((None, 0))
                    });
                    if count > 0 {
                        let next = match (focus, key) {
                            (Some(f), VK_UP) => (f + count - 1) % count,
                            (Some(f), _) => (f + 1) % count,
                            (None, VK_UP) => count - 1,
                            (None, _) => 0,
                        };
                        set_focus(Some(next));
                    }
                }
                VK_RETURN | VK_SPACE => {
                    let act = SETTINGS.with(|cell| {
                        let slot = cell.borrow();
                        let s = slot.as_ref()?;
                        let index = s.focus?;
                        s.spots.get(index).map(|spot| spot.act.clone())
                    });
                    if let Some(act) = act {
                        let spot = SETTINGS.with(|cell| {
                            let slot = cell.borrow();
                            let s = slot.as_ref()?;
                            let index = s.focus?;
                            s.spots.get(index).cloned()
                        });
                        apply(&act, spot.as_ref(), None);
                    }
                }
                VK_PRIOR | VK_NEXT => {
                    let (_, _, _, bh) = body_area();
                    let current = SETTINGS.with(|cell| {
                        cell.borrow().as_ref().map(|s| s.scroll).unwrap_or(0.0)
                    });
                    let step = if key == VK_NEXT { bh * 0.8 } else { -bh * 0.8 };
                    scroll_to(current + step);
                }
                _ => {}
            }
            LRESULT(0)
        }
        WM_CHAR => {
            if is_editing() {
                let unit = wparam.0 as u32;
                if unit >= 0x20 && unit != 0x7f {
                    if let Some(c) = char::from_u32(unit) {
                        SETTINGS.with(|cell| {
                            if let Some(s) = cell.borrow_mut().as_mut() {
                                if let Some(edit) = s.editing.as_mut() {
                                    if !edit.text.composing() {
                                        edit.text.insert(&c.to_string());
                                    }
                                }
                            }
                        });
                        refresh_edit();
                    }
                }
            }
            LRESULT(0)
        }
        WM_IME_STARTCOMPOSITION => {
            ime_place_candidate(hwnd);
            LRESULT(0)
        }
        WM_IME_COMPOSITION => {
            ime_composition(hwnd, lparam);
            LRESULT(0)
        }
        WM_IME_ENDCOMPOSITION => {
            SETTINGS.with(|cell| {
                if let Some(s) = cell.borrow_mut().as_mut() {
                    if let Some(edit) = s.editing.as_mut() {
                        edit.text.preedit = None;
                    }
                }
            });
            if is_editing() {
                refresh_edit();
            }
            LRESULT(0)
        }
        WM_IME_SETCONTEXT => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        WM_TIMER => {
            match wparam.0 {
                TIMER_CLOSE => close_now(),
                TIMER_CARET => {
                    SETTINGS.with(|cell| {
                        if let Some(s) = cell.borrow_mut().as_mut() {
                            if s.editing.is_some() {
                                s.caret_on = !s.caret_on;
                                let _ = s.caret.SetOpacity(if s.caret_on { 1.0 } else { 0.0 });
                            }
                        }
                    });
                }
                TIMER_THUMB => {
                    SETTINGS.with(|cell| {
                        if let Some(s) = cell.borrow().as_ref() {
                            if let Some(compositor) = compositor() {
                                // Fade the thumb out via a scalar animation
                                // on the sprite visual.
                                if let Ok(anim) = compositor.CreateScalarKeyFrameAnimation() {
                                    let _ = anim.InsertKeyFrame(0.0, 1.0);
                                    let _ = anim.InsertKeyFrame(1.0, 0.0);
                                    let _ = anim.SetDuration(windows::Foundation::TimeSpan {
                                        Duration: 300 * 10_000,
                                    });
                                    let _ = s
                                        .thumb
                                        .StartAnimation(&HSTRING::from("Opacity"), &anim);
                                }
                            }
                        }
                    });
                }
                _ => {}
            }
            LRESULT(0)
        }
        WM_SETCURSOR => unsafe {
            let hovering = SETTINGS.with(|cell| {
                cell.borrow().as_ref().map(|s| s.hover.is_some()).unwrap_or(false)
            });
            let cursor_id = if hovering { IDC_HAND } else { IDC_ARROW };
            if let Ok(cursor) = LoadCursorW(None, cursor_id) {
                let _ = SetCursor(cursor);
            }
            LRESULT(1)
        },
        WM_ACTIVATE => LRESULT(0),
        WM_DESTROY => {
            SETTINGS.with(|cell| {
                let mut slot = cell.borrow_mut();
                if slot.as_ref().map(|s| s.hwnd) == Some(hwnd) {
                    *slot = None;
                }
            });
            LRESULT(0)
        }
        _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    }
}
