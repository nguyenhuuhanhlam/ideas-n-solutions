//! Notification pill: the glass island that replaces tray balloons
//! for the translator and the QR scanner, in the style of
//! fursonek/smooth's pill (learned, not copied; square corners per
//! the user's preference).
//!
//! It floats at the bottom centre of the work area, never takes
//! focus, springs in from below, and dismisses itself after a few
//! seconds. Hovering pauses the dismissal so a long link can be
//! read; clicking an actionable pill (a QR suggestion) posts
//! `WM_PILL_CLICKED` to the tray window, which copies the suggested
//! text exactly as a balloon click did. A translator pill has no
//! action: clicking it just dismisses it. If the glass stack is
//! unavailable, `show` returns false and the caller falls back to
//! the classic tray balloon.

use crate::glass::{
    attach, compositor, create_glass_window, debug_log, dwrite, fade, glass_island, monitor_at,
    palette, reduced_motion, spring_scale, surface_sprite, SPRING_CLOSE, SPRING_OPEN,
    SPRING_PRESS,
};
use std::cell::RefCell;
use windows::core::w;
use windows::Foundation::Numerics::{Vector2, Vector3};
use windows::UI::Composition::Desktop::DesktopWindowTarget;
use windows::UI::Composition::ContainerVisual;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_COLOR_F, D2D_POINT_2F, D2D_RECT_F};
use windows::Win32::Graphics::Direct2D::D2D1_DRAW_TEXT_OPTIONS_NONE;
use windows::Win32::Graphics::DirectWrite::{
    IDWriteTextFormat, IDWriteTextLayout, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL,
    DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_WEIGHT_SEMI_BOLD, DWRITE_TEXT_METRICS,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows::Win32::UI::WindowsAndMessaging::{
    DefWindowProcW, DestroyWindow, GetCursorPos, KillTimer, LoadCursorW, PostMessageW, SetCursor,
    SetTimer, ShowWindow, IDC_ARROW, IDC_HAND, SW_SHOWNA, WM_DESTROY, WM_LBUTTONUP, WM_MOUSEMOVE,
    WM_RBUTTONUP, WM_SETCURSOR, WM_TIMER, WM_USER,
};

/// Posted to the tray window when an actionable pill is clicked.
pub const WM_PILL_CLICKED: u32 = WM_USER + 5;

// Geometry, in device-independent pixels (scaled by the monitor DPI).
const MAX_W: f32 = 440.0;
const MIN_W: f32 = 264.0;
const PAD_X: f32 = 16.0;
const PAD_Y: f32 = 12.0;
const ICON_W: f32 = 34.0;
const MARGIN: f32 = 44.0; // transparent room around the glass for its shadow
const BOTTOM_GAP: f32 = 16.0;

const TIMER_DISMISS: usize = 1;
const TIMER_CLOSE: usize = 2;
const WM_MOUSELEAVE: u32 = 0x02A3;

pub enum PillKind {
    Translator,
    Qr,
}

impl PillKind {
    fn glyph(&self) -> char {
        match self {
            // Segoe Fluent Icons: LocaleLanguage / Camera.
            PillKind::Translator => '\u{e774}',
            PillKind::Qr => '\u{ed14}',
        }
    }
    fn dismiss_ms(&self) -> u32 {
        match self {
            PillKind::Translator => 4000,
            // Actionable: give the user time to decide to click.
            PillKind::Qr => 7000,
        }
    }
}

struct Pill {
    hwnd: HWND,
    main: HWND,
    actionable: bool,
    root: ContainerVisual,
    closing: bool,
    reduced_motion: bool,
    _target: DesktopWindowTarget,
}

thread_local! {
    static PILL: RefCell<Option<Pill>> = const { RefCell::new(None) };
}

fn text_format(
    dwrite: &windows::Win32::Graphics::DirectWrite::IDWriteFactory,
    size: f32,
    weight: windows::Win32::Graphics::DirectWrite::DWRITE_FONT_WEIGHT,
) -> Option<IDWriteTextFormat> {
    unsafe {
        dwrite
            .CreateTextFormat(
                w!("Segoe UI Variable Text"),
                None,
                weight,
                DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                size,
                w!("en-us"),
            )
            .or_else(|_| {
                dwrite.CreateTextFormat(
                    w!("Segoe UI"),
                    None,
                    weight,
                    DWRITE_FONT_STYLE_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    size,
                    w!("en-us"),
                )
            })
            .ok()
    }
}

fn layout(
    dwrite: &windows::Win32::Graphics::DirectWrite::IDWriteFactory,
    text: &str,
    format: &IDWriteTextFormat,
    max_w: f32,
) -> Option<(IDWriteTextLayout, f32, f32)> {
    let wide: Vec<u16> = text.encode_utf16().collect();
    let layout = unsafe { dwrite.CreateTextLayout(&wide, format, max_w, 1000.0).ok()? };
    let mut metrics = DWRITE_TEXT_METRICS::default();
    unsafe {
        let _ = layout.GetMetrics(&mut metrics);
    }
    Some((layout, metrics.width.ceil(), metrics.height.ceil()))
}

/// Show the pill at the bottom centre of the work area of the monitor
/// under the cursor. Returns false if the glass stack is unavailable,
/// so the caller can fall back to the tray balloon.
pub fn show(main: HWND, kind: PillKind, title: &str, body: &str, actionable: bool) -> bool {
    close_now();
    debug_log(&format!("pill show title={} actionable={}", title, actionable));
    let Some(compositor) = compositor() else {
        debug_log("host failed");
        return false;
    };
    let Some(dwrite) = dwrite() else {
        return false;
    };
    let pal = palette();
    let reduced = reduced_motion();
    let mut cursor = POINT { x: 0, y: 0 };
    unsafe {
        let _ = GetCursorPos(&mut cursor);
    }
    let (work, scale) = monitor_at(cursor);

    // Measure title and body to size the island to its content.
    let text_max_w = (MAX_W - PAD_X * 2.0 - ICON_W) * scale;
    let Some(title_format) = text_format(&dwrite, 13.0 * scale, DWRITE_FONT_WEIGHT_SEMI_BOLD)
    else {
        return false;
    };
    let Some(body_format) = text_format(&dwrite, 12.5 * scale, DWRITE_FONT_WEIGHT_NORMAL)
    else {
        return false;
    };
    let Some((title_layout, title_w, title_h)) = layout(&dwrite, title, &title_format, text_max_w)
    else {
        return false;
    };
    let Some((body_layout, body_w, body_h)) = layout(&dwrite, body, &body_format, text_max_w)
    else {
        return false;
    };
    let hint = if actionable {
        Some("Click to copy the link")
    } else {
        None
    };
    let hint_layout = match hint {
        Some(h) => layout(&dwrite, h, &body_format, text_max_w),
        None => None,
    };
    let (hint_w, hint_h) = hint_layout
        .as_ref()
        .map(|(_, w, h)| (*w, *h))
        .unwrap_or((0.0, 0.0));

    let content_w = title_w.max(body_w).max(hint_w);
    let pill_w = (content_w + (PAD_X * 2.0 + ICON_W) * scale)
        .clamp(MIN_W * scale, MAX_W * scale)
        .ceil();
    let pill_h = (PAD_Y * 2.0 * scale + title_h + 2.0 * scale + body_h
        + if hint.is_some() { 2.0 * scale + hint_h } else { 0.0 })
    .ceil();
    let margin = MARGIN * scale;

    let pill_x = ((work.left + work.right) as f32 / 2.0 - pill_w / 2.0).round();
    let pill_y = (work.bottom as f32 - BOTTOM_GAP * scale - pill_h).round();

    let Some(hwnd) = create_glass_window(
        w!("ClipToolPill"),
        pill_wnd_proc,
        (pill_x - margin) as i32,
        (pill_y - margin) as i32,
        (pill_w + margin * 2.0) as i32,
        (pill_h + margin * 2.0) as i32,
        false, // never take focus from what the user is doing
    ) else {
        debug_log("window create failed");
        return false;
    };

    let Some((root, body_visual)) = glass_island(&compositor, &pal, pill_w, pill_h, scale) else {
        debug_log("build failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };
    // Grow from the bottom-centre edge, like Smooth's pill.
    let _ = root.SetAnchorPoint(Vector2 { X: 0.5, Y: 1.0 });
    let _ = root.SetCenterPoint(Vector3 {
        X: pill_w / 2.0,
        Y: pill_h,
        Z: 0.0,
    });
    let _ = root.SetOffset(Vector3 {
        X: margin + pill_w / 2.0,
        Y: margin + pill_h,
        Z: 0.0,
    });

    // Accent bar on the left edge.
    if let Ok(bar) = compositor.CreateSpriteVisual() {
        let _ = bar.SetSize(Vector2 { X: 3.0 * scale, Y: pill_h });
        if let Ok(brush) = compositor.CreateColorBrushWithColor(pal.accent) {
            let _ = bar.SetBrush(&brush);
        }
        if let Ok(children) = body_visual.Children() {
            let _ = children.InsertAtTop(&bar);
        }
    }

    // Text + glyph, drawn once.
    let glyph = kind.glyph();
    let (text_color, dim_color) = (pal.text, pal.dim);
    let accent = pal.accent;
    let text = surface_sprite(pill_w, pill_h, move |ctx| unsafe {
        let glyph_format = dwrite
            .CreateTextFormat(
                w!("Segoe Fluent Icons"),
                None,
                DWRITE_FONT_WEIGHT_NORMAL,
                DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                17.0 * scale,
                w!("en-us"),
            )
            .or_else(|_| {
                dwrite.CreateTextFormat(
                    w!("Segoe MDL2 Assets"),
                    None,
                    DWRITE_FONT_WEIGHT_NORMAL,
                    DWRITE_FONT_STYLE_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    17.0 * scale,
                    w!("en-us"),
                )
            })
            .ok()?;
        let accent_color = D2D1_COLOR_F {
            r: accent.R as f32 / 255.0,
            g: accent.G as f32 / 255.0,
            b: accent.B as f32 / 255.0,
            a: 1.0,
        };
        let glyph_brush = ctx.CreateSolidColorBrush(&accent_color, None).ok()?;
        let text_brush = ctx.CreateSolidColorBrush(&text_color, None).ok()?;
        let dim_brush = ctx.CreateSolidColorBrush(&dim_color, None).ok()?;
        let glyph_text: Vec<u16> = glyph.encode_utf16(&mut [0u16; 2]).to_vec();
        ctx.DrawText(
            &glyph_text,
            &glyph_format,
            &D2D_RECT_F {
                left: PAD_X * scale,
                top: PAD_Y * scale,
                right: (PAD_X + ICON_W) * scale,
                bottom: PAD_Y * scale + title_h + 6.0 * scale,
            },
            &glyph_brush,
            D2D1_DRAW_TEXT_OPTIONS_NONE,
            windows::Win32::Graphics::DirectWrite::DWRITE_MEASURING_MODE_NATURAL,
        );
        let text_x = (PAD_X + ICON_W) * scale;
        let mut y = PAD_Y * scale;
        ctx.DrawTextLayout(
            D2D_POINT_2F { x: text_x, y },
            &title_layout,
            &text_brush,
            D2D1_DRAW_TEXT_OPTIONS_NONE,
        );
        y += title_h + 2.0 * scale;
        ctx.DrawTextLayout(
            D2D_POINT_2F { x: text_x, y },
            &body_layout,
            &dim_brush,
            D2D1_DRAW_TEXT_OPTIONS_NONE,
        );
        if let Some((hint_layout, _, _)) = &hint_layout {
            y += body_h + 2.0 * scale;
            ctx.DrawTextLayout(
                D2D_POINT_2F { x: text_x, y },
                hint_layout,
                &glyph_brush,
                D2D1_DRAW_TEXT_OPTIONS_NONE,
            );
        }
        Some(())
    });
    let Some(text) = text else {
        debug_log("text surface failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };
    if let Ok(children) = body_visual.Children() {
        let _ = children.InsertAtTop(&text);
    }

    let Some(target) = attach(hwnd, &compositor, &root) else {
        debug_log("attach failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };

    PILL.with(|cell| {
        *cell.borrow_mut() = Some(Pill {
            hwnd,
            main,
            actionable,
            root: root.clone(),
            closing: false,
            reduced_motion: reduced,
            _target: target,
        });
    });

    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOWNA);
        let _ = SetTimer(hwnd, TIMER_DISMISS, kind.dismiss_ms(), None);
    }
    if !reduced {
        let _ = root.SetOpacity(0.0);
        fade(&compositor, &root, 0.0, 1.0, 140);
        spring_scale(&compositor, &root, SPRING_OPEN, 0.93, 1.0);
    }
    true
}

fn close_animated() {
    let Some(compositor) = compositor() else {
        close_now();
        return;
    };
    let mut destroy: Option<HWND> = None;
    PILL.with(|cell| {
        let mut slot = cell.borrow_mut();
        if let Some(pill) = slot.as_mut() {
            if pill.closing {
                return;
            }
            pill.closing = true;
            unsafe {
                let _ = KillTimer(pill.hwnd, TIMER_DISMISS);
            }
            if pill.reduced_motion {
                destroy = Some(pill.hwnd);
            } else {
                fade(&compositor, &pill.root, 1.0, 0.0, 120);
                spring_scale(&compositor, &pill.root, SPRING_CLOSE, 1.0, 0.96);
                unsafe {
                    let _ = SetTimer(pill.hwnd, TIMER_CLOSE, 150, None);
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
    let hwnd = PILL.with(|cell| cell.borrow().as_ref().map(|p| p.hwnd));
    if let Some(hwnd) = hwnd {
        unsafe {
            let _ = KillTimer(hwnd, TIMER_DISMISS);
            let _ = KillTimer(hwnd, TIMER_CLOSE);
            let _ = DestroyWindow(hwnd);
        }
    }
}

unsafe extern "system" fn pill_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_MOUSEMOVE => {
            // Hovering pauses dismissal so the text can be read.
            unsafe {
                let _ = KillTimer(hwnd, TIMER_DISMISS);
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
            let closing = PILL.with(|cell| {
                cell.borrow().as_ref().map(|p| p.closing).unwrap_or(true)
            });
            if !closing {
                unsafe {
                    let _ = SetTimer(hwnd, TIMER_DISMISS, 2000, None);
                }
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let found = PILL.with(|cell| {
                cell.borrow()
                    .as_ref()
                    .filter(|p| !p.closing)
                    .map(|p| (p.main, p.actionable, p.reduced_motion, p.root.clone()))
            });
            if let Some((main, actionable, reduced, root)) = found {
                if !reduced {
                    if let Some(compositor) = compositor() {
                        spring_scale(&compositor, &root, SPRING_PRESS, 1.0, 0.985);
                    }
                }
                if actionable {
                    unsafe {
                        let _ = PostMessageW(main, WM_PILL_CLICKED, WPARAM(0), LPARAM(0));
                    }
                }
                close_animated();
            }
            LRESULT(0)
        }
        WM_RBUTTONUP => {
            close_animated();
            LRESULT(0)
        }
        WM_TIMER => {
            match wparam.0 {
                TIMER_DISMISS => close_animated(),
                TIMER_CLOSE => close_now(),
                _ => {}
            }
            LRESULT(0)
        }
        WM_SETCURSOR => unsafe {
            let actionable = PILL.with(|cell| {
                cell.borrow().as_ref().map(|p| p.actionable).unwrap_or(false)
            });
            let cursor_id = if actionable { IDC_HAND } else { IDC_ARROW };
            if let Ok(cursor) = LoadCursorW(None, cursor_id) {
                let _ = SetCursor(cursor);
            }
            LRESULT(1)
        },
        WM_DESTROY => {
            PILL.with(|cell| {
                let mut slot = cell.borrow_mut();
                if slot.as_ref().map(|p| p.hwnd) == Some(hwnd) {
                    *slot = None;
                }
            });
            LRESULT(0)
        }
        _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    }
}
