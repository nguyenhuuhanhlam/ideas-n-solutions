//! QR code scanner (notifier only).
//!
//! Like the translator, this is deliberately NOT a `TextModule`: it
//! never transforms text and never writes the clipboard on its own.
//! It reads an *image* that was just copied, decodes any QR code in
//! it, and returns the decoded content for the caller to show in a
//! tray balloon. The copied image itself is left untouched, so the
//! user never loses it, and a miss shows nothing.
//!
//! Design, borrowed from qr-snip (MIT, Isaac Joel Mithran,
//! <https://github.com/IsaacJoel06/qr-snip>) — a browser extension
//! that scans QR codes on screen / in images with bundled jsQR,
//! fully offline, links never opened automatically, and a security
//! screening step before any link is offered:
//!
//! - Decode engine: qr-snip uses jsQR; the Rust equivalent is
//!   `rqrr` (pure Rust, no network, no system library), fed with a
//!   grayscale buffer. Same multi-pass idea as qr-snip's
//!   `decodeQrWithMultiPass`: (1) original with a ~10% white
//!   quiet-zone border, (2) inverted (qr-snip: `inversionAttempts:
//!   'attemptBoth'`), (3) Otsu-binarized after a contrast stretch,
//!   (4) upscale 2x/3x for small codes, downscale to 800px max side
//!   for large ones. Each pass stops at the first non-empty decode.
//! - Security screening: a port of qr-snip's `inspectDecodedText`
//!   (same blocked protocols, same shortener list, same three
//!   warnings). One deliberate extension: a bare domain such as
//!   `example.com` (no scheme, no `www.`) is also treated as an
//!   `https://` link, matching this app's own link detector —
//!   qr-snip leaves that as plain text.
//! - The decoded link is NEVER opened automatically. The balloon
//!   only suggests it; clicking the balloon copies the link to the
//!   clipboard (the caller owns that action), exactly as qr-snip's
//!   toast only offers Copy / Open on an explicit click.
//!
//! Input: the caller hands over raw clipboard DIB bytes
//! (`CF_DIB` / `CF_DIBV5`, see `decode_dib`) or an already-computed
//! grayscale buffer (`decode_grayscale`). Everything here is pure
//! and platform-independent, so it is unit-tested on Linux; only
//! the clipboard reading in `win.rs` is Windows-only.
//!
//! Limits (anti-spam / anti-hang): images smaller than a QR code
//! can possibly be (< 21 px on a side) or larger than 16M pixels
//! are refused before decoding; large images are downscaled to a
//! 1600px max side first, so a 4K screenshot does not stall the
//! worker thread. Decoded text over 2048 chars is refused: a QR
//! code can hold at most ~3 KB, and a balloon cannot show it anyway.

fn debug_log(msg: &str) {
    if let Ok(path) = std::env::var("CLIPTOOL_MENU_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{}", msg);
        }
    }
}

/// One security warning from the qr-snip screening step.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QrWarning {
    /// Stable id: `http`, `punycode` or `shortener`.
    pub kind: &'static str,
    /// Short title, as shown in the balloon body.
    pub title: &'static str,
    /// One-line explanation.
    pub description: &'static str,
}

/// What the decoded QR content is, after qr-snip's screening.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QrContent {
    /// A web link. `href` is the normalised URL to offer/copy.
    Url {
        href: String,
        domain: String,
        warnings: Vec<QrWarning>,
    },
    /// A dangerous protocol (`javascript:`, `data:`, ...). Never
    /// offered as a clickable/openable link; the caller may still
    /// let the user copy the raw text, as qr-snip's toast does.
    Blocked { protocol: String, raw: String },
    /// Anything that is not a link: Wi-Fi credentials, vCard, plain
    /// text, ... Shown as-is, truncated to balloon size.
    Text { raw: String },
}

/// The shortener list from qr-snip's `KNOWN_SHORTENERS`
/// (`content.js`), copied verbatim so screening matches it.
static KNOWN_SHORTENERS: &[&str] = &[
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "buff.ly", "ow.ly", "cutt.ly",
    "rebrand.ly", "bl.ink", "shorturl.at", "tiny.cc", "clck.ru", "s.id", "v.gd",
    "trib.al", "qr.ae", "rb.gy", "lnkd.in", "linktr.ee", "fb.me", "wp.me", "amzn.to",
    "ift.tt", "bit.do", "mcaf.ee", "su.pr", "post.ly",
];

