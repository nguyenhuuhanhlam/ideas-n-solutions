//! Core library for the clipboard tool.
//!
//! Design locked in discussion (2026-11-03):
//! - Tray-resident on Windows, plain text only, no highlight (for now).
//!   Images are read only to scan them for QR codes (see below);
//!   they are never stored and never written back.
//! - Clipboard text is NEVER written to disk. Only the current text and
//!   the hash of the last self-written result live in RAM, and both are
//!   gone when the app exits / the machine shuts down. A copied image
//!   likewise lives in RAM only, for the duration of one QR decode.
//! - The only file that may persist is the *settings* file (which modules
//!   are on, their order, their parameters). It never contains clipboard text.
//! - Modules are decoupled Rust modules behind one trait. They run
//!   automatically on every copy, in the order set in settings, and the
//!   final result is written back to the clipboard at most once.
//! - A module must be pure, fast and local. No network in the
//!   auto-overwrite pipeline: a slow module makes the user paste the
//!   original text before the overwrite lands.
//! - The translator is a second kind of module, a *notifier*, not a
//!   transformer: it reads the copied text, looks it up in an offline
//!   dictionary, and shows the gloss in a tray balloon. It never
//!   writes the clipboard, so the English word the user copied is
//!   never lost. It is therefore outside the `TextModule` registry
//!   and outside the overwrite pipeline.
//! - The QR scanner is the same kind of notifier, for images instead
//!   of text: when a copied image holds a QR code, it shows the
//!   decoded link in a tray balloon (with qr-snip's security
//!   screening: warnings for HTTP / lookalike / shortener links,
//!   a block for `javascript:` / `data:` links). The link is never
//!   opened automatically and the image is never overwritten: only
//!   a click on the balloon copies the link. An image without a QR
//!   code shows nothing.

pub mod config;
pub mod modules;
pub mod pipeline;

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

pub mod textbox;
