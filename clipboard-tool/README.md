# clipboard-tool

Windows tray clipboard tool, in Rust. Text modules run on every copy;
a copied image is scanned for a QR code and, on a hit, the decoded
link is suggested in a tray balloon (never opened automatically).

## Locked spec (2026-11-03 discussion)

- Resident tray app, one user session. Not a Windows Service (a service
  in session 0 cannot see the desktop clipboard).
- Plain text pipeline. Highlight / system-wide selection is explicitly
  out of scope for now. Images are read only to scan them for QR
  codes (see below); they are never stored, never transformed and
  never written back to the clipboard by the app itself.
- No clipboard storage at all: no file, no database. The current text
  and the hash of the last self-written result live in RAM only and
  are gone on exit / shutdown. A copied image likewise lives in RAM
  only, for the duration of one QR decode.
- The only file that may persist is `config.json` (settings). It
  never contains clipboard text.
- Modules are decoupled Rust modules behind one trait. They run
  automatically on every copy, in settings order, and the final
  result is written back to the clipboard at most once.
- Modules must be pure, fast and local. No network in the
  auto-overwrite pipeline.

## Pipeline (modules 1, 2 and 3)

1. `link_detector`: if the whole trimmed text is a single web address,
   normalise it. `http` / `https` only. Scheme-less `www.example.com`
   and `example.com` are normalised to `https://...`. Trailing
   sentence punctuation is stripped, balanced parentheses are kept.
   Non-links pass through unchanged. Syntax only, no DNS / fetch.
2. `fbclid_stripper`: if the (now normalised) URL is `http` / `https`,
   remove the exact `fbclid` query parameter and keep every other
   parameter, in order, with its original encoding, plus the fragment.
   If there is no `fbclid`, the text passes through unchanged.
3. `query_stripper`: if the URL's host is on the configured list
   (default: `shopee.vn`), remove the entire query string, including
   the `?` itself. Other hosts are left untouched, so links that need
   their query (e.g. YouTube `watch?v=...`) are not broken.

Example: `www.example.com/bai-viet?a=1&fbclid=XYZ&b=2`
becomes `https://www.example.com/bai-viet?a=1&b=2`.

Example: `https://shopee.vn/product/110272203/27608833519?sp_atk=abc`
becomes `https://shopee.vn/product/110272203/27608833519`.

## Translator (skeleton, notifier only)

`translator` is a second kind of module: a notifier, not a
transformer. It is deliberately outside the `TextModule` registry
and outside the overwrite pipeline.

- On every copy it reads the *original* text (not pipeline output).
- It only attempts a lookup when the text looks like one English
  word or a short phrase: 1–3 words, at most 40 chars, ASCII
  letters / spaces / hyphens / apostrophes only. Links, sentences,
  code, numbers and Vietnamese text are ignored silently.
- On a dictionary hit it shows a tray balloon: the copied word as
  the title, the Vietnamese gloss as the body. Clicking the balloon
  does nothing and the clipboard is left untouched, so the English
  word is never lost. On a miss it shows nothing.
- Lookup is exact-match first, in a
  hash map built once from `assets/dictionary.tsv` (one entry per
  line: `english<TAB>vietnamese gloss`), embedded into the binary at
  compile time, so there is no runtime file to ship and no network.
  For a single word with no exact hit, a lemma fallback tries plural,
  -ed and -ing suffix rules plus a small irregular table, and takes
  the first candidate that is actually a dictionary key, so a wrong
  guess can never invent a gloss. Phrases keep exact match only.
  A balloon that is still on screen is replaced immediately: the old
  balloon is dismissed first, then the new one is shown.

The dictionary is the full filtered dataset: 16,092 English words and
short phrases from English Wiktionary via kaikki.org (dump 2026-10-01,
filtered 2026-11-03 from 11,121,531 dump lines, keeping only entries
with a Vietnamese translation that the app can trigger). Meanings are
kept in Wiktionary sense order (main sense first) up to the 240-char
balloon limit, so `hello` opens with `xin chào` and `time` with `thời
gian`. Dictionary data: Wiktionary, CC-BY-SA 4.0, via kaikki.org.
Settings: `translator.enabled` in `config.json`, plus the
"Show translation balloon" checkbox in the Settings window.