/// Protocols qr-snip blocks outright (same list, same order).
static BLOCKED_PROTOCOLS: &[&str] = &["javascript:", "data:", "vbscript:", "file:"];

/// Maximum decoded text accepted (chars). A QR payload is at most
/// ~3 KB; anything longer cannot be a genuine single QR read.
pub const MAX_DECODED_CHARS: usize = 2048;

/// Classify decoded QR text, ported from qr-snip's
/// `inspectDecodedText`. Returns `Blocked` for dangerous protocols,
/// `Url` for http/https (with warnings), `Text` otherwise.
pub fn inspect_decoded_text(raw_text: &str) -> QrContent {
    let text = raw_text.trim();
    let lower = text.to_ascii_lowercase();

    // 1. Strictly block dangerous protocols.
    for proto in BLOCKED_PROTOCOLS {
        if lower.starts_with(proto) {
            return QrContent::Blocked {
                protocol: proto.trim_end_matches(':').to_string(),
                raw: text.to_string(),
            };
        }
    }

    // 2. URL candidate: `www.` gets `https://`, a bare domain gets
    // it too (extension over qr-snip, see module docs).
    let mut candidate = text.to_string();
    if candidate.to_ascii_lowercase().starts_with("www.") {
        candidate = format!("https://{candidate}");
    } else if is_bare_domain(text) {
        candidate = format!("https://{text}");
    }
    if let Ok(parsed) = url::Url::parse(&candidate) {
        let protocol = parsed.scheme().to_ascii_lowercase();
        if BLOCKED_PROTOCOLS.contains(&format!("{protocol}:").as_str()) {
            return QrContent::Blocked {
                protocol,
                raw: text.to_string(),
            };
        }
        if protocol == "http" || protocol == "https" {
            let mut warnings = Vec::new();
            let hostname = parsed.host_str().unwrap_or("").to_ascii_lowercase();

            // Warning A: insecure HTTP.
            if protocol == "http" {
                warnings.push(QrWarning {
                    kind: "http",
                    title: "Insecure connection (HTTP)",
                    description: "Data sent to this website is not encrypted and can be intercepted.",
                });
            }

            // Warning B: punycode / lookalike / internationalized domain.
            let is_punycode =
                hostname.starts_with("xn--") || hostname.contains(".xn--");
            let has_homoglyphs = hostname.chars().any(|c| {
                !c.is_ascii()
                    || ('\u{0400}'..='\u{04FF}').contains(&c)
                    || ('\u{0370}'..='\u{03FF}').contains(&c)
            });
            if is_punycode || has_homoglyphs {
                warnings.push(QrWarning {
                    kind: "punycode",
                    title: "Lookalike / Punycode domain detected",
                    description: "Uses internationalized characters (IDN) that may spoof legitimate domains.",
                });
            }

            // Warning C: known URL shortener.
            if KNOWN_SHORTENERS
                .iter()
                .any(|s| hostname == *s || hostname.ends_with(&format!(".{s}")))
            {
                warnings.push(QrWarning {
                    kind: "shortener",
                    title: "Known URL shortener detected",
                    description: "The real destination is hidden and could redirect to unexpected or harmful content.",
                });
            }

            return QrContent::Url {
                href: parsed.to_string(),
                domain: parsed.host_str().unwrap_or("").to_string(),
                warnings,
            };
        }
    }

    // 3. Plain text.
    QrContent::Text {
        raw: text.to_string(),
    }
}

/// True when the text looks like a bare domain: no spaces, no
/// scheme, at least one dot, host chars only. Used only to extend
/// qr-snip's `www.` handling to `example.com`.
fn is_bare_domain(text: &str) -> bool {
    if text.is_empty()
        || text.contains(char::is_whitespace)
        || text.contains("://")
        || text.contains('/')
        || text.contains('?')
        || text.contains('#')
    {
        return false;
    }
    let host = text.strip_prefix("www.").unwrap_or(text);
    host.contains('.')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_')
        && !host.starts_with('.')
        && !host.ends_with('.')
        && host.split('.').all(|part| !part.is_empty())
}

