//! Cursor output. On Windows: SetCursorPos + SendInput via the `windows`
//! crate, mapped onto the virtual screen (all monitors). Elsewhere (and
//! with --dry-run) it only reports positions, so the pipeline can be tested
//! without moving a real cursor.

pub struct Mouse {
    dry_run: bool,
    /// Virtual-screen bounds: (left, top, width, height).
    bounds: (i32, i32, i32, i32),
}

impl Mouse {
    pub fn new(dry_run: bool) -> Mouse {
        Mouse {
            dry_run,
            bounds: virtual_screen_bounds(),
        }
    }

    pub fn screen_size(&self) -> (i32, i32) {
        (self.bounds.2, self.bounds.3)
    }

    /// Move to a position in virtual-screen coordinates (0,0 = top-left of
    /// the bounding box of all monitors).
    pub fn move_to(&self, x: f32, y: f32) {
        if self.dry_run {
            return;
        }
        set_cursor_pos(
            self.bounds.0 + x.round() as i32,
            self.bounds.1 + y.round() as i32,
        );
    }

    pub fn click_at(&self, x: f32, y: f32) {
        if self.dry_run {
            return;
        }
        self.move_to(x, y);
        send_left_click();
    }
}

#[cfg(windows)]
fn virtual_screen_bounds() -> (i32, i32, i32, i32) {
    use windows::Win32::UI::HiDpi::{
        SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    };
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN),
            GetSystemMetrics(SM_CYVIRTUALSCREEN),
        )
    }
}

#[cfg(not(windows))]
fn virtual_screen_bounds() -> (i32, i32, i32, i32) {
    (0, 0, 1920, 1080)
}

#[cfg(windows)]
fn set_cursor_pos(x: i32, y: i32) {
    use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;
    unsafe {
        let _ = SetCursorPos(x, y);
    }
}

#[cfg(not(windows))]
fn set_cursor_pos(_x: i32, _y: i32) {}

#[cfg(windows)]
fn send_left_click() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
        MOUSEINPUT,
    };
    let make = |flags| INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [make(MOUSEEVENTF_LEFTDOWN), make(MOUSEEVENTF_LEFTUP)];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(windows))]
fn send_left_click() {}

/// F8 toggles pause (edge-triggered). Windows only; elsewhere always false.
pub struct PauseKey {
    was_down: bool,
}

impl PauseKey {
    pub fn new() -> PauseKey {
        PauseKey { was_down: false }
    }

    pub fn toggled(&mut self) -> bool {
        let down = f8_down();
        let edge = down && !self.was_down;
        self.was_down = down;
        edge
    }
}

#[cfg(windows)]
fn f8_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_F8};
    unsafe { GetAsyncKeyState(VK_F8.0 as i32) as u16 & 0x8000 != 0 }
}

#[cfg(not(windows))]
fn f8_down() -> bool {
    false
}
