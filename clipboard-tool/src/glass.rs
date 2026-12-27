//! Shared glass stack for the tray menu and the notification pill,
//! in the style of fursonek/smooth (learned, not copied).
//!
//! Everything is drawn by Windows.UI.Composition, the retained-mode
//! compositor Smooth uses: the app declares where things should end
//! up and the compositor moves them at the display refresh rate.
//! There is no frame loop; the Win32 thread sleeps in `GetMessageW`.
//!
//! A glass island is five layers, bottom to top: shadow (masked by a
//! rectangle surface so it follows the island's outline), live
//! backdrop blur (skipped when Windows transparency is off), a tint
//! that follows the system dark/light theme and accent colour, the
//! caller's content, and a 1px rim that is brighter at the top edge.
//! Corners are square, per the user's preference (2026-12-27):
//! Smooth rounds everything, this app deliberately does not.
//!
//! Motion uses spring tokens in the spirit of Smooth's `motion`
//! crate: opening overshoots slightly (omega 15, zeta 0.78), closing
//! never bounces (omega 19, zeta 1.0), following is omega 22 /
//! zeta 0.82, pressing is a quick critically-damped scale. When
//! Windows says animations are off, everything simply appears.
//!
//! Failure policy: if any part of the composition stack cannot be
//! created, callers fall back to the classic Win32 surface (popup
//! menu / tray balloon). A tray surface must never just not appear.

use std::cell::RefCell;
use windows::core::{Interface, HSTRING};
use windows::Foundation::Numerics::{Matrix3x2, Vector2, Vector3};
use windows::Foundation::{Size, TimeSpan};
use windows::Graphics::DirectX::{DirectXAlphaMode, DirectXPixelFormat};
use windows::System::DispatcherQueueController;
use windows::UI::Composition::{Compositor, CompositionGraphicsDevice, ContainerVisual, SpriteVisual};
use windows::UI::Color;
use windows::Win32::Foundation::{BOOL, POINT};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_COLOR_F, D2D_RECT_F};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateDevice, ID2D1DeviceContext, ID2D1RenderTarget, D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE,
};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_WARP;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION,
};
use windows::Win32::Graphics::DirectWrite::{
    DWriteCreateFactory, IDWriteFactory, DWRITE_FACTORY_TYPE_SHARED,
};
use windows::Win32::Graphics::Dwm::DwmGetColorizationColor;
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::System::WinRT::Composition::{
    ICompositionDrawingSurfaceInterop, ICompositorInterop,
};
use windows::Win32::System::WinRT::{
    CreateDispatcherQueueController, RoInitialize, DispatcherQueueOptions, DQTAT_COM_NONE,
    DQTYPE_THREAD_CURRENT, RO_INIT_SINGLETHREADED,
};

/// Spring tokens (omega rad/s, zeta damping ratio).
pub const SPRING_OPEN: (f32, f32) = (15.0, 0.78);
pub const SPRING_CLOSE: (f32, f32) = (19.0, 1.0);
pub const SPRING_FOLLOW: (f32, f32) = (22.0, 0.82);
pub const SPRING_PRESS: (f32, f32) = (32.0, 1.0);

pub struct Palette {
    pub dark: bool,
    pub transparency: bool,
    pub tint: Color,
    pub rim: Color,
    pub glow: Color,
    pub accent: Color,
    pub text: D2D1_COLOR_F,
    pub dim: D2D1_COLOR_F,
    pub faint: D2D1_COLOR_F,
    pub card: D2D1_COLOR_F,
    pub track: D2D1_COLOR_F,
    pub well: D2D1_COLOR_F,
    pub line: D2D1_COLOR_F,
    pub on_accent: D2D1_COLOR_F,
    pub shadow_alpha: u8,
}

struct Host {
    // Kept alive for the life of the thread: the compositor needs its
    // dispatcher queue, and recreating either per surface would be
    // wasteful and racy.
    _queue: DispatcherQueueController,
    compositor: Compositor,
    graphics: CompositionGraphicsDevice,
    dwrite: IDWriteFactory,
}