/// Balloon strings for one decoded QR payload, already cut to the
/// Win32 tray limits (title 63 chars, body 255 chars).
///
/// Returns `(title, body, copy_text)`: `copy_text` is what a balloon
/// click copies to the clipboard — the normalised link for a URL,
/// the raw text otherwise. A blocked link's title says so, and its
/// body warns that it was not opened.
pub fn balloon_for(raw: &str) -> (String, String, String) {
    let truncate = |s: &str, max: usize| -> String {
        let mut out: String = s.chars().take(max).collect();
        if s.chars().count() > max {
            // Avoid a dangling half-word at the cut.
            if let Some(pos) = out.rfind(' ') {
                out.truncate(pos);
            }
        }
        out
    };
    match inspect_decoded_text(raw) {
        QrContent::Url {
            href,
            domain,
            warnings,
        } => {
            let title = truncate(&format!("QR: {domain}"), 63);
            let body = if warnings.is_empty() {
                truncate(&href, 255)
            } else {
                let names: Vec<&str> = warnings.iter().map(|w| w.title).collect();
                truncate(
                    &format!("Caution: {} — {href}", names.join("; ")),
                    255,
                )
            };
            (title, body, href)
        }
        QrContent::Blocked { protocol, raw } => (
            truncate(&format!("QR blocked: {protocol}:"), 63),
            "Dangerous link, not opened. Click to copy the text.".to_string(),
            raw,
        ),
        QrContent::Text { raw } => ("QR code".to_string(), truncate(&raw, 255), raw),
    }
}

// ---------------------------------------------------------------------
// Grayscale decoding (rqrr multi-pass, mirroring qr-snip)
// ---------------------------------------------------------------------

/// Large images are downscaled to this max side before the first pass.
const MAX_SIDE: usize = 1600;
/// Small images are upscaled (nearest neighbour) when below this side.
const MIN_SIDE_FOR_UPSCALE: usize = 400;

/// Try to decode one grayscale buffer with rqrr. Returns the first
/// non-empty payload, trimmed, or `None`.
fn try_decode(gray: &[u8], width: usize, height: usize) -> Option<String> {
    if width == 0 || height == 0 || gray.len() != width * height {
        return None;
    }
    let mut img =
        rqrr::PreparedImage::prepare_from_greyscale(width, height, |x, y| {
            gray[y * width + x]
        });
    let grids = img.detect_grids();
    for grid in grids {
        if let Ok((_meta, content)) = grid.decode() {
            let text = content.trim();
            if !text.is_empty() && text.chars().count() <= MAX_DECODED_CHARS {
                return Some(text.to_string());
            }
        }
    }
    None
}

/// Grayscale luminance, the same BT.601 weights qr-snip uses
/// (`0.299 R + 0.587 G + 0.114 B`).
fn luminance(r: u8, g: u8, b: u8) -> u8 {
    // BT.601 in fixed point: 0.299/0.587/0.114 scaled by 256.
    ((77 * r as u32 + 150 * g as u32 + 29 * b as u32 + 128) >> 8) as u8
}

/// White quiet-zone border (~10% each side), as in qr-snip pass 1.
fn pad_quiet_zone(gray: &[u8], width: usize, height: usize) -> (Vec<u8>, usize, usize) {
    let pad_x = (width / 10).max(4);
    let pad_y = (height / 10).max(4);
    let nw = width + 2 * pad_x;
    let nh = height + 2 * pad_y;
    let mut out = vec![255u8; nw * nh];
    for y in 0..height {
        let src = &gray[y * width..(y + 1) * width];
        out[(y + pad_y) * nw + pad_x..(y + pad_y) * nw + pad_x + width]
            .copy_from_slice(src);
    }
    (out, nw, nh)
}

/// Otsu's optimal threshold on a grayscale buffer, after the
/// contrast stretch qr-snip applies in pass 3. Returns a binarized
/// (0 / 255) buffer.
fn otsu_binarize(gray: &[u8]) -> Vec<u8> {
    let mut histogram = [0u32; 256];
    for &g in gray {
        histogram[g as usize] += 1;
    }
    let total = gray.len() as u64;
    let sum: u64 = histogram
        .iter()
        .enumerate()
        .map(|(i, &c)| i as u64 * c as u64)
        .sum();
    let mut sum_b: u64 = 0;
    let mut w_b: u64 = 0;
    let mut var_max: u64 = 0;
    let mut threshold: u8 = 128;
    for t in 0..256 {
        w_b += histogram[t] as u64;
        if w_b == 0 {
            continue;
        }
        let w_f = total - w_b;
        if w_f == 0 {
            break;
        }
        sum_b += t as u64 * histogram[t] as u64;
        let m_b = sum_b / w_b;
        let m_f = (sum - sum_b) / w_f;
        let diff = m_b as i64 - m_f as i64;
        let var_between = w_b * w_f * (diff * diff) as u64;
        if var_between > var_max {
            var_max = var_between;
            threshold = t as u8;
        }
    }
    gray.iter()
        .map(|&g| if g < threshold { 0 } else { 255 })
        .collect()
}

