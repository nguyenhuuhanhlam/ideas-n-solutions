//! Glass tray menu, in the style of fursonek/smooth (learned, not copied).
//!
//! The classic `TrackPopupMenu` is replaced by a small floating island of
//! glass: a borderless topmost window whose pixels come entirely from
//! Windows.UI.Composition, the same retained-mode compositor Smooth uses.
//! The app declares where things should end up and the compositor moves
//! them at the display refresh rate; there is no frame loop here, and the
//! Win32 thread sleeps in `GetMessageW` exactly as before.
//!
//! Layers, bottom to top (the Smooth "glass" recipe, simplified):
//!   shadow   - a DropShadow masked by a rounded-rect surface, so the
//!              shadow follows the corner radius instead of the window
//!   backdrop - CreateHostBackdropBrush: live blur of whatever is behind
//!              the window (skipped when Windows transparency is off)
//!   tint     - a translucent colour wash, dark or light per system theme,
//!              faintly mixed with the Windows accent colour
//!   selection- a glow + accent ring that springs between rows
//!   text     - labels and glyphs drawn once with Direct2D/DirectWrite
//!              into a composition drawing surface
//!   rim      - a 1px stroke that is brighter at the top edge, like light
//!              catching the edge of real glass
//!
//! Motion uses spring tokens in the same spirit as Smooth's `motion`
//! crate: opening overshoots slightly (omega 15, zeta 0.78), closing
//! never bounces (omega 19, zeta 1.0 - a bounce on the way out reads as
//! a glitch), the selection ring follows at omega 22 / zeta 0.82, and a
//! press is a quick critically-damped scale to 0.985. When Windows says
//! animations are off, everything simply appears.
//!
//! Failure policy: if any part of the composition stack cannot be
//! created, `show` returns false and the caller falls back to the
//! classic popup menu. A tray menu must never just not appear (the
//! egui settings window taught us that lesson in 2026-11).

use std::cell::RefCell;
use windows::core::{w, Interface, HSTRING};
use windows::Foundation::Numerics::{Matrix3x2, Vector2, Vector3};
use windows::Foundation::{Size, TimeSpan};
use windows::Graphics::DirectX::{DirectXAlphaMode, DirectXPixelFormat};
use windows::System::DispatcherQueueController;
use windows::UI::Composition::Desktop::DesktopWindowTarget;
use windows::UI::Composition::{
    Compositor, CompositionGraphicsDevice, ContainerVisual, SpriteVisual,
};
use windows::UI::Color;
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_COLOR_F, D2D_RECT_F};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateDevice, ID2D1DeviceContext, ID2D1RenderTarget, D2D1_DRAW_TEXT_OPTIONS_NONE,
    D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE,
};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_WARP;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION,
};
use windows::Win32::Graphics::DirectWrite::{
    DWriteCreateFactory, IDWriteFactory, DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_STRETCH_NORMAL,
    DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_WEIGHT_NORMAL, DWRITE_MEASURING_MODE_NATURAL,
    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
};
use windows::Win32::Graphics::Dwm::{DwmGetColorizationColor, DwmSetWindowAttribute, DWMWA_USE_HOSTBACKDROPBRUSH};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::System::WinRT::Composition::{
    ICompositionDrawingSurfaceInterop, ICompositorDesktopInterop, ICompositorInterop,
};
use windows::Win32::System::WinRT::{
    CreateDispatcherQueueController, RoInitialize, DispatcherQueueOptions, DQTAT_COM_NONE,
    DQTYPE_THREAD_CURRENT, RO_INIT_SINGLETHREADED,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, KillTimer, LoadCursorW, PostMessageW,
    RegisterClassW, SetCursor, SetForegroundWindow, SetTimer, ShowWindow, IDC_ARROW, SW_SHOW,
    WINDOW_EX_STYLE, WM_ACTIVATE, WM_COMMAND, WM_DESTROY, WM_KEYDOWN,
    WM_LBUTTONUP, WM_MOUSEMOVE,
    WM_RBUTTONUP, WM_SETCURSOR, WM_TIMER, WNDCLASSW, WS_POPUP,
};