Loop protection: the hash of the last text we wrote is kept in RAM;
a clipboard update matching it is ignored, so the pipeline never
re-processes its own output. Stale results are discarded by sequence
number, so a slow pipeline run cannot overwrite a newer copy.

## QR scanner (notifier only)

`qr_scanner` is a second notifier like the translator, but for
images instead of text. Design borrowed from
[qr-snip](https://github.com/IsaacJoel06/qr-snip) (MIT) — a browser
extension that scans QR codes on screen / in images with bundled
jsQR, fully offline, links never opened automatically, with a
security screening step before any link is offered.

- On every copy that holds **no text but a DIB image** (`CF_DIB` /
  `CF_DIBV5`, as offered by Print Screen, Snipping Tool and browsers),
  the image is decoded on a worker thread with `rqrr` (pure Rust,
  the jsQR equivalent — no network, no system library). Decoding is
  multi-pass, mirroring qr-snip: quiet-zone pad, inverted, Otsu
  binarized, upscale for small codes, downscale for large ones.
  Images over the configured max side (default 4000px) are skipped.
- On a QR hit it shows a tray balloon with the decoded content:
  a link as `QR: <domain>` with the URL as the body, plain text
  (Wi-Fi, vCard, ...) as `QR code` with the text as the body.
  On a miss it shows nothing, so screenshots without a QR code
  never pop up.
- Security screening, ported from qr-snip's `inspectDecodedText`:
  `javascript:` / `data:` / `vbscript:` / `file:` links are blocked
  (balloon says so, never offered as a link); `http://` links,
  punycode / lookalike domains and known shorteners (`bit.ly`,
  `tinyurl.com`, `t.co`, ...) get a `Caution:` prefix in the
  balloon. One extension over qr-snip: a bare domain such as
  `example.com` is treated as an `https://` link, matching this
  app's own link detector.
- The link is **never opened automatically** and the copied image
  is **never overwritten**. Clicking the balloon copies the
  suggested link (or the raw text for a blocked / non-link QR) to
  the clipboard — that explicit click is the only write, and it is
  hash-guarded like a pipeline write, so it never loops. Turn
  `qr_scanner.copy_on_click` off and the balloon is informational
  only.
- A copy that holds both text and an image takes the text path;
  the QR scan only runs when there is no text. `CF_BITMAP`-only
  clipboard content is not read (no DIB to parse); PNG-format
  clipboard data is not decoded yet.

Test it: `tests/fixtures/qr-url.png` is a QR code for
`https://example.com/test?x=1` — open it, copy the image, and the
balloon should offer that link. The same QR is embedded as raw
grayscale in `tests/fixtures/qr-url.gray` for `cargo test`.

## Build on Windows

```powershell
cargo build --release
.\target\release\clipboard-tool.exe
# optional: .\target\release\clipboard-tool.exe .\config.json
```

## Notifications (glass pill)

Translator glosses and QR suggestions appear as a glass pill at the
bottom centre of the screen instead of a tray balloon: it never takes
focus, springs in, dismisses itself after a few seconds (hovering
pauses that), and clicking a QR pill copies the suggested link,
exactly as a balloon click did. If the composition stack is
unavailable it falls back to the classic balloon.

## Settings (glass panel)

Settings opens as a floating glass panel: nav on the left, rows of
cards on the right, every change applies and saves immediately (no
Save/Cancel). Hover, focus, and scrolling are compositor visuals, so
they repaint nothing; a change repaints only the page body surface,
which is reused. Closing the panel destroys its surfaces. Text
fields edit inline: caret, selection, clipboard, and IME composition
shown underlined; Enter commits with validation, Esc reverts. If the
composition stack is unavailable it falls back to the classic Win32
settings window.

## Tray menu (glass)

Right-clicking the tray icon opens a small floating island of glass
instead of the classic popup menu, in the style of
[fursonek/smooth](https://github.com/fursonek/smooth) (learned, not
copied): a borderless window drawn entirely by
Windows.UI.Composition - live backdrop blur, a tint that follows the
system dark/light theme and accent colour, a 1px rim, a soft shadow
that follows the corner radius, and DirectWrite text. Opening
overshoots slightly on a spring, closing never bounces, and the
selection ring springs between rows; when Windows animations are
off, everything simply appears. If the composition stack cannot be
created, the classic popup menu is used instead, so the tray menu
never just fails to appear. Developer demo: `CLIPTOOL_MENU_DEMO=1`
opens the menu once at startup at the cursor position.

## Settings window

Right-click the tray icon and choose Settings (or double-click the
tray icon). The settings window is a native Win32 window on the same
thread as the tray, so it needs no GPU / extra UI runtime, clipboard
handling keeps running while it is open, and only one settings window
can be open at a time (a second click brings the open one forward).

It edits: auto-run, overwrite-clipboard, max chars, each module's
enabled flag and order (↑ / ↓), and each module's own parameters
(link detector: missing scheme / localhost / IP / default scheme /
max length; fbclid stripper: strip list / case-insensitive), plus
the translator balloon toggle on the Save row, and the QR scanner
tab (scan on/off, max image side, click-to-copy on/off).
Unknown modules show their params as raw JSON.

Save writes `config.json` (settings only, never clipboard text) and
the core reloads it immediately, without a restart. Closing the
window without saving discards the changes. Editing `config.json`
by hand still works: copy `config.example.json` to `config.json`
next to the exe (or pass its path as the first argument). Adding a
new Rust module still needs a rebuild; changing settings does not.

Autostart and single-instance (named mutex) are not implemented yet.

The dialog's flat, modern look comes from the Common Controls v6
visual styles enabled by the manifest embedded at build time
(`build.rs` + `clipboard-tool.rc` + `clipboard-tool.manifest`, via
the build-time-only `embed-resource` crate) plus the Segoe UI 9pt
font applied to every control. No runtime library is involved and
the exe stays a single file. The manifest is embedded only when
building on Windows with a resource compiler (`rc.exe` from the
Windows SDK); without one the build still succeeds and the dialog
falls back to classic controls. DPI awareness is deliberately not
declared in the manifest: the layout uses fixed pixel coordinates,
and declaring it would shrink the dialog on high-DPI displays.

## Develop / test on Linux

The tray and clipboard listener are `cfg(windows)` only, so a Linux
build runs the pipeline in demo mode instead: it reads lines from
stdin and prints `input -> output`. This is how the core is tested
without a Windows machine.

```sh
cargo test
echo 'www.example.com/?fbclid=XYZ' | cargo run
```

## Layout

- `src/lib.rs` — crate root, design notes
- `src/config.rs` — settings only, never clipboard text
- `src/pipeline.rs` — ordered run, error = keep original
- `src/modules/mod.rs` — the `TextModule` trait and registry
- `src/modules/link_detector.rs` — module 1
- `src/modules/fbclid_stripper.rs` — module 2
- `src/modules/query_stripper.rs` — module 3
- `src/modules/translator.rs` — translator notifier (dictionary data
  lives separately in `assets/dictionary.tsv`)
- `src/modules/qr_scanner.rs` — QR scanner notifier (rqrr decode,
  DIB parsing, qr-snip security screening); test fixture in
  `tests/fixtures/qr-url.gray` (+ `qr-url.png` for a manual check)
- `src/win.rs` — Windows-only hidden window, tray, clipboard listener
- `src/glass_menu.rs` — Windows-only glass tray menu (Windows.UI.Composition)
- `src/settings_ui.rs` — Windows-only native Win32 settings window
- `src/main.rs` — entry point, config loading
- `build.rs`, `clipboard-tool.rc`, `clipboard-tool.manifest` —
  embed the Common Controls v6 manifest (build-time only)