thread_local! {
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

pub fn color(a: u8, r: u8, g: u8, b: u8) -> Color {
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

pub fn palette() -> Palette {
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
            dark: true,
            transparency,
            tint: color(if transparency { 178 } else { 255 }, base.0, base.1, base.2),
            rim: color(41, 255, 255, 255),
            glow: color(18, 255, 255, 255),
            accent: color(255, accent_rgb.0, accent_rgb.1, accent_rgb.2),
            text: D2D1_COLOR_F { r: 0.965, g: 0.965, b: 0.973, a: 1.0 },
            dim: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.66 },
            faint: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.42 },
            card: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.065 },
            track: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.12 },
            well: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.25 },
            line: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.09 },
            on_accent: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 },
            shadow_alpha: 160,
        }
    } else {
        let base = mix((250, 250, 252), accent_rgb, 0.06);
        Palette {
            dark: false,
            transparency,
            tint: color(if transparency { 216 } else { 255 }, base.0, base.1, base.2),
            rim: color(160, 255, 255, 255),
            glow: color(14, 0, 0, 0),
            accent: color(255, accent_rgb.0, accent_rgb.1, accent_rgb.2),
            text: D2D1_COLOR_F { r: 0.086, g: 0.086, b: 0.102, a: 1.0 },
            dim: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.62 },
            faint: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.45 },
            card: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.045 },
            track: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.10 },
            well: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.55 },
            line: D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.09 },
            on_accent: D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 },
            shadow_alpha: 90,
        }
    }
}

pub fn reduced_motion() -> bool {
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

pub fn debug_log(msg: &str) {
    if let Ok(path) = std::env::var("CLIPTOOL_MENU_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{}", msg);
        }
    }
}

pub fn compositor() -> Option<Compositor> {
    // Shared borrow first: drawing closures call back into here for
    // text formats while a surface paint holds a shared borrow.
    if let Some(c) = HOST.with(|cell| cell.borrow().as_ref().map(|h| h.compositor.clone())) {
        return Some(c);
    }
    HOST.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            *slot = create_host();
        }
        slot.as_ref().map(|h| h.compositor.clone())
    })
}

pub fn dwrite() -> Option<IDWriteFactory> {
    // Ensure the host exists, then clone the factory out.
    compositor()?;
    HOST.with(|cell| cell.borrow().as_ref().map(|h| h.dwrite.clone()))
}