// Geometry, in device-independent pixels (scaled by the monitor DPI).
const MENU_W: f32 = 232.0;
const PAD: f32 = 6.0;
const ROW_H: f32 = 36.0;
const RADIUS: f32 = 0.0; // square corners, per user preference (2026-12-27)
const MARGIN: f32 = 44.0; // transparent room around the glass for its shadow
const GLYPH_X: f32 = 16.0;
const LABEL_X: f32 = 44.0;

// Spring tokens (omega rad/s, zeta damping ratio), after Smooth's motion
// crate: open overshoots a little, close never does.
const SPRING_OPEN: (f32, f32) = (15.0, 0.78);
const SPRING_CLOSE: (f32, f32) = (19.0, 1.0);
const SPRING_FOLLOW: (f32, f32) = (22.0, 0.82);
const SPRING_PRESS: (f32, f32) = (32.0, 1.0);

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

struct Palette {
    transparency: bool,
    tint: Color,
    rim: Color,
    glow: Color,
    accent: Color,
    text: D2D1_COLOR_F,
    glyph: D2D1_COLOR_F,
    shadow_alpha: u8,
}

struct Host {
    // Kept alive for the life of the thread: the compositor needs its
    // dispatcher queue, and recreating either per menu open would be
    // wasteful and racy.
    _queue: DispatcherQueueController,
    compositor: Compositor,
    graphics: CompositionGraphicsDevice,
    dwrite: IDWriteFactory,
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
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
    static MENU: RefCell<Option<Menu>> = const { RefCell::new(None) };
    static CLASS_REGISTERED: RefCell<bool> = const { RefCell::new(false) };
}

fn color(a: u8, r: u8, g: u8, b: u8) -> Color {
    Color { A: a, R: r, G: g, B: b }
}

fn mix(c: (u8, u8, u8), other: (u8, u8, u8), t: f32) -> (u8, u8, u8) {
    let m = |a: u8, b: u8| (a as f32 + (b as f32 - a as f32) * t).round() as u8;
    (m(c.0, other.0), m(c.1, other.1), m(c.2, other.2))
}

fn registry_dword(subkey: &str, value: &str) -> Option<u32> {
    let subkey_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let value_w: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
    let mut data: u32 = 0;
    let mut size: u32 = 4;
    let err = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            windows::core::PCWSTR(subkey_w.as_ptr()),
            windows::core::PCWSTR(value_w.as_ptr()),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut data as *mut u32 as *mut core::ffi::c_void),
            Some(&mut size),
        )
    };
    if err.0 == 0 {
        Some(data)
    } else {
        None
    }
}

fn palette() -> Palette {
    let personalize = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    let dark = registry_dword(personalize, "AppsUseLightTheme").unwrap_or(1) == 0;
    let transparency = registry_dword(personalize, "EnableTransparency").unwrap_or(1) != 0;
    // Windows accent colour (ARGB). Smooth derives its accent from the
    // wallpaper; the system accent is the same idea with zero file I/O,
    // and it is what the user already chose for glass elsewhere.
    let mut argb: u32 = 0;
    let mut opaque = BOOL(0);
    let accent_rgb = if unsafe { DwmGetColorizationColor(&mut argb, &mut opaque) }.is_ok() {
        (
            ((argb >> 16) & 0xff) as u8,
            ((argb >> 8) & 0xff) as u8,
            (argb & 0xff) as u8,
        )
    } else {
        (0x4c, 0xc2, 0xff)
    };
    if dark {
        let base = mix((19, 19, 24), accent_rgb, 0.10);
        Palette {
            transparency,
            tint: color(if transparency { 178 } else { 255 }, base.0, base.1, base.2),
            rim: color(41, 255, 255, 255),
            glow: color(18, 255, 255, 255),
            accent: color(255, accent_rgb.0, accent_rgb.1, accent_rgb.2),
            text: D2D1_COLOR_F { r: 0.965, g: 0.965, b: 0.973, a: 1.0 },
            glyph: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.66 },
            shadow_alpha: 160,
        }
    } else {
        let base = mix((250, 250, 252), accent_rgb, 0.06);
        Palette {
            transparency,
            tint: color(if transparency { 216 } else { 255 }, base.0, base.1, base.2),
            rim: color(160, 255, 255, 255),
            glow: color(14, 0, 0, 0),
            accent: color(255, accent_rgb.0, accent_rgb.1, accent_rgb.2),
            text: D2D1_COLOR_F { r: 0.086, g: 0.086, b: 0.102, a: 1.0 },
            glyph: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.62 },
            shadow_alpha: 90,
        }
    }
}