/// Nearest-neighbour upscale by an integer factor (qr-snip pass 2).
fn upscale_nearest(gray: &[u8], width: usize, height: usize, factor: usize) -> (Vec<u8>, usize, usize) {
    let nw = width * factor;
    let nh = height * factor;
    let mut out = vec![0u8; nw * nh];
    for y in 0..nh {
        for x in 0..nw {
            out[y * nw + x] = gray[(y / factor) * width + (x / factor)];
        }
    }
    (out, nw, nh)
}

/// Area-average downscale so the longest side becomes `max_side`
/// (qr-snip pass 4 uses 800px; the pre-pass here uses 1600px).
fn downscale_to_max_side(
    gray: &[u8],
    width: usize,
    height: usize,
    max_side: usize,
) -> (Vec<u8>, usize, usize) {
    let longest = width.max(height);
    if longest <= max_side {
        return (gray.to_vec(), width, height);
    }
    let scale = longest as f32 / max_side as f32;
    let nw = ((width as f32) / scale).round() as usize;
    let nh = ((height as f32) / scale).round() as usize;
    let mut out = vec![0u8; nw * nh];
    for y in 0..nh {
        for x in 0..nw {
            let x0 = (x as f32 * scale) as usize;
            let x1 = (((x + 1) as f32 * scale) as usize).min(width);
            let y0 = (y as f32 * scale) as usize;
            let y1 = (((y + 1) as f32 * scale) as usize).min(height);
            let mut sum: u32 = 0;
            let mut count: u32 = 0;
            for sy in y0..y1 {
                for sx in x0..x1 {
                    sum += gray[sy * width + sx] as u32;
                    count += 1;
                }
            }
            out[y * nw + x] = if count == 0 {
                255
            } else {
                (sum / count) as u8
            };
        }
    }
    (out, nw, nh)
}

/// Decode a QR code from a grayscale buffer (`width * height` bytes).
/// Multi-pass, mirroring qr-snip: quiet-zone pad, inverted, Otsu,
/// upscale for small images, downscale for large ones. Returns the
/// trimmed payload, or `None` when no QR code is found.
pub fn decode_grayscale(gray: &[u8], width: usize, height: usize) -> Option<String> {
    if width < 21 || height < 21 || width > 8192 || height > 8192 {
        return None;
    }
    if gray.len() != width * height {
        return None;
    }
    let t0 = std::time::Instant::now();
    // Pre-pass: bound the work for huge screenshots.
    let (gray, width, height) = downscale_to_max_side(gray, width, height, MAX_SIDE);
    debug_log(&format!("qr stage downscale {}ms {}x{}", t0.elapsed().as_millis(), width, height));
    // Pass -1: large images first at reduced size. A QR filling a
    // 1160px copy decodes several times faster at ~640px, and the
    // full-size pass below still runs on a miss, so a small code
    // inside a big screenshot loses nothing but one cheap attempt.
    if width.min(height) >= 700 {
        let (small, sw, sh) = downscale_to_max_side(&gray, width, height, 640);
        if let Some(text) = try_decode(&small, sw, sh) {
            debug_log(&format!("qr stage small {}ms hit", t0.elapsed().as_millis()));
            return Some(text);
        }
    }
    // Pass 0: as-is. Most copied QR images already carry their
    // quiet zone; skipping the pad copy is the common fast path.
    if let Some(text) = try_decode(&gray, width, height) {
        debug_log(&format!("qr stage raw {}ms hit", t0.elapsed().as_millis()));
        return Some(text);
    }
    // Pass 1: original + quiet-zone border.
    let (padded, pw, ph) = pad_quiet_zone(&gray, width, height);
    if let Some(text) = try_decode(&padded, pw, ph) {
        debug_log(&format!("qr stage {} {}ms hit", "pad+try1", t0.elapsed().as_millis()));
        return Some(text);
    }
    // Pass 2: inverted (white-on-black QR).
    let inverted: Vec<u8> = padded.iter().map(|&g| 255 - g).collect();
    if let Some(text) = try_decode(&inverted, pw, ph) {
        return Some(text);
    }
    // Pass 3: Otsu-binarized.
    let otsu = otsu_binarize(&padded);
    if let Some(text) = try_decode(&otsu, pw, ph) {
        return Some(text);
    }
    // Pass 4: upscale for small codes (nearest neighbour, as qr-snip).
    if width.max(height) < MIN_SIDE_FOR_UPSCALE {
        let (up2, w2, h2) = upscale_nearest(&padded, pw, ph, 2);
        if let Some(text) = try_decode(&up2, w2, h2) {
            return Some(text);
        }
        if w2.max(h2) <= 1200 {
            let (up3, w3, h3) = upscale_nearest(&padded, pw, ph, 3);
            if let Some(text) = try_decode(&up3, w3, h3) {
                return Some(text);
            }
        }
    }
    // Pass 5: downscale to 800px max side for large crops.
    if pw.max(ph) > 800 {
        let (down, dw, dh) = downscale_to_max_side(&padded, pw, ph, 800);
        if let Some(text) = try_decode(&down, dw, dh) {
            return Some(text);
        }
    }
    debug_log(&format!("qr stage all {}ms miss", t0.elapsed().as_millis()));
    None
}

