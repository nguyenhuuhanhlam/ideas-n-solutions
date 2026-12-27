# clipboard-tool

Windows tray clipboard tool, in Rust, with two notifiers: copy a word
or short phrase and its translation appears in a glass pill; copy an
image holding a QR code and the decoded link is suggested in a pill
(never opened automatically). Nothing is ever overwritten: the
clipboard is only written when you click a QR pill to copy its link.

The earlier text-transform pipeline (link detector, fbclid stripper,
query stripper) was removed on 2026-12-27. Old `config.json` files
still load; those fields are ignored and dropped on the next save.

## Spec

- Resident tray app, one user session. Not a Windows Service (a
  service in session 0 cannot see the desktop clipboard).
- No clipboard storage at all: no file, no database. Clipboard text
  and images live in RAM only, for one lookup/decode, and are gone
  on exit. The hash of the last text we wrote is kept in RAM so our
  own writes never re-trigger the translator.
- The only file that may persist is `config.json` (settings:
  `auto_run`, `translator`, `qr_scanner`). It never contains
  clipboard text.
- Everything is local and offline: no network anywhere.
- Stale results are discarded by sequence number, so a slow lookup
  for an older copy never pops up over a newer one.

## Translator

- On every copy, the text is attempted only when it looks like one
  English word or a short phrase: by default 1–3 words, at most 40
  chars, ASCII letters / spaces / hyphens / apostrophes only. Links,
  sentences, code, numbers and Vietnamese text are ignored silently.
- On a dictionary hit the pill shows the copied word and the
  Vietnamese gloss. Clicking it just dismisses it; the clipboard is
  left untouched, so the English word is never lost. On a miss it
  shows nothing.
- Lookup is exact-match first, in a hash map built once from
  `assets/dictionary.tsv` (one entry per line:
  `english<TAB>vietnamese gloss`), embedded into the binary at
  compile time. For a single word with no exact hit, a lemma
  fallback tries plural, -ed and -ing suffix rules plus a small
  irregular table, and takes the first candidate that is actually a
  dictionary key, so a wrong guess can never invent a gloss.
  Phrases keep exact match only.
- The dictionary holds 16,092 English words and short phrases from
  English Wiktionary via kaikki.org (dump 2026-10-01, filtered
  2026-11-03, keeping only entries with a Vietnamese translation the
  app can trigger). Meanings are kept in Wiktionary sense order
  (main sense first) up to 240 chars. Dictionary data: Wiktionary,
  CC-BY-SA 4.0, via kaikki.org.

## QR scanner