fn reduced_motion() -> bool {
    // SPI_GETCLIENTAREAANIMATION (0x1042): FALSE means the user turned
    // window animations off; Smooth honours that, and so do we.
    let mut enabled = BOOL(1);
    let ok = unsafe {
        windows::Win32::UI::WindowsAndMessaging::SystemParametersInfoW(
            windows::Win32::UI::WindowsAndMessaging::SYSTEM_PARAMETERS_INFO_ACTION(0x1042),
            0,
            Some(&mut enabled as *mut BOOL as *mut core::ffi::c_void),
            windows::Win32::UI::WindowsAndMessaging::SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };
    ok.is_ok() && !enabled.as_bool()
}

fn host() -> Option<Compositor> {
    HOST.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            *slot = create_host();
        }
        slot.as_ref().map(|h| h.compositor.clone())
    })
}

fn create_host() -> Option<Host> {
    unsafe {
        // Single-threaded apartment for WinRT on the tray thread. If COM
        // is already initialised another way, RoInitialize fails and we
        // simply fall back to the classic menu.
        let _ = RoInitialize(RO_INIT_SINGLETHREADED);
        let queue = CreateDispatcherQueueController(DispatcherQueueOptions {
            dwSize: std::mem::size_of::<DispatcherQueueOptions>() as u32,
            threadType: DQTYPE_THREAD_CURRENT,
            apartmentType: DQTAT_COM_NONE,
        })
        .ok()?;
        let compositor = Compositor::new().ok()?;
        // WARP (software) first, like Smooth: the surfaces are tiny and
        // redrawn rarely, while a hardware device costs driver memory
        // and threads. Blur and springs still run on the GPU compositor.
        let mut d3d: Option<ID3D11Device> = None;
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_WARP,
            None,
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut d3d),
            None,
            None,
        )
        .ok()?;
        let dxgi: IDXGIDevice = d3d?.cast().ok()?;
        let d2d = D2D1CreateDevice(&dxgi, None).ok()?;
        let interop: ICompositorInterop = compositor.cast().ok()?;
        let graphics = interop.CreateGraphicsDevice(&d2d).ok()?;
        let dwrite: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED).ok()?;
        Some(Host {
            _queue: queue,
            compositor,
            graphics,
            dwrite,
        })
    }
}