fn create_host() -> Option<Host> {
    unsafe {
        // Single-threaded apartment for WinRT on the tray thread. If COM
        // is already initialised another way, RoInitialize fails and we
        // simply fall back to the classic surfaces.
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
/// return a sprite visual showing it. `draw` receives the D2D render
/// target already translated to the surface origin and cleared.
pub fn surface_sprite(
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
        let ctx: ID2D1DeviceContext = unsafe { interop.BeginDraw(None, &mut offset).ok()? };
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

pub fn rect_geometry(
    compositor: &Compositor,
    w: f32,
    h: f32,
) -> Option<windows::UI::Composition::CompositionRoundedRectangleGeometry> {
    let geo = compositor.CreateRoundedRectangleGeometry().ok()?;
    geo.SetSize(Vector2 { X: w, Y: h }).ok()?;
    geo.SetCornerRadius(Vector2 { X: 0.0, Y: 0.0 }).ok()?;
    Some(geo)
}

pub fn shape_visual(
    compositor: &Compositor,
    w: f32,
    h: f32,
    fill: Option<Color>,
    stroke: Option<(Color, f32)>,
) -> Option<windows::UI::Composition::ShapeVisual> {
    let visual = compositor.CreateShapeVisual().ok()?;
    visual.SetSize(Vector2 { X: w, Y: h }).ok()?;
    let geo = rect_geometry(compositor, w, h)?;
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

/// Build a glass island of `w`x`h` physical pixels: shadow, backdrop,
/// tint and rim, with the caller's content inserted into the returned
/// body container (above the tint, below the rim). The caller owns
/// the root's offset/anchor/centre and the window around it, which
/// must leave transparent margin for the shadow.
pub fn glass_island(
    compositor: &Compositor,
    pal: &Palette,
    w: f32,
    h: f32,
    scale: f32,
) -> Option<(ContainerVisual, ContainerVisual)> {
    let root = compositor.CreateContainerVisual().ok()?;
    root.SetSize(Vector2 { X: w, Y: h }).ok()?;
    let children = root.Children().ok()?;

    // Shadow: a transparent sprite whose DropShadow is masked by a
    // rectangle surface, so the shadow follows the island outline.
    let mask = surface_sprite(w, h, |ctx| unsafe {
        let brush = ctx
            .CreateSolidColorBrush(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 }, None)
            .ok()?;
        ctx.FillRectangle(
            &D2D_RECT_F { left: 0.0, top: 0.0, right: w, bottom: h },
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
    // The mask sprite itself must not paint; the shadow keeps the
    // surface as its mask after the brush is replaced with clear.
    if let Ok(clear) = compositor.CreateColorBrushWithColor(color(0, 0, 0, 0)) {
        let _ = mask.SetBrush(&clear);
    }
    children.InsertAtTop(&mask).ok()?;

    // Body: backdrop + tint + caller content, clipped to the island.
    let body = compositor.CreateContainerVisual().ok()?;
    body.SetSize(Vector2 { X: w, Y: h }).ok()?;
    let clip_geo = rect_geometry(compositor, w, h)?;
    let clip = compositor.CreateGeometricClipWithGeometry(&clip_geo).ok()?;
    body.SetClip(&clip).ok()?;
    let body_children = body.Children().ok()?;
    if pal.transparency {
        if let Ok(backdrop_brush) = compositor.CreateHostBackdropBrush() {
            let backdrop = compositor.CreateSpriteVisual().ok()?;
            backdrop.SetSize(Vector2 { X: w, Y: h }).ok()?;
            backdrop.SetBrush(&backdrop_brush).ok()?;
            body_children.InsertAtTop(&backdrop).ok()?;
        }
    }
    let tint = compositor.CreateSpriteVisual().ok()?;
    tint.SetSize(Vector2 { X: w, Y: h }).ok()?;
    tint.SetBrush(&compositor.CreateColorBrushWithColor(pal.tint).ok()?).ok()?;
    body_children.InsertAtTop(&tint).ok()?;
    children.InsertAtTop(&body).ok()?;

    // Rim: 1px stroke inset half a pixel, brighter than the tint.
    let rim = shape_visual(compositor, w - 1.0, h - 1.0, None, Some((pal.rim, 1.0)))?;
    rim.SetOffset(Vector3 { X: 0.5, Y: 0.5, Z: 0.0 }).ok()?;
    children.InsertAtTop(&rim).ok()?;

    Some((root, body))
}

fn iref_f32(value: f32) -> Option<windows::Foundation::IReference<f32>> {
    windows::Foundation::PropertyValue::CreateSingle(value)
        .ok()?
        .cast()
        .ok()
}

pub fn spring_scalar(
    compositor: &Compositor,
    token: (f32, f32),
    from: f32,
    to: f32,
) -> Option<windows::UI::Composition::SpringScalarNaturalMotionAnimation> {
    let anim = compositor.CreateSpringScalarAnimation().ok()?;
    // Smooth measured that the Windows spring "Period" is really
    // 1/omega, not the oscillation period the documentation suggests.
    anim.SetPeriod(TimeSpan {
        Duration: (10_000_000.0 / token.0) as i64,
    })
    .ok()?;
    anim.SetDampingRatio(token.1).ok()?;
    anim.SetInitialValue(&iref_f32(from)?).ok()?;
    anim.SetFinalValue(&iref_f32(to)?).ok()?;
    Some(anim)
}

/// Spring a visual's scale on both axes (scalar springs on Scale.X/Y;
/// a Vector2 spring would need an IReference<Vector2>, which
/// PropertyValue cannot create).
pub fn spring_scale(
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

pub fn fade(compositor: &Compositor, visual: &ContainerVisual, from: f32, to: f32, ms: i64) {
    if let Ok(anim) = compositor.CreateScalarKeyFrameAnimation() {
        let _ = anim.InsertKeyFrame(0.0, from);
        let _ = anim.InsertKeyFrame(1.0, to);
        let _ = anim.SetDuration(TimeSpan { Duration: ms * 10_000 });
        let _ = visual.StartAnimation(&HSTRING::from("Opacity"), &anim);
    }
}

/// Create a borderless composition window of `w`x`h` physical pixels
/// at (`x`, `y`), with the host backdrop enabled. `activate` controls
/// whether it may take focus (menu) or never does (pill).
pub fn create_glass_window(
    class_name: windows::core::PCWSTR,
    wnd_proc: unsafe extern "system" fn(
        windows::Win32::Foundation::HWND,
        u32,
        windows::Win32::Foundation::WPARAM,
        windows::Win32::Foundation::LPARAM,
    ) -> windows::Win32::Foundation::LRESULT,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    activate: bool,
) -> Option<windows::Win32::Foundation::HWND> {
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_HOSTBACKDROPBRUSH};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, RegisterClassW, WINDOW_EX_STYLE, WNDCLASSW, WS_POPUP,
    };
    thread_local! {
        static REGISTERED: RefCell<std::collections::HashSet<usize>> =
            RefCell::new(std::collections::HashSet::new());
    }
    let key = class_name.0 as usize;
    let registered = REGISTERED.with(|cell| {
        let mut set = cell.borrow_mut();
        if !set.contains(&key) {
            let wc = WNDCLASSW {
                style: Default::default(),
                lpfnWndProc: Some(wnd_proc),
                hInstance: Default::default(),
                lpszClassName: class_name,
                ..Default::default()
            };
            if unsafe { RegisterClassW(&wc) } != 0 {
                set.insert(key);
            }
        }
        set.contains(&key)
    });
    if !registered {
        return None;
    }
    const WS_EX_NOREDIRECTIONBITMAP: u32 = 0x0020_0000;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
    let ex = WS_EX_NOREDIRECTIONBITMAP
        | WS_EX_TOOLWINDOW
        | WS_EX_TOPMOST
        | if activate { 0 } else { WS_EX_NOACTIVATE };
    let hwnd = unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE(ex),
            class_name,
            windows::core::w!(""),
            WS_POPUP,
            x,
            y,
            w,
            h,
            None,
            None,
            None,
            None,
        )
        .ok()?
    };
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
    Some(hwnd)
}

/// Attach a visual tree to a window; the returned target must be kept
/// alive for as long as the window is shown.
pub fn attach(
    hwnd: windows::Win32::Foundation::HWND,
    compositor: &Compositor,
    root: &ContainerVisual,
) -> Option<windows::UI::Composition::Desktop::DesktopWindowTarget> {
    let interop: windows::Win32::System::WinRT::Composition::ICompositorDesktopInterop =
        compositor.cast().ok()?;
    let target = unsafe { interop.CreateDesktopWindowTarget(hwnd, false).ok()? };
    target.SetRoot(root).ok()?;
    Some(target)
}

/// Monitor work area and DPI scale at a screen point.
pub fn monitor_at(
    at: POINT,
) -> (windows::Win32::Foundation::RECT, f32) {
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    unsafe {
        let monitor = MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let work = if GetMonitorInfoW(monitor, &mut info).as_bool() {
            info.rcWork
        } else {
            windows::Win32::Foundation::RECT { left: 0, top: 0, right: 1920, bottom: 1080 }
        };
        let (mut dpi_x, mut dpi_y) = (96u32, 96u32);
        let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
        (work, dpi_x as f32 / 96.0)
    }
}

/// A reusable painted layer: one sprite visual, one drawing surface
/// that is resized rather than recreated when the size changes.
/// Repainting a settings page therefore allocates nothing after the
/// first paint, which is the point (Smooth's `Layer` does the same).
pub struct Layer {
    pub visual: SpriteVisual,
    brush: windows::UI::Composition::CompositionSurfaceBrush,
    surface: RefCell<Option<windows::UI::Composition::CompositionDrawingSurface>>,
    size: std::cell::Cell<(i32, i32)>,
}

impl Layer {
    pub fn new(compositor: &Compositor) -> Option<Layer> {
        let visual = compositor.CreateSpriteVisual().ok()?;
        let brush = compositor.CreateSurfaceBrush().ok()?;
        Some(Layer {
            visual,
            brush,
            surface: RefCell::new(None),
            size: std::cell::Cell::new((0, 0)),
        })
    }

    /// Paint `w`x`h` physical pixels. The draw closure receives the
    /// render target translated to the surface origin and cleared.
    pub fn paint(
        &self,
        w: f32,
        h: f32,
        draw: impl FnOnce(&ID2D1RenderTarget) -> Option<()>,
    ) -> Option<()> {
        HOST.with(|cell| {
            let slot = cell.borrow();
            let host = slot.as_ref()?;
            let px = (w.ceil().max(1.0) as i32, h.ceil().max(1.0) as i32);
            let mut surface_slot = self.surface.borrow_mut();
            if surface_slot.is_none() {
                let surface = host
                    .graphics
                    .CreateDrawingSurface(
                        Size { Width: px.0 as f32, Height: px.1 as f32 },
                        DirectXPixelFormat::B8G8R8A8UIntNormalized,
                        DirectXAlphaMode::Premultiplied,
                    )
                    .ok()?;
                self.brush.SetSurface(&surface).ok()?;
                self.brush
                    .SetStretch(windows::UI::Composition::CompositionStretch::None)
                    .ok()?;
                self.brush.SetHorizontalAlignmentRatio(0.0).ok()?;
                self.brush.SetVerticalAlignmentRatio(0.0).ok()?;
                self.visual.SetBrush(&self.brush).ok()?;
                *surface_slot = Some(surface);
                self.size.set(px);
            }
            let surface = surface_slot.as_ref().unwrap();
            let interop: ICompositionDrawingSurfaceInterop = surface.cast().ok()?;
            if self.size.get() != px {
                unsafe {
                    interop
                        .Resize(windows::Win32::Foundation::SIZE { cx: px.0, cy: px.1 })
                        .ok()?;
                }
                self.size.set(px);
            }
            self.visual
                .SetSize(Vector2 { X: px.0 as f32, Y: px.1 as f32 })
                .ok()?;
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
            drawn
        })
    }
}