Design borrowed from [qr-snip](https://github.com/IsaacJoel06/qr-snip)
(MIT): scan QR codes fully offline, links never opened
automatically, with a security screening step before any link is
offered.

- On every copy that holds **no text but a DIB image** (`CF_DIB` /
  `CF_DIBV5`, as offered by Print Screen, Snipping Tool and
  browsers), the image is decoded on a worker thread with `rqrr`
  (pure Rust, no network, no system library). Decoding is
  multi-pass: quiet-zone pad, inverted, Otsu binarized, upscale for
  small codes, downscale for large ones. Images over the configured
  max side (default 4000px) are skipped.
- On a QR hit the pill shows the decoded content: a link as
  `QR: <domain>` with the URL as the body, plain text (Wi-Fi,
  vCard, ...) as `QR code` with the text as the body. On a miss it
  shows nothing, so screenshots without a QR code never pop up.
- Security screening, ported from qr-snip's `inspectDecodedText`:
  `javascript:` / `data:` / `vbscript:` / `file:` links are blocked
  (the pill says so, never offered as a link); `http://` links,
  punycode / lookalike domains and known shorteners (`bit.ly`,
  `tinyurl.com`, `t.co`, ...) get a `Caution:` prefix. A bare domain
  such as `example.com` is treated as an `https://` link.
- The link is **never opened automatically** and the copied image
  is **never overwritten**. Clicking the pill copies the suggested
  link (or the raw text for a blocked / non-link QR) to the
  clipboard — that explicit click is the only write, and it is
  hash-guarded so it never loops. Turn `qr_scanner.copy_on_click`
  off and the pill is informational only.
- A copy that holds both text and an image takes the text path;
  the QR scan only runs when there is no text. `CF_BITMAP`-only
  clipboard content is not read; PNG-format clipboard data is not
  decoded yet.

Test it: `tests/fixtures/qr-url.png` is a QR code for
`https://example.com/test?x=1` — open it, copy the image, and the
pill should offer that link. The same QR is embedded as raw
grayscale in `tests/fixtures/qr-url.gray` for `cargo test`.

## Build on Windows

```powershell
cargo build --release
.\target\release\clipboard-tool.exe
# optional: .\target\release\clipboard-tool.exe .\config.json
```

## Notifications (glass pill)

Translator glosses and QR suggestions appear as a glass pill at the
bottom centre of the screen: it never takes focus, springs in,
dismisses itself after a few seconds (hovering pauses that), and
clicking a QR pill copies the suggested link. If the composition
stack is unavailable it falls back to the classic tray balloon.

## Settings (glass panel)

Settings opens as a floating glass panel with three pages (General,
Translator, QR Scanner): nav on the left, rows of cards on the
right, every change applies and saves immediately (no
Save/Cancel). Hover, focus, and scrolling are compositor visuals,
so they repaint nothing; a change repaints only the page body
surface, which is reused. Closing the panel destroys its surfaces.
Text fields edit inline: caret, selection, clipboard, and IME
composition shown underlined; Enter commits with validation, Esc
reverts. If the composition stack is unavailable it falls back to
the classic Win32 settings window (same three tabs, Save/Cancel).

## Tray menu (glass)

Right-clicking the tray icon opens a small floating island of glass
instead of the classic popup menu, in the style of
[fursonek/smooth](https://github.com/fursonek/smooth) (learned, not
copied): a borderless window drawn entirely by
Windows.UI.Composition — live backdrop blur, a tint that follows
the system dark/light theme and accent colour, square corners, a
1px rim, a soft shadow, and DirectWrite text. Opening overshoots
slightly on a spring, closing never bounces, and the selection
ring springs between rows; when Windows animations are off,
everything simply appears. If the composition stack cannot be
created, the classic popup menu is used instead, so the tray menu
never just fails to appear. Developer demos:
`CLIPTOOL_MENU_DEMO=1`, `CLIPTOOL_PILL_DEMO=1`,
`CLIPTOOL_SETTINGS_DEMO=1` open each surface once at startup.

## Develop / test on Linux

The tray and clipboard listener are `cfg(windows)` only, so a Linux
build runs the translator in demo mode: it reads lines from stdin
and prints the pill text. This is how the core is tested without a
Windows machine.

```sh
cargo test
echo 'machine learning' | cargo run
```

## Layout

- `src/lib.rs` — crate root, design notes
- `src/config.rs` — settings only, never clipboard text
- `src/translator.rs` — translator notifier (dictionary data in
  `assets/dictionary.tsv`)
- `src/qr_scanner.rs` — QR scanner notifier (rqrr decode, DIB
  parsing, qr-snip security screening); fixture in
  `tests/fixtures/qr-url.gray` (+ `qr-url.png` for a manual check)
- `src/textbox.rs` — single-line text field model for settings
- `src/win.rs` — Windows-only hidden window, tray, clipboard listener
- `src/glass.rs` — shared glass stack (compositor, palette, springs)
- `src/glass_menu.rs` — glass tray menu
- `src/pill.rs` — glass notification pill
- `src/settings_glass.rs` — glass settings panel
- `src/settings_ui.rs` — classic Win32 settings window (fallback)
- `src/main.rs` — entry point, config loading
- `build.rs`, `clipboard-tool.rc`, `clipboard-tool.manifest` —
  embed the Common Controls v6 manifest (build-time only)

Autostart and single-instance (named mutex) are not implemented
yet. DPI awareness is deliberately not declared in the manifest:
the classic dialog uses fixed pixel coordinates, and declaring it
would shrink the dialog on high-DPI displays.