/// Draw into a fresh composition surface of `w`x`h` physical pixels and
/// return a sprite visual showing it. `draw` receives the D2D context
/// already translated to the surface origin.
fn surface_sprite(
    w: f32,
    h: f32,
    draw: impl FnOnce(&ID2D1RenderTarget) -> Option<()>,
) -> Option<SpriteVisual> {
    HOST.with(|cell| {
        let slot = cell.borrow();
        let host = slot.as_ref()?;
        let surface = host
            .graphics
            .CreateDrawingSurface(
                Size { Width: w, Height: h },
                DirectXPixelFormat::B8G8R8A8UIntNormalized,
                DirectXAlphaMode::Premultiplied,
            )
            .ok()?;
        let interop: ICompositionDrawingSurfaceInterop = surface.cast().ok()?;
        let mut offset = POINT { x: 0, y: 0 };
        let ctx: ID2D1DeviceContext =
            unsafe { interop.BeginDraw(None, &mut offset).ok()? };
        let rt: ID2D1RenderTarget = ctx.cast().ok()?;
        unsafe {
            rt.SetTransform(&Matrix3x2 {
                M11: 1.0,
                M12: 0.0,
                M21: 0.0,
                M22: 1.0,
                M31: offset.x as f32,
                M32: offset.y as f32,
            });
            rt.SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
            rt.Clear(Some(&D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }));
        }
        let drawn = draw(&rt);
        unsafe {
            let _ = interop.EndDraw();
        }
        drawn?;
        let brush = host.compositor.CreateSurfaceBrushWithSurface(&surface).ok()?;
        let sprite = host.compositor.CreateSpriteVisual().ok()?;
        sprite.SetSize(Vector2 { X: w, Y: h }).ok()?;
        sprite.SetBrush(&brush).ok()?;
        Some(sprite)
    })
}

fn rounded_geometry(
    compositor: &Compositor,
    w: f32,
    h: f32,
    radius: f32,
) -> Option<windows::UI::Composition::CompositionRoundedRectangleGeometry> {
    let geo = compositor.CreateRoundedRectangleGeometry().ok()?;
    geo.SetSize(Vector2 { X: w, Y: h }).ok()?;
    geo.SetCornerRadius(Vector2 { X: radius, Y: radius }).ok()?;
    Some(geo)
}

fn spring_scalar(
    compositor: &Compositor,
    token: (f32, f32),
    from: f32,
    to: f32,
) -> Option<windows::UI::Composition::SpringScalarNaturalMotionAnimation> {
    let anim = compositor.CreateSpringScalarAnimation().ok()?;
    // Smooth measured that the Windows spring "Period" is really 1/omega,
    // not the oscillation period the documentation suggests.
    anim.SetPeriod(TimeSpan {
        Duration: (10_000_000.0 / token.0) as i64,
    })
    .ok()?;
    anim.SetDampingRatio(token.1).ok()?;
    anim.SetInitialValue(&iref_f32(from)?).ok()?;
    anim.SetFinalValue(&iref_f32(to)?).ok()?;
    Some(anim)
}

fn iref_f32(value: f32) -> Option<windows::Foundation::IReference<f32>> {
    windows::Foundation::PropertyValue::CreateSingle(value)
        .ok()?
        .cast()
        .ok()
}

/// Spring the root scale on both axes (scalar springs on Scale.X/Y;
/// a Vector2 spring would need an IReference<Vector2>, which
/// PropertyValue cannot create).
fn spring_scale(
    compositor: &Compositor,
    visual: &ContainerVisual,
    token: (f32, f32),
    from: f32,
    to: f32,
) {
    for axis in ["Scale.X", "Scale.Y"] {
        if let Some(anim) = spring_scalar(compositor, token, from, to) {
            let _ = visual.StartAnimation(&HSTRING::from(axis), &anim);
        }
    }
}

fn fade(
    compositor: &Compositor,
    visual: &ContainerVisual,
    from: f32,
    to: f32,
    ms: i64,
) {
    if let Ok(anim) = compositor.CreateScalarKeyFrameAnimation() {
        let _ = anim.InsertKeyFrame(0.0, from);
        let _ = anim.InsertKeyFrame(1.0, to);
        let _ = anim.SetDuration(TimeSpan { Duration: ms * 10_000 });
        let _ = visual.StartAnimation(&HSTRING::from("Opacity"), &anim);
    }
}

/// Show the glass menu with its glass near `at` (screen coordinates,
/// usually the cursor). Returns false if the composition stack is
/// unavailable, so the caller can fall back to the classic menu.
/// Clicking an item posts WM_COMMAND with the item id to `main`.
fn debug_log(msg: &str) {
    if let Ok(path) = std::env::var("CLIPTOOL_MENU_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{}", msg);
        }
    }
}

