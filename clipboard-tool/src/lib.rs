//! Clipboard Tool: a Windows tray app with two notifiers.
//!
//! - Copy a word or short phrase: the translator looks it up in an
//!   offline dictionary and shows the gloss in a glass pill. The
//!   clipboard is never written by it, so the copied text is never
//!   lost. A miss shows nothing.
//! - Copy an image holding a QR code: the scanner decodes it from
//!   RAM and suggests the link in a pill (with security screening:
//!   warnings for HTTP / lookalike / shortener links, a block for
//!   `javascript:` / `data:` links). The link is never opened
//!   automatically and the image is never overwritten; only a click
//!   on the pill copies the link. An image without a QR code shows
//!   nothing.
//!
//! Clipboard content is never written to disk. The only persisted
//! file is the settings file, which never contains clipboard text.
//! The earlier text-transform pipeline (link detector, fbclid and
//! query strippers) was removed on 2026-12-27; old config files
//! still load, with those fields ignored.

pub mod config;
pub mod qr_scanner;
pub mod textbox;
pub mod translator;

#[cfg(windows)]
pub mod glass;
#[cfg(windows)]
pub mod glass_menu;
#[cfg(windows)]
pub mod pill;
#[cfg(windows)]
pub mod settings_glass;
#[cfg(windows)]
pub mod settings_ui;
#[cfg(windows)]
pub mod win;
