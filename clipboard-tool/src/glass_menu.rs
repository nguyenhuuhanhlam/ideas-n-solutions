//! Glass tray menu: a floating island of glass instead of the classic
//! popup menu. The shared stack (backdrop, tint, rim, shadow, springs)
//! lives in `glass`; this module is the menu's own layout and input.
//!
//! Clicking an item posts WM_COMMAND with the item id to the tray
//! window, exactly as the classic menu did, so the tray logic does not
//! know which menu was shown. If the glass stack is unavailable,
//! `show` returns false and the caller uses the classic menu.

use crate::glass::{
    attach, compositor, create_glass_window, debug_log, dwrite, fade, glass_island, monitor_at,
    palette, rect_geometry, reduced_motion, shape_visual, spring_scalar, spring_scale,
    surface_sprite, Palette, SPRING_CLOSE, SPRING_FOLLOW, SPRING_OPEN, SPRING_PRESS,
};
use std::cell::RefCell;
use windows::core::{w, HSTRING};
use windows::Foundation::Numerics::{Vector2, Vector3};
use windows::UI::Composition::Desktop::DesktopWindowTarget;
use windows::UI::Composition::ContainerVisual;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Direct2D::Common::D2D_RECT_F;
use windows::Win32::Graphics::Direct2D::D2D1_DRAW_TEXT_OPTIONS_NONE;
use windows::Win32::Graphics::DirectWrite::{
    DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_WEIGHT_NORMAL,
    DWRITE_MEASURING_MODE_NATURAL, DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows::Win32::UI::WindowsAndMessaging::{
    DefWindowProcW, DestroyWindow, KillTimer, LoadCursorW, PostMessageW, SetCursor,
    SetForegroundWindow, SetTimer, ShowWindow, IDC_ARROW, SW_SHOW, WM_ACTIVATE, WM_COMMAND,
    WM_DESTROY, WM_KEYDOWN, WM_LBUTTONUP, WM_MOUSEMOVE, WM_RBUTTONUP, WM_SETCURSOR, WM_TIMER,
};

// Geometry, in device-independent pixels (scaled by the monitor DPI).
const MENU_W: f32 = 232.0;
const PAD: f32 = 6.0;
const ROW_H: f32 = 36.0;
const MARGIN: f32 = 44.0; // transparent room around the glass for its shadow
const GLYPH_X: f32 = 16.0;
const LABEL_X: f32 = 44.0;

const TIMER_CLOSE: usize = 1;
const WM_MOUSELEAVE: u32 = 0x02A3;
const VK_ESCAPE: usize = 0x1B;
const VK_RETURN: usize = 0x0D;
const VK_UP: usize = 0x26;
const VK_DOWN: usize = 0x28;

pub struct MenuItem {
    pub id: usize,
    pub label: String,
    /// A Segoe Fluent Icons glyph (falls back to Segoe MDL2 Assets).
    pub glyph: char,
}

struct Menu {
    hwnd: HWND,
    main: HWND,
    items: Vec<MenuItem>,
    hover: Option<usize>,
    scale: f32,
    menu_w: f32, // physical px
    margin: f32,
    root: ContainerVisual,
    selection: ContainerVisual,
    sel_y: f32, // current selection offset target, physical px
    closing: bool,
    was_active: bool,
    reduced_motion: bool,
    _target: DesktopWindowTarget,
}

thread_local! {
    static MENU: RefCell<Option<Menu>> = const { RefCell::new(None) };
}

/// Show the glass menu with its glass near `at` (screen coordinates,
/// usually the cursor). Returns false if the composition stack is
/// unavailable, so the caller can fall back to the classic menu.
pub fn show(main: HWND, at: POINT, items: Vec<MenuItem>) -> bool {
    close_now();
    debug_log(&format!("menu show at {},{} items {}", at.x, at.y, items.len()));
    let Some(compositor) = compositor() else {
        debug_log("host failed");
        return false;
    };
    let pal = palette();
    let reduced = reduced_motion();
    let (work, scale) = monitor_at(at);

    let menu_w = MENU_W * scale;
    let menu_h = (PAD * 2.0 + ROW_H * items.len() as f32) * scale;
    let margin = MARGIN * scale;

    // Place the glass up-left of the cursor (tray menus grow upward),
    // flipping below the cursor when there is no room above.
    let menu_x = (at.x as f32 - menu_w + 24.0 * scale)
        .clamp(work.left as f32 + 8.0, work.right as f32 - menu_w - 8.0)
        .round();
    let mut menu_y = at.y as f32 - menu_h - 12.0 * scale;
    let mut anchor_y = 1.0f32;
    if menu_y < work.top as f32 + 8.0 {
        menu_y = at.y as f32 + 12.0 * scale;
        anchor_y = 0.0;
    }
    let menu_y = menu_y.round();
    let anchor_x = ((at.x as f32 - menu_x) / menu_w).clamp(0.0, 1.0);

    let Some(hwnd) = create_glass_window(
        w!("ClipToolGlassMenu"),
        menu_wnd_proc,
        (menu_x - margin) as i32,
        (menu_y - margin) as i32,
        (menu_w + margin * 2.0) as i32,
        (menu_h + margin * 2.0) as i32,
        true,
    ) else {
        debug_log("window create failed");
        return false;
    };

    let built = build(&compositor, &pal, &items, scale, menu_w, menu_h);
    let Some((root, selection)) = built else {
        debug_log("build failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };
    // Grow from the corner nearest the cursor.
    let _ = root.SetAnchorPoint(Vector2 { X: anchor_x, Y: anchor_y });
    let _ = root.SetCenterPoint(Vector3 {
        X: anchor_x * menu_w,
        Y: anchor_y * menu_h,
        Z: 0.0,
    });
    let _ = root.SetOffset(Vector3 {
        X: margin + anchor_x * menu_w,
        Y: margin + anchor_y * menu_h,
        Z: 0.0,
    });
    let Some(target) = attach(hwnd, &compositor, &root) else {
        debug_log("attach failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };

    MENU.with(|cell| {
        *cell.borrow_mut() = Some(Menu {
            hwnd,
            main,
            items,
            hover: None,
            scale,
            menu_w,
            margin,
            root: root.clone(),
            selection,
            sel_y: PAD * scale,
            closing: false,
            was_active: false,
            reduced_motion: reduced,
            _target: target,
        });
    });

    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = SetForegroundWindow(hwnd);
    }
    if !reduced {
        let _ = root.SetOpacity(0.0);
        fade(&compositor, &root, 0.0, 1.0, 140);
        spring_scale(&compositor, &root, SPRING_OPEN, 0.93, 1.0);
    }
    true
}

fn build(
    compositor: &windows::UI::Composition::Compositor,
    pal: &Palette,
    items: &[MenuItem],
    scale: f32,
    menu_w: f32,
    menu_h: f32,
) -> Option<(ContainerVisual, ContainerVisual)> {
    let (root, body) = glass_island(compositor, pal, menu_w, menu_h, scale)?;
    let body_children = body.Children().ok()?;

    // Selection: glow fill + accent ring, springs between rows.
    let sel_w = menu_w - PAD * 2.0 * scale;
    let sel_h = ROW_H * scale;
    let selection = compositor.CreateContainerVisual().ok()?;
    selection.SetSize(Vector2 { X: sel_w, Y: sel_h }).ok()?;
    selection
        .SetOffset(Vector3 { X: PAD * scale, Y: PAD * scale, Z: 0.0 })
        .ok()?;
    selection.SetOpacity(0.0).ok()?;
    let sel_children = selection.Children().ok()?;
    let glow = compositor.CreateSpriteVisual().ok()?;
    glow.SetSize(Vector2 { X: sel_w, Y: sel_h }).ok()?;
    glow.SetBrush(&compositor.CreateColorBrushWithColor(pal.glow).ok()?).ok()?;
    let glow_geo = rect_geometry(compositor, sel_w, sel_h)?;
    let glow_clip = compositor.CreateGeometricClipWithGeometry(&glow_geo).ok()?;
    glow.SetClip(&glow_clip).ok()?;
    sel_children.InsertAtTop(&glow).ok()?;
    let ring = shape_visual(compositor, sel_w, sel_h, None, Some((pal.accent, 1.5 * scale)))?;
    sel_children.InsertAtTop(&ring).ok()?;
    body_children.InsertAtTop(&selection).ok()?;

    // Text, drawn once.
    let text = text_sprite(pal, items, scale, menu_w, menu_h)?;
    body_children.InsertAtTop(&text).ok()?;

    Some((root, selection))
}

fn text_sprite(
    pal: &Palette,
    items: &[MenuItem],
    scale: f32,
    menu_w: f32,
    menu_h: f32,
) -> Option<windows::UI::Composition::SpriteVisual> {
    let dwrite = dwrite()?;
    let labels: Vec<(String, char)> = items.iter().map(|i| (i.label.clone(), i.glyph)).collect();
    let (text_color, glyph_color) = (pal.text, pal.dim);
    surface_sprite(menu_w, menu_h, move |ctx| unsafe {
        let label_format = dwrite
            .CreateTextFormat(
                w!("Segoe UI Variable Text"),
                None,
                DWRITE_FONT_WEIGHT_NORMAL,
                DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                13.0 * scale,
                w!("en-us"),
            )
            .or_else(|_| {
                dwrite.CreateTextFormat(
                    w!("Segoe UI"),
                    None,
                    DWRITE_FONT_WEIGHT_NORMAL,
                    DWRITE_FONT_STYLE_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    13.0 * scale,
                    w!("en-us"),
                )
            })
            .ok()?;
        let _ = label_format.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
        let glyph_format = dwrite
            .CreateTextFormat(
                w!("Segoe Fluent Icons"),
                None,
                DWRITE_FONT_WEIGHT_NORMAL,
                DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                15.0 * scale,
                w!("en-us"),
            )
            .or_else(|_| {
                dwrite.CreateTextFormat(
                    w!("Segoe MDL2 Assets"),
                    None,
                    DWRITE_FONT_WEIGHT_NORMAL,
                    DWRITE_FONT_STYLE_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    15.0 * scale,
                    w!("en-us"),
                )
            })
            .ok()?;
        let _ = glyph_format.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
        let text_brush = ctx.CreateSolidColorBrush(&text_color, None).ok()?;
        let glyph_brush = ctx.CreateSolidColorBrush(&glyph_color, None).ok()?;
        for (i, (label, glyph)) in labels.iter().enumerate() {
            let top = (PAD + ROW_H * i as f32) * scale;
            let bottom = top + ROW_H * scale;
            let glyph_text: Vec<u16> = glyph.encode_utf16(&mut [0u16; 2]).to_vec();
            ctx.DrawText(
                &glyph_text,
                &glyph_format,
                &D2D_RECT_F {
                    left: GLYPH_X * scale,
                    top,
                    right: LABEL_X * scale,
                    bottom,
                },
                &glyph_brush,
                D2D1_DRAW_TEXT_OPTIONS_NONE,
                DWRITE_MEASURING_MODE_NATURAL,
            );
            let label_text: Vec<u16> = label.encode_utf16().collect();
            ctx.DrawText(
                &label_text,
                &label_format,
                &D2D_RECT_F {
                    left: LABEL_X * scale,
                    top,
                    right: menu_w - PAD * scale,
                    bottom,
                },
                &text_brush,
                D2D1_DRAW_TEXT_OPTIONS_NONE,
                DWRITE_MEASURING_MODE_NATURAL,
            );
        }
        Some(())
    })
}

fn row_at(menu: &Menu, x: i32, y: i32) -> Option<usize> {
    let lx = x as f32 - menu.margin;
    let ly = y as f32 - menu.margin;
    if lx < PAD * menu.scale || lx > menu.menu_w - PAD * menu.scale {
        return None;
    }
    let row = ((ly - PAD * menu.scale) / (ROW_H * menu.scale)).floor();
    if row < 0.0 || row as usize >= menu.items.len() {
        None
    } else {
        Some(row as usize)
    }
}

fn set_hover(row: Option<usize>) {
    let Some(compositor) = compositor() else { return };
    MENU.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(menu) = slot.as_mut() else { return };
        if menu.closing || menu.hover == row {
            return;
        }
        let was_hidden = menu.hover.is_none();
        menu.hover = row;
        match row {
            Some(r) => {
                let target_y = (PAD + ROW_H * r as f32) * menu.scale;
                if menu.reduced_motion {
                    let _ = menu.selection.SetOffset(Vector3 {
                        X: PAD * menu.scale,
                        Y: target_y,
                        Z: 0.0,
                    });
                    let _ = menu.selection.SetOpacity(1.0);
                } else {
                    if let Some(anim) =
                        spring_scalar(&compositor, SPRING_FOLLOW, menu.sel_y, target_y)
                    {
                        let _ = menu
                            .selection
                            .StartAnimation(&HSTRING::from("Offset.Y"), &anim);
                    }
                    // Fade in only from hidden; restarting 0->1
                    // on every row change reads as flicker.
                    if was_hidden {
                        fade(&compositor, &menu.selection, 0.0, 1.0, 120);
                    }
                }
                menu.sel_y = target_y;
            }
            None => {
                if menu.reduced_motion {
                    let _ = menu.selection.SetOpacity(0.0);
                } else {
                    fade(&compositor, &menu.selection, 1.0, 0.0, 120);
                }
            }
        }
    });
}

fn activate(row: usize) {
    let found = MENU.with(|cell| {
        let slot = cell.borrow();
        match slot.as_ref() {
            Some(menu) if !menu.closing && row < menu.items.len() => {
                Some((menu.main, menu.items[row].id))
            }
            _ => None,
        }
    });
    let Some((main, id)) = found else {
        return;
    };
    // Press feedback, then hand the command to the tray window and
    // close. The command runs immediately; the close animation is
    // cosmetic and must not delay Settings opening or Quit.
    if let Some(compositor) = compositor() {
        MENU.with(|cell| {
            if let Some(menu) = cell.borrow().as_ref() {
                if !menu.reduced_motion {
                    spring_scale(&compositor, &menu.root, SPRING_PRESS, 1.0, 0.985);
                }
            }
        });
    }
    unsafe {
        let _ = PostMessageW(main, WM_COMMAND, WPARAM(id), LPARAM(0));
    }
    close_animated();
}

fn close_animated() {
    let Some(compositor) = compositor() else {
        close_now();
        return;
    };
    let mut destroy: Option<HWND> = None;
    MENU.with(|cell| {
        let mut slot = cell.borrow_mut();
        if let Some(menu) = slot.as_mut() {
            if menu.closing {
                return;
            }
            menu.closing = true;
            if menu.reduced_motion {
                destroy = Some(menu.hwnd);
            } else {
                fade(&compositor, &menu.root, 1.0, 0.0, 120);
                spring_scale(&compositor, &menu.root, SPRING_CLOSE, 1.0, 0.96);
                unsafe {
                    let _ = SetTimer(menu.hwnd, TIMER_CLOSE, 150, None);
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
    let hwnd = MENU.with(|cell| cell.borrow().as_ref().map(|m| m.hwnd));
    if let Some(hwnd) = hwnd {
        unsafe {
            let _ = KillTimer(hwnd, TIMER_CLOSE);
            let _ = DestroyWindow(hwnd);
        }
    }
}

unsafe extern "system" fn menu_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_MOUSEMOVE => {
            let x = (lparam.0 & 0xffff) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xffff) as i16 as i32;
            let row = MENU.with(|cell| {
                cell.borrow().as_ref().and_then(|menu| row_at(menu, x, y))
            });
            set_hover(row);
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
        WM_LBUTTONUP => {
            let x = (lparam.0 & 0xffff) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xffff) as i16 as i32;
            let row = MENU.with(|cell| {
                cell.borrow().as_ref().and_then(|menu| row_at(menu, x, y))
            });
            match row {
                Some(r) => activate(r),
                None => close_animated(),
            }
            LRESULT(0)
        }
        WM_RBUTTONUP => {
            close_animated();
            LRESULT(0)
        }
        WM_KEYDOWN => {
            let key = wparam.0;
            let (hover, count) = MENU.with(|cell| {
                cell.borrow()
                    .as_ref()
                    .map(|m| (m.hover, m.items.len()))
                    .unwrap_or((None, 0))
            });
            match key {
                VK_ESCAPE => close_animated(),
                VK_DOWN => {
                    let next = hover.map(|h| (h + 1) % count.max(1)).unwrap_or(0);
                    set_hover(Some(next));
                }
                VK_UP => {
                    let next = hover
                        .map(|h| (h + count.max(1) - 1) % count.max(1))
                        .unwrap_or(count.saturating_sub(1));
                    set_hover(Some(next));
                }
                VK_RETURN => {
                    if let Some(r) = hover {
                        activate(r);
                    }
                }
                _ => {}
            }
            LRESULT(0)
        }
        WM_ACTIVATE => {
            // WA_INACTIVE == 0: the user clicked somewhere else. Only
            // close if we were active first: when foreground rights are
            // denied (e.g. the demo launch), an inactive notification
            // arrives immediately and must not kill the menu.
            if (wparam.0 & 0xffff) == 0 {
                let was_active = MENU.with(|cell| {
                    cell.borrow().as_ref().map(|m| m.was_active).unwrap_or(false)
                });
                if was_active {
                    close_animated();
                }
            } else {
                MENU.with(|cell| {
                    if let Some(menu) = cell.borrow_mut().as_mut() {
                        menu.was_active = true;
                    }
                });
            }
            LRESULT(0)
        }
        WM_TIMER => {
            if wparam.0 == TIMER_CLOSE {
                close_now();
            }
            LRESULT(0)
        }
        WM_SETCURSOR => unsafe {
            if let Ok(cursor) = LoadCursorW(None, IDC_ARROW) {
                let _ = SetCursor(cursor);
            }
            LRESULT(1)
        },
        WM_DESTROY => {
            MENU.with(|cell| {
                let mut slot = cell.borrow_mut();
                if slot.as_ref().map(|m| m.hwnd) == Some(hwnd) {
                    *slot = None;
                }
            });
            LRESULT(0)
        }
        _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    }
}