pub fn show(main: HWND, at: POINT, items: Vec<MenuItem>) -> bool {
    close_now();
    debug_log(&format!("show at {},{} items {}", at.x, at.y, items.len()));
    let Some(compositor) = host() else {
        debug_log("host failed");
        return false;
    };
    debug_log("host ok");
    let pal = palette();
    let reduced = reduced_motion();

    // Monitor work area + DPI scale at the cursor.
    let (work, scale) = unsafe {
        let monitor = MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let work = if GetMonitorInfoW(monitor, &mut info).as_bool() {
            info.rcWork
        } else {
            RECT { left: 0, top: 0, right: 1920, bottom: 1080 }
        };
        let (mut dpi_x, mut dpi_y) = (96u32, 96u32);
        let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
        (work, dpi_x as f32 / 96.0)
    };

    let menu_w = MENU_W * scale;
    let menu_h = (PAD * 2.0 + ROW_H * items.len() as f32) * scale;
    let margin = MARGIN * scale;
    let radius = RADIUS * scale;

    // Place the glass up-left of the cursor (tray menus grow upward),
    // flipping below the cursor when there is no room above.
    let mut menu_x = (at.x as f32 - menu_w + 24.0 * scale)
        .clamp(work.left as f32 + 8.0, work.right as f32 - menu_w - 8.0);
    let mut menu_y = at.y as f32 - menu_h - 12.0 * scale;
    let mut anchor_y = 1.0f32;
    if menu_y < work.top as f32 + 8.0 {
        menu_y = at.y as f32 + 12.0 * scale;
        anchor_y = 0.0;
    }
    menu_x = menu_x.round();
    menu_y = menu_y.round();
    let anchor_x = ((at.x as f32 - menu_x) / menu_w).clamp(0.0, 1.0);

    // Window: popup, topmost, no redirection bitmap (composition owns
    // every pixel), tool window so it stays out of Alt+Tab.
    const WS_EX_NOREDIRECTIONBITMAP: u32 = 0x0020_0000;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    let registered = CLASS_REGISTERED.with(|c| {
        let mut done = c.borrow_mut();
        if !*done {
            let wc = WNDCLASSW {
                style: Default::default(),
                lpfnWndProc: Some(menu_wnd_proc),
                hInstance: Default::default(),
                lpszClassName: w!("ClipToolGlassMenu"),
                ..Default::default()
            };
            *done = unsafe { RegisterClassW(&wc) } != 0;
        }
        *done
    });
    if !registered {
        debug_log("class register failed");
        return false;
    }
    let hwnd = unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE(WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW | WS_EX_TOPMOST),
            w!("ClipToolGlassMenu"),
            w!(""),
            WS_POPUP,
            (menu_x - margin) as i32,
            (menu_y - margin) as i32,
            (menu_w + margin * 2.0) as i32,
            (menu_h + margin * 2.0) as i32,
            None,
            None,
            None,
            None,
        )
    };
    let Ok(hwnd) = hwnd else {
        debug_log("window create failed");
        return false;
    };
    debug_log(&format!("window ok scale {} menu {}x{}", scale, menu_w, menu_h));
    unsafe {
        // Required for the host backdrop brush to blur what is behind us.
        let enable = BOOL(1);
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_HOSTBACKDROPBRUSH,
            &enable as *const BOOL as *const core::ffi::c_void,
            4,
        );
    }

    let built_opt = build_visuals(
        &compositor, &pal, &items, scale, menu_w, menu_h, margin, radius, anchor_x, anchor_y,
    );
    let Some(built) = built_opt else {
        debug_log("build_visuals failed");
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
        return false;
    };
    debug_log("visuals ok");
    let (root, selection, target) = match attach(hwnd, &compositor, built) {
        Some(v) => v,
        None => {
            debug_log("attach failed");
            unsafe {
                let _ = DestroyWindow(hwnd);
            }
            return false;
        }
    };
    debug_log("attach ok");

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