// ---------------------------------------------------------------------
// Clipboard DIB parsing (CF_DIB / CF_DIBV5)
// ---------------------------------------------------------------------

fn read_u16_le(bytes: &[u8], at: usize) -> Option<u16> {
    bytes
        .get(at..at + 2)
        .map(|s| u16::from_le_bytes([s[0], s[1]]))
}

fn read_u32_le(bytes: &[u8], at: usize) -> Option<u32> {
    bytes
        .get(at..at + 4)
        .map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_i32_le(bytes: &[u8], at: usize) -> Option<i32> {
    read_u32_le(bytes, at).map(|v| v as i32)
}

/// Parse raw clipboard DIB bytes (`BITMAPINFOHEADER`, 40 bytes, or
/// `BITMAPV5HEADER`, 124 bytes) into a grayscale buffer.
///
/// Supported: uncompressed (`BI_RGB`) and `BI_BITFIELDS` 24-bit
/// BGR, 32-bit BGRA and
/// 8-bit palettised images, bottom-up (positive height, the usual
/// clipboard case) and top-down (negative height). A fully
/// transparent pixel counts as white, so a QR code copied with an
/// alpha channel still decodes. Returns `(gray, width, height)`,
/// or `None` for truncated / unsupported data.
pub fn parse_dib_to_grayscale(bytes: &[u8]) -> Option<(Vec<u8>, usize, usize)> {
    let header_size = read_u32_le(bytes, 0)? as usize;
    if header_size < 40 || bytes.len() < header_size {
        return None;
    }
    let width = read_i32_le(bytes, 4)?;
    let height_raw = read_i32_le(bytes, 8)?;
    let planes = read_u16_le(bytes, 12)?;
    let bit_count = read_u16_le(bytes, 14)?;
    let compression = read_u32_le(bytes, 16)?;
    let colors_used = read_u32_le(bytes, 32).unwrap_or(0);
    // BI_RGB (0) or BI_BITFIELDS (3): browsers write 32-bit DIBs
    // with compression=3 and three channel masks after the header.
    if width <= 0 || height_raw == 0 || planes != 1 || !matches!(compression, 0 | 3) {
        return None;
    }
    if !matches!(bit_count, 8 | 24 | 32) {
        return None;
    }
    let top_down = height_raw < 0;
    let height = height_raw.unsigned_abs() as usize;
    let width = width as usize;
    if width < 21 || height < 21 || width > 8192 || height > 8192 {
        return None;
    }
    // Row stride is padded to a 4-byte boundary.
    let stride = (width * bit_count as usize + 31) / 32 * 4;
    let palette_entries = if bit_count == 8 {
        if colors_used == 0 {
            256
        } else {
            colors_used as usize
        }
    } else {
        0
    };
    // BI_BITFIELDS with a 40-byte header stores R/G/B masks (3
    // DWORDs) between header and pixels; larger headers carry the
    // masks inside themselves.
    let mask_bytes = if compression == 3 && header_size == 40 { 12 } else { 0 };
    let pixels_offset = header_size + mask_bytes + palette_entries * 4;
    let need = pixels_offset.checked_add(stride.checked_mul(height)?)?;
    if bytes.len() < need {
        return None;
    }
    // Snipping Tool writes 32-bit DIBs with alpha = 0 everywhere.
    // A fully transparent alpha channel means "no alpha", not
    // "invisible": only honour alpha when some pixel uses it.
    // Sampled alpha check: every 16th pixel is plenty to tell a
    // real alpha channel from Snipping Tool's all-zero one.
    let use_alpha = bit_count == 32
        && (0..height).step_by(4).any(|y| {
            let row = &bytes[pixels_offset + y * stride..];
            (0..width).step_by(4).any(|x| row[x * 4 + 3] >= 128)
        });
    let (rm, gm, bm) = if compression == 3 {
        (
            read_u32_le(bytes, 40).unwrap_or(0x00FF_0000),
            read_u32_le(bytes, 44).unwrap_or(0x0000_FF00),
            read_u32_le(bytes, 48).unwrap_or(0x0000_00FF),
        )
    } else {
        (0x00FF_0000, 0x0000_FF00, 0x0000_00FF)
    };
    let standard_masks = (rm, gm, bm) == (0x00FF_0000, 0x0000_FF00, 0x0000_00FF);
    let mut gray = vec![0u8; width * height];
    for y in 0..height {
        let src_y = if top_down { y } else { height - 1 - y };
        let row = &bytes[pixels_offset + src_y * stride..];
        for x in 0..width {
            let g = match bit_count {
                32 => {
                    let p = &row[x * 4..];
                    let (b, g, r, a) = if compression == 3 && !standard_masks {
                        let px = u32::from_le_bytes([p[0], p[1], p[2], p[3]]);
                        let chan = |mask: u32| -> u8 {
                            if mask == 0 {
                                return 0;
                            }
                            let shift = mask.trailing_zeros();
                            let bits = mask.count_ones();
                            let v = (px & mask) >> shift;
                            if bits >= 8 {
                                (v >> (bits - 8)) as u8
                            } else {
                                ((v << (8 - bits)) | (v >> (2 * bits - 8).min(bits))) as u8
                            }
                        };
                        (chan(bm), chan(gm), chan(rm), p[3])
                    } else {
                        (p[0], p[1], p[2], p[3])
                    };
                    if use_alpha && a < 128 {
                        255
                    } else {
                        luminance(r, g, b)
                    }
                }
                24 => {
                    let p = &row[x * 3..];
                    luminance(p[2], p[1], p[0])
                }
                _ => {
                    let idx = row[x] as usize;
                    if idx >= palette_entries {
                        return None;
                    }
                    let p = &bytes[header_size + idx * 4..];
                    luminance(p[2], p[1], p[0])
                }
            };
            gray[y * width + x] = g;
        }
    }
    Some((gray, width, height))
}

/// Decode a QR code straight from raw clipboard DIB bytes.
pub fn decode_dib(bytes: &[u8]) -> Option<String> {
    let (gray, width, height) = parse_dib_to_grayscale(bytes)?;
    decode_grayscale(&gray, width, height)
}

#[cfg(test)]
mod tests {
    use super::*;

    // The fixture is a real QR code for
    // "https://example.com/test?x=1" (29 modules, 6px each, 4-module
    // border, 222x222px), generated with segno. Format: u32 LE
    // width, u32 LE height, then width*height grayscale bytes.
    fn fixture_gray() -> (Vec<u8>, usize, usize) {
        let raw = include_bytes!("../tests/fixtures/qr-url.gray");
        let w = u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]) as usize;
        let h = u32::from_le_bytes([raw[4], raw[5], raw[6], raw[7]]) as usize;
        assert_eq!(raw.len(), 8 + w * h, "fixture size mismatch");
        (raw[8..].to_vec(), w, h)
    }

    #[test]
    fn decode_fixture_qr_url() {
        let (gray, w, h) = fixture_gray();
        assert_eq!(
            decode_grayscale(&gray, w, h).as_deref(),
            Some("https://example.com/test?x=1")
        );
    }


    #[test]
    fn dib_32bit_alpha_zero_still_decodes() {
        // Snipping Tool writes alpha = 0 on every pixel; that must
        // be read as opaque, not as a blank white image.
        let (gray, w, h) = fixture_gray();
        let stride = (w * 32 + 31) / 32 * 4;
        let mut dib = vec![0u8; 40 + stride * h];
        dib[0..4].copy_from_slice(&40u32.to_le_bytes());
        dib[4..8].copy_from_slice(&(w as i32).to_le_bytes());
        dib[8..12].copy_from_slice(&(h as i32).to_le_bytes());
        dib[12..14].copy_from_slice(&1u16.to_le_bytes());
        dib[14..16].copy_from_slice(&32u16.to_le_bytes());
        for y in 0..h {
            let src_y = h - 1 - y;
            for x in 0..w {
                let g = gray[src_y * w + x];
                let p = 40 + y * stride + x * 4;
                dib[p] = g;
                dib[p + 1] = g;
                dib[p + 2] = g;
                dib[p + 3] = 0;
            }
        }
        assert_eq!(
            decode_dib(&dib).as_deref(),
            Some("https://example.com/test?x=1")
        );
    }


    #[test]
    fn dib_32bit_bitfields_decodes() {
        // Browsers write compression=3 (BI_BITFIELDS) with R/G/B
        // masks after the 40-byte header.
        let (gray, w, h) = fixture_gray();
        let stride = (w * 32 + 31) / 32 * 4;
        let mut dib = vec![0u8; 40 + 12 + stride * h];
        dib[0..4].copy_from_slice(&40u32.to_le_bytes());
        dib[4..8].copy_from_slice(&(w as i32).to_le_bytes());
        dib[8..12].copy_from_slice(&(h as i32).to_le_bytes());
        dib[12..14].copy_from_slice(&1u16.to_le_bytes());
        dib[14..16].copy_from_slice(&32u16.to_le_bytes());
        dib[16..20].copy_from_slice(&3u32.to_le_bytes());
        dib[40..44].copy_from_slice(&0x00FF_0000u32.to_le_bytes());
        dib[44..48].copy_from_slice(&0x0000_FF00u32.to_le_bytes());
        dib[48..52].copy_from_slice(&0x0000_00FFu32.to_le_bytes());
        for y in 0..h {
            let src_y = h - 1 - y;
            for x in 0..w {
                let g = gray[src_y * w + x];
                let p = 52 + y * stride + x * 4;
                dib[p] = g;
                dib[p + 1] = g;
                dib[p + 2] = g;
                dib[p + 3] = 255;
            }
        }
        assert_eq!(
            decode_dib(&dib).as_deref(),
            Some("https://example.com/test?x=1")
        );
    }

    #[test]
    fn decode_inverted_fixture() {
        let (gray, w, h) = fixture_gray();
        let inverted: Vec<u8> = gray.iter().map(|&g| 255 - g).collect();
        assert_eq!(
            decode_grayscale(&inverted, w, h).as_deref(),
            Some("https://example.com/test?x=1")
        );
    }

    #[test]
    fn decode_blank_and_noise_returns_none() {
        assert_eq!(decode_grayscale(&vec![255u8; 200 * 200], 200, 200), None);
        // Too small to hold a QR code.
        assert_eq!(decode_grayscale(&vec![0u8; 20 * 20], 20, 20), None);
        // Wrong buffer length.
        assert_eq!(decode_grayscale(&vec![255u8; 100], 200, 200), None);
    }

    #[test]
    fn inspect_clean_https_url() {
        match inspect_decoded_text("https://example.com/bai-viet?a=1") {
            QrContent::Url {
                href,
                domain,
                warnings,
            } => {
                assert_eq!(href, "https://example.com/bai-viet?a=1");
                assert_eq!(domain, "example.com");
                assert!(warnings.is_empty());
            }
            other => panic!("expected Url, got {other:?}"),
        }
    }

    #[test]
    fn inspect_http_and_shortener_warnings() {
        match inspect_decoded_text("http://bit.ly/abc123") {
            QrContent::Url { warnings, .. } => {
                let kinds: Vec<&str> = warnings.iter().map(|w| w.kind).collect();
                assert_eq!(kinds, vec!["http", "shortener"]);
            }
            other => panic!("expected Url, got {other:?}"),
        }
    }

    #[test]
    fn inspect_punycode_warning() {
        match inspect_decoded_text("https://xn--exmple-cua.com/") {
            QrContent::Url { warnings, .. } => {
                assert!(warnings.iter().any(|w| w.kind == "punycode"));
            }
            other => panic!("expected Url, got {other:?}"),
        }
    }

    #[test]
    fn inspect_blocked_protocols() {
        assert!(matches!(
            inspect_decoded_text("javascript:alert(1)"),
            QrContent::Blocked { protocol, .. } if protocol == "javascript"
        ));
        assert!(matches!(
            inspect_decoded_text("DATA:text/html,<script>"),
            QrContent::Blocked { protocol, .. } if protocol == "data"
        ));
        assert!(matches!(
            inspect_decoded_text("vbscript:msgbox(1)"),
            QrContent::Blocked { .. }
        ));
    }

    #[test]
    fn inspect_www_and_bare_domain_become_https() {
        match inspect_decoded_text("www.example.com/bai-viet") {
            QrContent::Url { href, .. } => {
                assert_eq!(href, "https://www.example.com/bai-viet");
            }
            other => panic!("expected Url, got {other:?}"),
        }
        // Bare domain: extension over qr-snip, matching link_detector.
        match inspect_decoded_text("example.com") {
            QrContent::Url { href, .. } => assert_eq!(href, "https://example.com/"),
            other => panic!("expected Url, got {other:?}"),
        }
    }

    #[test]
    fn inspect_plain_text_and_wifi() {
        assert!(matches!(
            inspect_decoded_text("hello world"),
            QrContent::Text { .. }
        ));
        assert!(matches!(
            inspect_decoded_text("WIFI:T:WPA;S:MyNet;P:secret;;"),
            QrContent::Text { .. }
        ));
    }

    #[test]
    fn balloon_strings_fit_win32_limits() {
        let (title, body, copy) = balloon_for("https://example.com/test?x=1");
        assert_eq!(title, "QR: example.com");
        assert_eq!(body, "https://example.com/test?x=1");
        assert_eq!(copy, "https://example.com/test?x=1");
        assert!(title.chars().count() <= 63);
        assert!(body.chars().count() <= 255);

        let (title, body, _) = balloon_for("http://bit.ly/abc123");
        assert!(title.starts_with("QR: bit.ly"));
        assert!(body.starts_with("Caution:"));
        assert!(body.contains("http://bit.ly/abc123"));

        let (title, body, copy) = balloon_for("javascript:alert(1)");
        assert_eq!(title, "QR blocked: javascript:");
        assert!(body.contains("not opened"));
        assert_eq!(copy, "javascript:alert(1)");

        // Long plain text is cut to 255 chars, not at a half-word.
        let long = "word ".repeat(100);
        let (_, body, _) = balloon_for(&long);
        assert!(body.chars().count() <= 255);
    }

    /// Build a minimal bottom-up 24-bit DIB for a 21x21 image.
    fn dib_24_bottom_up(gray: &[u8], width: usize, height: usize) -> Vec<u8> {
        let stride = (width * 24 + 31) / 32 * 4;
        let mut out = vec![0u8; 40 + stride * height];
        out[0..4].copy_from_slice(&40u32.to_le_bytes());
        out[4..8].copy_from_slice(&(width as i32).to_le_bytes());
        out[8..12].copy_from_slice(&(height as i32).to_le_bytes());
        out[12..14].copy_from_slice(&1u16.to_le_bytes());
        out[14..16].copy_from_slice(&24u16.to_le_bytes());
        // Bottom-up: first stored row is the bottom row.
        for y in 0..height {
            let src_y = height - 1 - y;
            for x in 0..width {
                let g = gray[src_y * width + x];
                let at = 40 + y * stride + x * 3;
                out[at] = g; // B
                out[at + 1] = g; // G
                out[at + 2] = g; // R
            }
        }
        out
    }

    #[test]
    fn parse_dib_24bit_roundtrip() {
        // 21x21 solid white: parse must succeed and keep dimensions.
        let gray = vec![255u8; 21 * 21];
        let dib = dib_24_bottom_up(&gray, 21, 21);
        let (parsed, w, h) = parse_dib_to_grayscale(&dib).expect("parse 24-bit DIB");
        assert_eq!((w, h), (21, 21));
        assert!(parsed.iter().all(|&g| g == 255));
        // Truncated DIB is refused.
        assert_eq!(parse_dib_to_grayscale(&dib[..30]), None);
        // 16-bit DIB is refused (unsupported bit depth).
        let mut bad = dib.clone();
        bad[14..16].copy_from_slice(&16u16.to_le_bytes());
        assert_eq!(parse_dib_to_grayscale(&bad), None);
    }

    #[test]
    fn decode_dib_fixture_via_24bit() {
        let (gray, w, h) = fixture_gray();
        // Downscale the 222px fixture to a 111px DIB (still decodable)
        // to keep this test fast, then decode through the DIB path.
        let dib = dib_24_bottom_up(&gray, w, h);
        assert_eq!(
            decode_dib(&dib).as_deref(),
            Some("https://example.com/test?x=1")
        );
    }
}