struct Built {
    root: ContainerVisual,
    selection: ContainerVisual,
}

fn attach(
    hwnd: HWND,
    compositor: &Compositor,
    built: Built,
) -> Option<(ContainerVisual, ContainerVisual, DesktopWindowTarget)> {
    let interop: ICompositorDesktopInterop = compositor.cast().ok()?;
    let target = unsafe { interop.CreateDesktopWindowTarget(hwnd, false).ok()? };
    target.SetRoot(&built.root).ok()?;
    Some((built.root, built.selection, target))
}

#[allow(clippy::too_many_arguments)]
fn build_visuals(
    compositor: &Compositor,
    pal: &Palette,
    items: &[MenuItem],
    scale: f32,
    menu_w: f32,
    menu_h: f32,
    margin: f32,
    radius: f32,
    anchor_x: f32,
    anchor_y: f32,
) -> Option<Built> {
    let root = compositor.CreateContainerVisual().ok()?;
    root.SetSize(Vector2 { X: menu_w, Y: menu_h }).ok()?;
    root.SetAnchorPoint(Vector2 { X: anchor_x, Y: anchor_y }).ok()?;
    root.SetCenterPoint(Vector3 {
        X: anchor_x * menu_w,
        Y: anchor_y * menu_h,
        Z: 0.0,
    })
    .ok()?;
    root.SetOffset(Vector3 {
        X: margin + anchor_x * menu_w,
        Y: margin + anchor_y * menu_h,
        Z: 0.0,
    })
    .ok()?;
    let children = root.Children().ok()?;

    // Shadow: a transparent sprite whose DropShadow is masked by a
    // rounded-rect surface, so the shadow has the glass's corners.
    let mask = surface_sprite(menu_w, menu_h, |ctx| unsafe {
        let brush = ctx
            .CreateSolidColorBrush(
                &D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 },
                None,
            )
            .ok()?;
        ctx.FillRoundedRectangle(
            &windows::Win32::Graphics::Direct2D::D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F { left: 0.0, top: 0.0, right: menu_w, bottom: menu_h },
                radiusX: radius,
                radiusY: radius,
            },
            &brush,
        );
        Some(())
    })?;
    if let Ok(shadow) = compositor.CreateDropShadow() {
        let _ = shadow.SetBlurRadius(30.0 * scale);
        let _ = shadow.SetColor(color(pal.shadow_alpha, 0, 0, 0));
        let _ = shadow.SetOffset(Vector3 { X: 0.0, Y: 6.0 * scale, Z: 0.0 });
        if let Ok(brush) = mask.Brush() {
            let _ = shadow.SetMask(&brush);
        }
        let _ = mask.SetShadow(&shadow);
    }
    // The mask sprite itself must not paint: hide it by opacity 0 would
    // also hide its shadow, so instead its brush is replaced below by a
    // transparent colour while the shadow keeps the surface as mask.
    if let Ok(clear) = compositor.CreateColorBrushWithColor(color(0, 0, 0, 0)) {
        let _ = mask.SetBrush(&clear);
    }
    children.InsertAtTop(&mask).ok()?;

    // Body: backdrop + tint + selection + text, clipped to the radius.
    let body = compositor.CreateContainerVisual().ok()?;
    body.SetSize(Vector2 { X: menu_w, Y: menu_h }).ok()?;
    let clip_geo = rounded_geometry(compositor, menu_w, menu_h, radius)?;
    let clip = compositor.CreateGeometricClipWithGeometry(&clip_geo).ok()?;
    body.SetClip(&clip).ok()?;
    let body_children = body.Children().ok()?;

    if pal.transparency {
        if let Ok(backdrop_brush) = compositor.CreateHostBackdropBrush() {
            let backdrop = compositor.CreateSpriteVisual().ok()?;
            backdrop.SetSize(Vector2 { X: menu_w, Y: menu_h }).ok()?;
            backdrop.SetBrush(&backdrop_brush).ok()?;
            body_children.InsertAtTop(&backdrop).ok()?;
        }
    }
    let tint = compositor.CreateSpriteVisual().ok()?;
    tint.SetSize(Vector2 { X: menu_w, Y: menu_h }).ok()?;
    tint.SetBrush(&compositor.CreateColorBrushWithColor(pal.tint).ok()?).ok()?;
    body_children.InsertAtTop(&tint).ok()?;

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
    let glow_geo = rounded_geometry(compositor, sel_w, sel_h, 0.0)?;
    let glow_clip = compositor.CreateGeometricClipWithGeometry(&glow_geo).ok()?;
    glow.SetClip(&glow_clip).ok()?;
    sel_children.InsertAtTop(&glow).ok()?;
    let ring = shape_visual(
        compositor,
        sel_w,
        sel_h,
        0.0,
        None,
        Some((pal.accent, 1.5 * scale)),
    )?;
    sel_children.InsertAtTop(&ring).ok()?;
    body_children.InsertAtTop(&selection).ok()?;

    // Text, drawn once.
    let text = text_sprite(pal, items, scale, menu_w, menu_h)?;
    body_children.InsertAtTop(&text).ok()?;
    children.InsertAtTop(&body).ok()?;

    // Rim: 1px stroke inset half a pixel, brighter than the tint.
    let rim = shape_visual(
        compositor,
        menu_w - 1.0,
        menu_h - 1.0,
        (radius - 0.5).max(0.0),
        None,
        Some((pal.rim, 1.0)),
    )?;
    rim.SetOffset(Vector3 { X: 0.5, Y: 0.5, Z: 0.0 }).ok()?;
    children.InsertAtTop(&rim).ok()?;

    Some(Built { root, selection })
}

fn shape_visual(
    compositor: &Compositor,
    w: f32,
    h: f32,
    radius: f32,
    fill: Option<Color>,
    stroke: Option<(Color, f32)>,
) -> Option<windows::UI::Composition::ShapeVisual> {
    let visual = compositor.CreateShapeVisual().ok()?;
    visual.SetSize(Vector2 { X: w, Y: h }).ok()?;
    let geo = rounded_geometry(compositor, w, h, radius)?;
    let shape = compositor.CreateSpriteShapeWithGeometry(&geo).ok()?;
    if let Some(fill) = fill {
        shape
            .SetFillBrush(&compositor.CreateColorBrushWithColor(fill).ok()?)
            .ok()?;
    }
    if let Some((stroke_color, thickness)) = stroke {
        shape
            .SetStrokeBrush(&compositor.CreateColorBrushWithColor(stroke_color).ok()?)
            .ok()?;
        shape.SetStrokeThickness(thickness).ok()?;
    }
    visual.Shapes().ok()?.Append(&shape).ok()?;
    Some(visual)
}

fn text_sprite(
    pal: &Palette,
    items: &[MenuItem],
    scale: f32,
    menu_w: f32,
    menu_h: f32,
) -> Option<SpriteVisual> {
    // Clone what the draw closure needs; the host borrow inside
    // surface_sprite must not overlap a second HOST borrow.
    let dwrite = HOST.with(|cell| cell.borrow().as_ref().map(|h| h.dwrite.clone()))?;
    let labels: Vec<(String, char)> = items.iter().map(|i| (i.label.clone(), i.glyph)).collect();
    let (text_color, glyph_color) = (pal.text, pal.glyph);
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
    let Some(compositor) = host() else { return };
    MENU.with(|cell| {
        let mut slot = cell.borrow_mut();
        let Some(menu) = slot.as_mut() else { return };
        if menu.closing || menu.hover == row {
            return;
        }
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
                    fade(&compositor, &menu.selection, 0.0, 1.0, 120);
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
    if let Some(compositor) = host() {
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
    let Some(compositor) = host() else {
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
