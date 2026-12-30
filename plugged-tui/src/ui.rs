//! ratatui rendering. Every glyph is phosphor green, exactly like
//! Terminal Whisper: hierarchy comes from green brightness only
//! (#33ff66 body, brighter for emphasis, dimmer for metadata).
//! Problems are reversed video, slow links are bright — no other hue.

use crate::app::{clock, fleet_age, now_unix, App, HitMap, HitRect, LeftoverRow, View};
use plugged_core::leftovers::Care;
use plugged_core::{Bus, Device, Limit, Severity};
use ratatui::{
    layout::{Alignment, Constraint, Direction, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, BorderType, Borders, Clear, Paragraph, Wrap},
    Frame,
};
use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

pub const BG: Color = Color::Rgb(0x12, 0x08, 0x26);
pub const FG: Color = Color::Rgb(0xff, 0xd1, 0x66);
pub const BRIGHT: Color = Color::Rgb(0xff, 0xf6, 0xe5);
pub const DIM: Color = Color::Rgb(0xb8, 0xa9, 0xe8);
pub const FAINT: Color = Color::Rgb(0x6d, 0x5b, 0xa8);
// Semantic accents: selection pink, good mint, warn orange,
// bad rose, info sky.
pub const ACCENT: Color = Color::Rgb(0xff, 0x5d, 0x8f);
pub const OK: Color = Color::Rgb(0x06, 0xd6, 0xa0);
pub const WARN: Color = Color::Rgb(0xff, 0x9f, 0x1c);
pub const BAD: Color = Color::Rgb(0xef, 0x47, 0x6f);
pub const INFO: Color = Color::Rgb(0x4c, 0xc9, 0xf0);

fn st(color: Color) -> Style {
    Style::default().fg(color).bg(BG)
}
fn bold(color: Color) -> Style {
    st(color).add_modifier(Modifier::BOLD)
}
fn reversed() -> Style {
    Style::default()
        .fg(BG)
        .bg(ACCENT)
        .add_modifier(Modifier::BOLD)
}

fn bad_rev() -> Style {
    Style::default().fg(BG).bg(BAD).add_modifier(Modifier::BOLD)
}
fn warn_rev() -> Style {
    Style::default()
        .fg(BG)
        .bg(WARN)
        .add_modifier(Modifier::BOLD)
}

fn width(s: &str) -> usize {
    s.chars()
        .map(|c| UnicodeWidthChar::width(c).unwrap_or(0))
        .sum()
}

fn trunc(s: &str, max: usize) -> String {
    if width(s) <= max {
        return s.to_string();
    }
    let mut out = String::new();
    let mut w = 0;
    for c in s.chars() {
        let cw = UnicodeWidthChar::width(c).unwrap_or(0);
        if w + cw > max.saturating_sub(1) {
            break;
        }
        out.push(c);
        w += cw;
    }
    out.push('…');
    out
}

fn pad(s: &str, to: usize) -> String {
    let s = trunc(s, to);
    let w = width(&s);
    if w >= to {
        s
    } else {
        format!("{s}{}", " ".repeat(to - w))
    }
}

fn block(title: String) -> Block<'static> {
    Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Plain)
        .border_style(st(DIM))
        .title(Span::styled(title, bold(INFO)))
        .style(st(FG))
}

fn hit(area: Rect) -> HitRect {
    HitRect {
        x: area.x,
        y: area.y,
        width: area.width,
        height: area.height,
    }
}

/// Record the visible list rows of a bordered list panel: `header`
/// non-row lines sit above the first row inside the border.
fn record_rows(app: &App, area: Rect, header: u16, indices: &[usize]) {
    let mut hits = app.hits.borrow_mut();
    for (pos, index) in indices.iter().enumerate() {
        let y = area.y.saturating_add(1 + header + pos as u16);
        if y >= area.y.saturating_add(area.height.saturating_sub(1)) {
            break;
        }
        hits.rows.push((
            HitRect {
                x: area.x.saturating_add(1),
                y,
                width: area.width.saturating_sub(2),
                height: 1,
            },
            *index,
        ));
    }
}

fn record_detail(app: &App, area: Rect) {
    app.hits.borrow_mut().detail = Some(hit(area));
}

/// Record [Y]/[N] click rects for a centered confirmation dialog whose
/// button line is `  [Y] <yes>        [N] CANCEL`, centered, at
/// `line` (0-based) inside the border.
fn record_confirm(app: &App, rect: Rect, line: u16, yes: &str) {
    let text = format!("  [Y] {yes}        [N] CANCEL");
    let inner_w = rect.width.saturating_sub(2) as usize;
    let text_w = width(&text);
    if text_w > inner_w {
        return;
    }
    let start = rect.x + 1 + ((inner_w - text_w) / 2) as u16;
    let y = rect.y + 1 + line;
    let yes_w = (2 + 3 + 1 + width(yes)) as u16; // "  [Y] " + label
    let gap = 8u16;
    let mut hits = app.hits.borrow_mut();
    hits.confirm_yes = Some(HitRect {
        x: start,
        y,
        width: yes_w,
        height: 1,
    });
    hits.confirm_no = Some(HitRect {
        x: start + yes_w + gap,
        y,
        width: (3 + 1 + 6) as u16, // "[N] CANCEL"
        height: 1,
    });
}

pub fn draw(frame: &mut Frame, app: &App) {
    // Fresh hit map for this frame: clicks map to what is on screen
    // now, at the current terminal size.
    *app.hits.borrow_mut() = HitMap::default();
    let area = frame.area();
    frame.render_widget(Paragraph::new("").style(st(FG)), area);

    let outer = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(st(FG))
        .title(Span::styled(" PLUGGED TUI ", bold(ACCENT)))
        .title(
            Line::from(Span::styled(
                format!(" {} · {} · SCAN {} ", app.host, clock(), app.last_scan),
                st(DIM),
            ))
            .alignment(Alignment::Right),
        )
        .style(st(FG));
    let inner = outer.inner(area);
    frame.render_widget(outer, area);
    if inner.width < 40 || inner.height < 10 {
        frame.render_widget(
            Paragraph::new("TERMINAL TOO SMALL")
                .style(bold(BRIGHT))
                .alignment(Alignment::Center),
            inner,
        );
        return;
    }

    let rows = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(3), // KPI strip
            Constraint::Length(2), // views row + sub-item row
            Constraint::Min(5),    // body
            Constraint::Length(1), // find box / status
            Constraint::Length(1), // keys
        ])
        .split(inner);

    draw_kpis(frame, app, rows[0]);
    draw_tabs(frame, app, rows[1]);
    if app.scanned {
        draw_body(frame, app, rows[2]);
    } else {
        let dots = ".".repeat((app.tick / 4 % 4) as usize);
        frame.render_widget(
            Paragraph::new(format!("SCANNING HARDWARE{dots}"))
                .style(bold(BRIGHT))
                .alignment(Alignment::Center),
            rows[2],
        );
    }
    draw_status(frame, app, rows[3]);
    frame.render_widget(
        Paragraph::new(format!(
            " ↑↓ move · Tab view · 1-9 sub · click select · wheel scroll · m mouse:{} · / find · r rescan · ? help · q quit",
            if app.mouse { "on" } else { "off" }
        ))
        .style(st(DIM)),
        rows[4],
    );

    if app.help {
        draw_help(frame, app, area);
    }
    if app.confirm_eject {
        draw_eject_confirm(frame, app, area);
    }
    if app.confirm_kill.is_some() {
        draw_kill_confirm(frame, app, area);
    }
    if app.confirm_rename.is_some() {
        draw_rename_confirm(frame, app, area);
    }
}

fn draw_kpis(frame: &mut Frame, app: &App, area: Rect) {
    let (devices, full, slow, problems, free) = app.kpis();
    let cells = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([Constraint::Ratio(1, 5); 5])
        .split(area);
    let items: [(&str, usize, bool); 5] = [
        ("DEVICES", devices, false),
        ("FULL SPEED", full, false),
        ("SLOW LINKS", slow, slow > 0),
        ("PROBLEMS", problems, problems > 0),
        ("FREE PORTS", free, false),
    ];
    for (cell, (label, value, alarm)) in cells.iter().zip(items) {
        let value_style = if alarm && label == "PROBLEMS" {
            bad_rev()
        } else if alarm {
            warn_rev()
        } else if label == "FULL SPEED" {
            bold(OK)
        } else {
            bold(BRIGHT)
        };
        let text = Line::from(vec![
            Span::styled(format!(" {label} "), st(DIM)),
            Span::styled(format!(" {value} "), value_style),
        ]);
        frame.render_widget(
            Paragraph::new(text)
                .block(block(String::new()))
                .alignment(Alignment::Center),
            *cell,
        );
    }
}

fn draw_tabs(frame: &mut Frame, app: &App, area: Rect) {
    let rows = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(1), Constraint::Length(1)])
        .split(area);
    let mut spans: Vec<Span> = Vec::new();
    let mut tab_x = area.x;
    for view in View::ALL {
        let label = match view {
            View::Issues => format!(" {}({}) ", view.label(), app.issues.len()),
            View::Leftovers if app.leftovers.is_some() => {
                format!(" {}({}) ", view.label(), app.leftovers_total())
            }
            View::Printers if app.printers.is_some() => {
                format!(
                    " {}({}) ",
                    view.label(),
                    app.printers.as_ref().unwrap().len()
                )
            }
            View::Lan if app.lan.is_some() => {
                format!(" {}({}) ", view.label(), app.lan.as_ref().unwrap().len())
            }
            View::Fleet if app.fleet.is_some() => {
                format!(" {}({}) ", view.label(), app.fleet.as_ref().unwrap().len())
            }
            _ => format!(" {} ", view.label()),
        };
        let label_w = width(&label) as u16;
        if tab_x < area.x.saturating_add(area.width) {
            app.hits.borrow_mut().tabs.push((
                HitRect {
                    x: tab_x,
                    y: rows[0].y,
                    width: label_w.min(area.x + area.width - tab_x),
                    height: 1,
                },
                view,
            ));
        }
        tab_x = tab_x.saturating_add(label_w + 1);
        spans.push(Span::styled(
            label,
            if view == app.view {
                reversed()
            } else {
                st(DIM)
            },
        ));
        spans.push(Span::styled(" ", st(FG)));
    }
    frame.render_widget(Paragraph::new(Line::from(spans)).style(st(FG)), rows[0]);

    let labels = sub_labels(app);
    let mut sub_x = area.x;
    for (i, label) in labels.iter().enumerate() {
        let label_w = width(label) as u16;
        if sub_x < area.x.saturating_add(area.width) {
            app.hits.borrow_mut().subs.push((
                HitRect {
                    x: sub_x,
                    y: rows[1].y,
                    width: label_w.min(area.x + area.width - sub_x),
                    height: 1,
                },
                i,
            ));
        }
        sub_x = sub_x.saturating_add(label_w + 1);
    }
    frame.render_widget(
        Paragraph::new(Line::from(sub_spans(&labels, app.sub_of(app.view)))).style(st(FG)),
        rows[1],
    );
}

/// The sub-item row under the main tabs: it changes with the view,
/// keys 1-9 select, and a view with no sub-items shows "---" so
/// the layout never jumps.
fn sub_labels(app: &App) -> Vec<String> {
    let items = app.view.sub_items();
    items
        .iter()
        .enumerate()
        .map(|(i, item)| {
            if app.view == View::Leftovers && i > 0 {
                if let Some(l) = &app.leftovers {
                    let n = [l.ghosts.len(), l.paired.len(), l.packages.len()][i - 1];
                    return format!(" {} {}({}) ", i + 1, item, n);
                }
            }
            format!(" {} {} ", i + 1, item)
        })
        .collect()
}

fn sub_spans(labels: &[String], selected: usize) -> Vec<Span<'static>> {
    if labels.is_empty() {
        return vec![Span::styled(" --- ", st(FAINT))];
    }
    let mut spans = Vec::new();
    for (i, label) in labels.iter().enumerate() {
        spans.push(Span::styled(
            label.clone(),
            if i == selected { reversed() } else { st(FAINT) },
        ));
        spans.push(Span::styled(" ", st(FG)));
    }
    spans
}

fn draw_status(frame: &mut Frame, app: &App, area: Rect) {
    // Command line format:  note (current state) : command
    // Typing happens after the colon; the hardware cursor
    // parks inside it, near the bottom of the app.
    let (note, state, command): (String, String, String) =
        if let Some((old, input)) = &app.printer_rename {
            (
                format!("Rename {old}"),
                "Enter confirm · Esc cancel".into(),
                input.clone(),
            )
        } else if let Some(input) = &app.fleet_input {
            (
                "Fleet folder".into(),
                "Enter save · Esc cancel".into(),
                input.clone(),
            )
        } else if app.searching {
            (
                "Find".into(),
                "bus:usb is:slow speed:<5g · Enter done · Esc clear".into(),
                format!("/{}", app.query),
            )
        } else if !app.query.is_empty() {
            (
                "Filter".into(),
                format!("/{} · Esc clears", app.query),
                String::new(),
            )
        } else {
            (
                app.status.clone(),
                app.view.label().to_string(),
                String::new(),
            )
        };
    let prefix = format!(" {note} ({state}) : ");
    let cursor_x =
        UnicodeWidthStr::width(prefix.as_str()) + UnicodeWidthStr::width(command.as_str());
    let line = Line::from(vec![
        Span::styled(format!(" {note} "), st(DIM)),
        Span::styled(format!("({state})"), st(FAINT)),
        Span::styled(" : ", bold(ACCENT)),
        Span::styled(command, bold(BRIGHT)),
    ]);
    let x = area
        .x
        .saturating_add((cursor_x as u16).min(area.width.saturating_sub(1)));
    frame.render_widget(Paragraph::new(line).style(st(FG)), area);
    frame.set_cursor_position((x, area.y));
}

/// Split the body into list + detail, stacking on narrow terminals.
fn split_body(area: Rect) -> (Rect, Rect) {
    if area.width >= 96 {
        let cols = Layout::default()
            .direction(Direction::Horizontal)
            .constraints([Constraint::Percentage(57), Constraint::Percentage(43)])
            .split(area);
        (cols[0], cols[1])
    } else {
        let rows = Layout::default()
            .direction(Direction::Vertical)
            .constraints([Constraint::Percentage(55), Constraint::Percentage(45)])
            .split(area);
        (rows[0], rows[1])
    }
}

/// Rows visible in a bordered list area, and the scroll offset that
/// keeps `selected` on screen.
fn window(area: Rect, selected: usize, header: bool) -> (usize, usize) {
    let visible = (area.height.saturating_sub(2) as usize).saturating_sub(usize::from(header));
    let visible = visible.max(1);
    let offset = if selected >= visible {
        selected + 1 - visible
    } else {
        0
    };
    (visible, offset)
}

fn status_glyph(d: &Device) -> (&'static str, Style) {
    if !d.has_driver || d.problem != 0 {
        ("!", bad_rev())
    } else if d.is_slow() {
        ("▲", bold(WARN))
    } else if !d.connected {
        ("○", st(FAINT))
    } else {
        ("●", st(OK))
    }
}

fn draw_body(frame: &mut Frame, app: &App, area: Rect) {
    match app.view {
        View::Devices => draw_devices(frame, app, area),
        View::Issues => draw_issues(frame, app, area),
        View::Ports => draw_ports(frame, app, area),
        View::Printers => draw_printers(frame, app, area),
        View::Leftovers => draw_leftovers(frame, app, area),
        View::Fleet => draw_fleet(frame, app, area),
        View::Apps => draw_apps(frame, app, area),
        View::Net => draw_net(frame, app, area),
        View::Lan => draw_lan(frame, app, area),
        View::Board => draw_board(frame, app, area),
        View::Log => draw_log(frame, app, area),
    }
}

fn draw_devices(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let devices = app.filtered_devices();
    let inner_w = list_area.width.saturating_sub(2) as usize;
    // marker+glyph (4) · bus (13) · running (15) · capable (rest)
    let name_w = inner_w.saturating_sub(5 + 13 + 15 + 13).max(12);

    let mut lines: Vec<Line> = vec![Line::from(Span::styled(
        format!(
            "    {} {} {} {}",
            pad("DEVICE", name_w),
            pad("BUS", 12),
            pad("RUNNING", 14),
            "CAPABLE"
        ),
        st(FAINT),
    ))];
    let (visible, offset) = window(list_area, app.selected, true);
    record_rows(
        app,
        list_area,
        1,
        &(offset..devices.len().min(offset + visible)).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    for (i, d) in devices.iter().enumerate().skip(offset).take(visible) {
        let selected = i == app.selected;
        let (glyph, glyph_style) = status_glyph(d);
        let running = d.running.map(|s| s.short()).unwrap_or_else(|| "—".into());
        let capable = d.capable.map(|s| s.short()).unwrap_or_else(|| "—".into());
        let name_style = if selected {
            reversed()
        } else if d.is_slow() || d.problem != 0 || !d.has_driver {
            bold(FG)
        } else if d.connected {
            st(FG)
        } else {
            st(FAINT)
        };
        let rest_style = if selected { reversed() } else { st(DIM) };
        lines.push(Line::from(vec![
            Span::styled(
                if selected { " ▶ " } else { "   " },
                if selected { reversed() } else { st(FG) },
            ),
            Span::styled(
                format!("{glyph} "),
                if selected { reversed() } else { glyph_style },
            ),
            Span::styled(format!("{} ", pad(&d.name, name_w)), name_style),
            Span::styled(format!("{} ", pad(&d.bus_short(), 12)), rest_style),
            Span::styled(
                format!("{} ", pad(&running, 14)),
                if d.is_slow() && !selected {
                    bold(WARN)
                } else {
                    rest_style
                },
            ),
            Span::styled(
                pad(&capable, inner_w.saturating_sub(5 + name_w + 13 + 15)),
                rest_style,
            ),
        ]));
    }
    if devices.is_empty() {
        lines.push(Line::from(Span::styled("    NO DEVICES MATCH", st(DIM))));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(" DEVICES ({}) ", devices.len())))
            .style(st(FG)),
        list_area,
    );

    match app.selected_device() {
        Some(d) => draw_device_detail(frame, app, d, detail_area),
        None => frame.render_widget(
            Paragraph::new("")
                .block(block(" DETAIL ".into()))
                .style(st(FG)),
            detail_area,
        ),
    }
}

fn fact(lines: &mut Vec<Line>, key: &str, value: String) {
    lines.push(Line::from(vec![
        Span::styled(format!("{:<14}", trunc(key, 14)), st(DIM)),
        Span::styled(value, st(FG)),
    ]));
}

fn draw_device_detail(frame: &mut Frame, app: &App, d: &Device, area: Rect) {
    let mut lines: Vec<Line> = Vec::new();
    lines.push(Line::from(Span::styled(d.name.clone(), bold(ACCENT))));
    lines.push(Line::from(Span::styled(
        format!("{} · {}", d.kind.group(), d.bus_label),
        st(DIM),
    )));
    lines.push(Line::from(""));

    // Status sentence.
    let status = if !d.has_driver {
        ("NO DRIVER".to_string(), bad_rev())
    } else if d.problem != 0 {
        (format!("PROBLEM CODE {}", d.problem), bad_rev())
    } else if !d.connected {
        ("NOT CONNECTED".to_string(), st(FAINT))
    } else if d.is_slow() {
        ("▲ RUNNING BELOW ITS BEST".to_string(), bold(WARN))
    } else if d.running.is_some() && d.capable.is_some() {
        ("● FULL SPEED".to_string(), bold(OK))
    } else {
        ("● CONNECTED".to_string(), st(OK))
    };
    lines.push(Line::from(Span::styled(status.0, status.1)));

    if let (Some(r), Some(c)) = (d.running, d.capable) {
        let ratio = if c.mbps() > 0 {
            (r.mbps() as f64 / c.mbps() as f64).min(1.0)
        } else {
            0.0
        };
        let filled = (ratio * 20.0).round() as usize;
        let bar = format!("{}{}", "█".repeat(filled), "░".repeat(20 - filled));
        lines.push(Line::from(vec![
            Span::styled("LINK ", st(DIM)),
            Span::styled(bar, if d.is_slow() { bold(WARN) } else { st(OK) }),
            Span::styled(format!(" {} / {}", r.short(), c.short()), st(FG)),
        ]));
        lines.push(Line::from(Span::styled(
            format!("     {} · capable {}", r.standard(), c.standard()),
            st(FAINT),
        )));
    }
    if let Some(limit) = d.limit {
        let why = match limit {
            Limit::Port => "Limited by the port or slot it is in.",
            Limit::Hub => "Limited by a hub between it and the port.",
            Limit::CableOrAdapter => {
                "The port can do more — the cable or an adapter is the likely limit."
            }
            Limit::Unknown => "Running below its best; the limiting part is not clear.",
        };
        lines.push(Line::from(Span::styled(why, bold(FG))));
    }
    lines.push(Line::from(""));

    for issue in app.issues.iter().filter(|i| i.device == d.id) {
        let style = match issue.severity {
            Severity::Bad => bad_rev(),
            Severity::Warn => bold(WARN),
            Severity::Info => st(INFO),
        };
        lines.push(Line::from(Span::styled(
            format!(" {} ", issue.title),
            style,
        )));
        lines.push(Line::from(Span::styled(issue.advice.clone(), st(FG))));
        lines.push(Line::from(""));
    }
    for note in plugged_core::notes(d) {
        lines.push(Line::from(Span::styled(note, st(DIM))));
    }
    if !plugged_core::notes(d).is_empty() {
        lines.push(Line::from(""));
    }

    if let Some(p) = d.port.as_deref().and_then(|p| app.snap.port(p)) {
        fact(&mut lines, "Port", p.name.clone());
        if !p.spec.is_empty() {
            fact(&mut lines, "Port spec", p.spec.clone());
        }
    }
    if let Some(slot) = &d.slot {
        fact(&mut lines, "Slot", slot.clone());
    }
    if let Some(src) = d.lanes_from {
        fact(&mut lines, "Lanes from", src.label().to_string());
    }
    if let Some(place) = d.placement {
        fact(&mut lines, "Placement", place.label().to_string());
    }
    if let Some(m) = &d.manufacturer {
        fact(&mut lines, "Maker", m.clone());
    }
    if let (Some(v), Some(p)) = (d.vendor_id, d.product_id) {
        fact(&mut lines, "USB ID", format!("{v:04x}:{p:04x}"));
    }
    if let Some(b) = d.battery {
        fact(&mut lines, "Battery", format!("{b}%"));
    }
    if let Some(ma) = d.power_ma {
        fact(&mut lines, "Power", format!("{ma} mA"));
    }
    if let Some(hz) = d.polling_hz {
        fact(&mut lines, "Polling", format!("{hz} Hz"));
    }
    if d.removable {
        fact(
            &mut lines,
            "Removable",
            if d.eject.is_some() {
                "yes · E = safe eject".into()
            } else {
                "yes".into()
            },
        );
    }
    if let Some(part) = &d.problem_part {
        fact(&mut lines, "Problem part", part.clone());
    }
    for (k, v) in &d.extra {
        fact(&mut lines, k, v.clone());
    }
    if let Some(link) = &d.link {
        fact(&mut lines, "Interface", link.interface.clone());
        fact(&mut lines, "Link", link.summary());
        if link.rx_errors + link.tx_errors > 0 {
            fact(
                &mut lines,
                "Errors",
                format!("rx {} · tx {}", link.rx_errors, link.tx_errors),
            );
        }
    }
    if let Some(h) = &d.health {
        fact(&mut lines, "Health", format!("{:?}", h.status));
        if let Some(t) = h.temperature_c {
            fact(&mut lines, "Temperature", format!("{t} °C"));
        }
        if let Some(w) = h.wear_pct {
            fact(&mut lines, "Wear", format!("{w}% of rated endurance"));
        }
        if let Some(hours) = h.power_on_hours {
            fact(&mut lines, "Power-on", format!("{hours} h"));
        }
        if let Some(note) = &h.note {
            lines.push(Line::from(Span::styled(note.clone(), st(DIM))));
        }
    }
    if let Some(driver) = &d.driver {
        lines.push(Line::from(""));
        lines.push(Line::from(Span::styled("DRIVER", st(FAINT))));
        if let Some(v) = &driver.version {
            fact(&mut lines, "Version", v.clone());
        }
        if let Some(v) = &driver.provider {
            fact(&mut lines, "Provider", v.clone());
        }
        if let Some(v) = &driver.date {
            fact(&mut lines, "Date", v.clone());
        }
        if let Some(v) = &driver.inf {
            fact(&mut lines, "INF", v.clone());
        }
        if let Some(v) = &driver.service {
            fact(&mut lines, "Service", v.clone());
        }
    }
    if !d.raw.is_empty() {
        lines.push(Line::from(""));
        lines.push(Line::from(Span::styled(
            format!("RAW PROPERTIES ({}) · Shift+J/K scrolls", d.raw.len()),
            st(FAINT),
        )));
        for (k, v) in &d.raw {
            fact(&mut lines, k, v.clone());
        }
    }

    frame.render_widget(
        Paragraph::new(lines)
            .block(block(" DETAIL ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        area,
    );
}

fn draw_issues(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let issues = app.filtered_issues();
    let inner_w = list_area.width.saturating_sub(2) as usize;
    let (visible, offset) = window(list_area, app.selected, false);
    record_rows(
        app,
        list_area,
        0,
        &(offset..issues.len().min(offset + visible)).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    let mut lines: Vec<Line> = Vec::new();
    for (i, issue) in issues.iter().enumerate().skip(offset).take(visible) {
        let selected = i == app.selected;
        let (glyph, glyph_style) = match issue.severity {
            Severity::Bad => ("!", bad_rev()),
            Severity::Warn => ("▲", bold(WARN)),
            Severity::Info => ("·", st(DIM)),
        };
        let text_style = if selected { reversed() } else { st(FG) };
        lines.push(Line::from(vec![
            Span::styled(if selected { " ▶ " } else { "   " }, text_style),
            Span::styled(
                format!("{glyph} "),
                if selected { reversed() } else { glyph_style },
            ),
            Span::styled(
                pad(
                    &format!("[{}] {}", issue.kind.label(), issue.title),
                    inner_w.saturating_sub(5),
                ),
                text_style,
            ),
        ]));
    }
    if issues.is_empty() {
        lines.push(Line::from(Span::styled(
            "   ● NOTHING WRONG — every link at full speed",
            bold(FG),
        )));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(" ISSUES ({}) ", issues.len())))
            .style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(issue) = issues.get(app.selected) {
        detail.push(Line::from(Span::styled(issue.title.clone(), bold(ACCENT))));
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled("WHAT TO TRY", st(FAINT))));
        detail.push(Line::from(Span::styled(issue.advice.clone(), st(FG))));
        detail.push(Line::from(""));
        if let Some(d) = app.snap.device(&issue.device) {
            fact(&mut detail, "Device", d.name.clone());
            fact(&mut detail, "Bus", d.bus_label.clone());
            if let (Some(r), Some(c)) = (d.running, d.capable) {
                fact(
                    &mut detail,
                    "Link",
                    format!("{} / {}", r.short(), c.short()),
                );
            }
        }
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled("Enter opens the device", st(DIM))));
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" ISSUE ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_ports(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let ports = app.filtered_ports();
    let inner_w = list_area.width.saturating_sub(2) as usize;
    let name_w = inner_w.saturating_sub(5 + 12 + 16).max(14);
    let (visible, offset) = window(list_area, app.selected, true);
    record_rows(
        app,
        list_area,
        1,
        &(offset..ports.len().min(offset + visible)).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    let mut lines: Vec<Line> = vec![Line::from(Span::styled(
        format!(
            "    {} {} {}",
            pad("PORT", name_w),
            pad("STATE", 11),
            "SPEC"
        ),
        st(FAINT),
    ))];
    for (i, p) in ports.iter().enumerate().skip(offset).take(visible) {
        let selected = i == app.selected;
        let free = app.port_free(p);
        let text_style = if selected { reversed() } else { st(FG) };
        let state_style = if selected {
            reversed()
        } else if free {
            bold(BRIGHT)
        } else {
            st(DIM)
        };
        lines.push(Line::from(vec![
            Span::styled(if selected { " ▶ " } else { "   " }, text_style),
            Span::styled(format!("{} ", if free { "○" } else { "●" }), state_style),
            Span::styled(format!("{} ", pad(&p.name, name_w)), text_style),
            Span::styled(
                format!("{} ", pad(if free { "FREE" } else { "IN USE" }, 11)),
                state_style,
            ),
            Span::styled(
                pad(&p.spec, 15),
                if selected { reversed() } else { st(DIM) },
            ),
        ]));
    }
    if ports.is_empty() {
        lines.push(Line::from(Span::styled("    NO PORTS REPORTED", st(DIM))));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(" PORTS ({}) ", ports.len())))
            .style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(p) = ports.get(app.selected) {
        detail.push(Line::from(Span::styled(p.name.clone(), bold(ACCENT))));
        detail.push(Line::from(""));
        fact(&mut detail, "Bus", p.bus.label().to_string());
        if let Some(c) = p.capable {
            fact(
                &mut detail,
                "Capable",
                format!("{} · {}", c.short(), c.standard()),
            );
        }
        if !p.spec.is_empty() {
            fact(&mut detail, "Spec", p.spec.clone());
        }
        fact(
            &mut detail,
            "State",
            if app.port_free(p) {
                "FREE".into()
            } else {
                "IN USE".into()
            },
        );
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled("PLUGGED IN HERE", st(FAINT))));
        let here: Vec<&Device> = app.snap.on_port(&p.id).collect();
        if here.is_empty() {
            detail.push(Line::from(Span::styled("nothing", st(DIM))));
        }
        for d in here {
            let speed = d
                .running
                .map(|s| format!(" · {}", s.short()))
                .unwrap_or_default();
            detail.push(Line::from(Span::styled(
                format!("● {}{speed}", d.name),
                st(FG),
            )));
        }
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" PORT ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_printers(frame: &mut Frame, app: &App, area: Rect) {
    use crate::printers::PrinterState;
    let (list_area, detail_area) = split_body(area);
    let printers = app.filtered_printers();
    let inner_w = list_area.width.saturating_sub(2) as usize;
    // marker+glyph (4) · state (10) · driver (rest split)
    let name_w = inner_w.saturating_sub(5 + 11 + 26).max(14);
    let (visible, offset) = window(list_area, app.selected, true);
    record_rows(
        app,
        list_area,
        1,
        &(offset..printers.len().min(offset + visible)).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    let mut lines: Vec<Line> = vec![Line::from(Span::styled(
        format!(
            "    {} {} {}",
            pad("PRINTER", name_w),
            pad("STATE", 10),
            "DRIVER"
        ),
        st(FAINT),
    ))];
    for (i, p) in printers.iter().enumerate().skip(offset).take(visible) {
        let selected = i == app.selected;
        let text_style = if selected { reversed() } else { st(FG) };
        let state_style = if selected {
            reversed()
        } else {
            match p.state {
                PrinterState::Ready => bold(OK),
                PrinterState::Error => bad_rev(),
                _ => st(DIM),
            }
        };
        let glyph = match p.state {
            PrinterState::Ready => "●",
            PrinterState::Error => "!",
            _ => "○",
        };
        let star = if p.is_default { "*" } else { " " };
        lines.push(Line::from(vec![
            Span::styled(if selected { " ▶ " } else { "   " }, text_style),
            Span::styled(format!("{glyph}{star}"), state_style),
            Span::styled(format!("{} ", pad(&p.name, name_w)), text_style),
            Span::styled(format!("{} ", pad(p.state.label(), 10)), state_style),
            Span::styled(
                pad(&p.driver_label(), 25),
                if selected { reversed() } else { st(DIM) },
            ),
        ]));
    }
    if printers.is_empty() {
        lines.push(Line::from(Span::styled(
            if app.printers.is_none() {
                "    READING PRINTERS…"
            } else {
                "    NO PRINTERS FOUND"
            },
            st(DIM),
        )));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(" PRINTERS ({}) ", printers.len())))
            .style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(p) = printers.get(app.selected) {
        detail.push(Line::from(Span::styled(p.name.clone(), bold(ACCENT))));
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled("DRIVER", bold(INFO))));
        let di = &p.driver_info;
        let dfact = |detail: &mut Vec<Line>, key: &str, value: &str| {
            if !value.is_empty() {
                fact(detail, key, value.to_string());
            }
        };
        dfact(&mut detail, "Name", &p.driver);
        dfact(&mut detail, "Make/model", &di.make_model);
        dfact(&mut detail, "Model", &di.model);
        dfact(&mut detail, "Version", &di.version_number);
        dfact(&mut detail, "Date", &di.date);
        dfact(&mut detail, "Provider", &di.provider);
        dfact(&mut detail, "Manufacturer", &di.manufacturer);
        dfact(&mut detail, "Environment", &di.environment);
        dfact(&mut detail, "Processor", &p.print_processor);
        dfact(&mut detail, "Datatype", &p.datatype);
        dfact(&mut detail, "Driver file", &di.driver_file);
        dfact(&mut detail, "Config file", &di.config_file);
        dfact(&mut detail, "Data file", &di.data_file);
        dfact(&mut detail, "Help file", &di.help_file);
        dfact(&mut detail, "Monitor", &di.monitor);
        dfact(&mut detail, "Def. datatype", &di.default_datatype);
        dfact(&mut detail, "OEM URL", &di.oem_url);
        dfact(&mut detail, "Hardware ID", &di.hardware_id);
        dfact(&mut detail, "PPD", &di.ppd_path);
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled("PRINTER", bold(INFO))));
        fact(&mut detail, "Port", p.port.clone());
        fact(
            &mut detail,
            "State",
            if p.status_detail.is_empty() {
                p.state.label().to_string()
            } else {
                format!("{} · {}", p.state.label(), p.status_detail)
            },
        );
        fact(
            &mut detail,
            "Default",
            if p.is_default { "yes" } else { "no" }.into(),
        );
        fact(
            &mut detail,
            "Shared",
            if p.shared {
                if p.share_name.is_empty() {
                    "yes".into()
                } else {
                    format!("yes · {}", p.share_name)
                }
            } else {
                "no".into()
            },
        );
        if !p.location.is_empty() {
            fact(&mut detail, "Location", p.location.clone());
        }
        if !p.comment.is_empty() {
            fact(&mut detail, "Comment", p.comment.clone());
        }
        fact(&mut detail, "Jobs", p.jobs.to_string());
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled(
            "Enter renames this printer (asks first).",
            st(DIM),
        )));
        detail.push(Line::from(Span::styled("* = default printer", st(FAINT))));
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" PRINTER ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_rename_confirm(frame: &mut Frame, app: &App, area: Rect) {
    let Some((old, new)) = &app.confirm_rename else {
        return;
    };
    let rect = centered(area, 64, 8);
    record_confirm(app, rect, 5, "RENAME");
    frame.render_widget(Clear, rect);
    let text = vec![
        Line::from(Span::styled("Rename printer?", bold(BRIGHT))),
        Line::from(""),
        Line::from(Span::styled(format!("{old}"), st(DIM))),
        Line::from(Span::styled(format!("→ {new}"), bold(BRIGHT))),
        Line::from(""),
        Line::from(Span::styled("  [Y] RENAME        [N] CANCEL", st(FG))),
    ];
    frame.render_widget(
        Paragraph::new(text)
            .block(
                Block::default()
                    .borders(Borders::ALL)
                    .border_type(BorderType::Double)
                    .border_style(st(FG))
                    .title(Span::styled(" RENAME PRINTER ", bold(BRIGHT)))
                    .style(st(FG)),
            )
            .style(st(FG))
            .alignment(Alignment::Center),
        rect,
    );
}

fn draw_board(frame: &mut Frame, app: &App, area: Rect) {
    record_detail(app, area);
    let mut lines: Vec<Line> = Vec::new();
    match &app.snap.board {
        Some(board) => {
            lines.push(Line::from(Span::styled(
                format!("{} {}", board.maker, board.model),
                bold(BRIGHT),
            )));
            lines.push(Line::from(""));
            fact(&mut lines, "CPU", board.cpu.clone());
            if let Some(chipset) = &board.chipset {
                let link = board
                    .chipset_link
                    .map(|s| format!(" · uplink {}", s.short()))
                    .unwrap_or_default();
                fact(&mut lines, "Chipset", format!("{chipset}{link}"));
            }
            if let Some(slots) = app.snap.memory_slots {
                let used = app
                    .snap
                    .connected()
                    .filter(|d| d.bus == Bus::Memory)
                    .count();
                fact(
                    &mut lines,
                    "Memory slots",
                    format!("{used} of {slots} used"),
                );
            }
            fact(
                &mut lines,
                "Form",
                if board.portable {
                    "portable".into()
                } else {
                    "desktop board".into()
                },
            );
            lines.push(Line::from(""));
            lines.push(Line::from(Span::styled(
                format!(
                    "{} {} {} {}",
                    pad("SLOT", 14),
                    pad("KIND", 8),
                    pad("LANES", 8),
                    "STATE · LANES FROM"
                ),
                st(FAINT),
            )));
            let bottlenecks = app.sub_of(View::Board) == 1;
            if bottlenecks {
                lines.push(Line::from(Span::styled(
                    "Slots in use on chipset lanes, and slow devices below.",
                    st(DIM),
                )));
            }
            for slot in board.slots.iter().filter(|slot| {
                !bottlenecks
                    || (slot.in_use
                        && matches!(slot.lanes_from, Some(plugged_core::LaneSource::Chipset)))
            }) {
                let kind = format!("{:?}", slot.kind).to_uppercase();
                let state = if slot.in_use { "IN USE" } else { "FREE" };
                let from = slot
                    .lanes_from
                    .map(|s| format!(" · {}", s.label()))
                    .unwrap_or_default();
                lines.push(Line::from(vec![
                    Span::styled(format!("{} ", pad(&slot.name, 13)), st(FG)),
                    Span::styled(format!("{} ", pad(&kind, 7)), st(DIM)),
                    Span::styled(format!("{} ", pad(&format!("x{}", slot.width), 7)), st(FG)),
                    Span::styled(
                        format!("{state}{from}"),
                        if slot.in_use { st(DIM) } else { bold(BRIGHT) },
                    ),
                ]));
            }
            if !board.headers.is_empty() {
                lines.push(Line::from(""));
                lines.push(Line::from(Span::styled("HEADERS", st(FAINT))));
                for h in &board.headers {
                    lines.push(Line::from(Span::styled(format!("· {h}"), st(DIM))));
                }
            }
        }
        None => {
            lines.push(Line::from(Span::styled(
                "The firmware did not report board details.",
                st(DIM),
            )));
        }
    }
    lines.push(Line::from(""));
    lines.push(Line::from(Span::styled("PCIe LANE SOURCES", st(FAINT))));
    for d in app
        .snap
        .connected()
        .filter(|d| d.lanes_from.is_some() && (app.sub_of(View::Board) == 0 || d.is_slow()))
    {
        let speed = d
            .running
            .map(|s| format!(" · {}", s.short()))
            .unwrap_or_default();
        lines.push(Line::from(Span::styled(
            format!(
                "{} {} — {}{speed}",
                pad(d.lanes_from.map(|s| s.label()).unwrap_or(""), 8),
                d.slot.as_deref().unwrap_or(""),
                d.name
            ),
            st(FG),
        )));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(" BOARD ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        area,
    );
}

fn draw_log(frame: &mut Frame, app: &App, area: Rect) {
    record_detail(app, area);
    let mut lines: Vec<Line> = Vec::new();
    for note in &app.snap.notes {
        lines.push(Line::from(Span::styled(format!("NOTE · {note}"), st(DIM))));
    }
    if !app.snap.notes.is_empty() {
        lines.push(Line::from(""));
    }
    let log_lines = app.filtered_log();
    if log_lines.is_empty() {
        lines.push(Line::from(Span::styled(
            "No connect / disconnect / speed-change events yet this session.",
            st(DIM),
        )));
        lines.push(Line::from(Span::styled(
            "Plug something in or out — the watcher rescans live.",
            st(DIM),
        )));
    }
    let visible = area.height.saturating_sub(2) as usize;
    let start = log_lines.len().saturating_sub(visible.max(1));
    for line in log_lines.iter().skip(start) {
        lines.push(Line::from(Span::styled((*line).clone(), st(FG))));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(" LOG ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false }),
        area,
    );
}

fn care_badge(care: Care) -> (&'static str, Style) {
    match care {
        Care::Safe => ("SAFE", bold(OK)),
        Care::Careful => ("CAREFUL", bold(WARN)),
        Care::Leave => ("LEAVE", st(FAINT)),
    }
}

fn care_help(care: Care) -> &'static str {
    match care {
        Care::Safe => "Safe to remove: Windows sets it up again if it comes back.",
        Care::Careful => {
            "Careful: removing it can lose a setting (fixed IP, drive letter, COM port, pairing)."
        }
        Care::Leave => "Leave it alone: part of the computer or of Windows.",
    }
}

fn draw_leftovers(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let inner_w = list_area.width.saturating_sub(2) as usize;

    if app.leftovers.is_none() {
        let dots = ".".repeat((app.tick / 4 % 4) as usize);
        let msg = if app.leftovers_loading {
            format!("READING WHAT WINDOWS REMEMBERS{dots}")
        } else {
            "PRESS r TO READ LEFTOVERS".to_string()
        };
        frame.render_widget(
            Paragraph::new(msg)
                .block(block(" LEFTOVERS ".into()))
                .style(bold(BRIGHT))
                .alignment(Alignment::Center),
            list_area,
        );
        frame.render_widget(
            Paragraph::new(
                "Devices Windows remembers that aren't connected, paired Bluetooth that isn't connected, and old driver packages.\n\nPlugged never removes anything: each row shows the command to run yourself.",
            )
            .block(block(" DETAIL ".into()))
            .style(st(DIM))
            .wrap(Wrap { trim: false }),
            detail_area,
        );
        return;
    }

    let l = app.leftovers.as_ref().unwrap();
    let rows = app.filtered_leftovers();

    // Display lines: section headers interleaved with selectable rows.
    enum Disp {
        Header(String),
        Row(usize),
    }
    let mut disp: Vec<Disp> = Vec::new();
    let mut last_section = "";
    for (i, row) in rows.iter().enumerate() {
        let section = match row {
            LeftoverRow::Ghost(_) => "DEVICES NOT CONNECTED",
            LeftoverRow::Paired(_) => "BLUETOOTH PAIRED, NOT CONNECTED",
            LeftoverRow::Package(_) => "DRIVER PACKAGES",
        };
        if section != last_section {
            disp.push(Disp::Header(section.to_string()));
            last_section = section;
        }
        disp.push(Disp::Row(i));
    }
    let selected_disp = disp
        .iter()
        .position(|d| matches!(d, Disp::Row(i) if *i == app.selected))
        .unwrap_or(0);
    let (visible, offset) = window(list_area, selected_disp, false);
    {
        let mut hits = app.hits.borrow_mut();
        for (pos, d) in disp.iter().skip(offset).take(visible).enumerate() {
            if let Disp::Row(i) = d {
                let y = list_area.y.saturating_add(1 + pos as u16);
                if y < list_area
                    .y
                    .saturating_add(list_area.height.saturating_sub(1))
                {
                    hits.rows.push((
                        HitRect {
                            x: list_area.x.saturating_add(1),
                            y,
                            width: list_area.width.saturating_sub(2),
                            height: 1,
                        },
                        *i,
                    ));
                }
            }
        }
    }
    record_detail(app, detail_area);

    let name_w = inner_w.saturating_sub(5 + 10 + 16).max(14);
    let mut lines: Vec<Line> = Vec::new();
    for d in disp.iter().skip(offset).take(visible) {
        match d {
            Disp::Header(text) => {
                lines.push(Line::from(Span::styled(format!("  {text}"), st(FAINT))))
            }
            Disp::Row(i) => {
                let row = rows[*i];
                let selected = *i == app.selected;
                let (badge, badge_style) = care_badge(app.leftover_care(row));
                let (name, kind) = match row {
                    LeftoverRow::Ghost(g) => (l.ghosts[g].name.clone(), l.ghosts[g].class.clone()),
                    LeftoverRow::Paired(p) => (
                        l.paired[p].name.clone(),
                        l.paired[p]
                            .kind
                            .clone()
                            .unwrap_or_else(|| "Bluetooth".into()),
                    ),
                    LeftoverRow::Package(p) => (
                        format!(
                            "{} · {}",
                            l.packages[p].inf,
                            l.packages[p].provider.as_deref().unwrap_or("Unknown maker")
                        ),
                        l.packages[p].usage(),
                    ),
                };
                let text_style = if selected { reversed() } else { st(FG) };
                lines.push(Line::from(vec![
                    Span::styled(if selected { " ▶ " } else { "   " }, text_style),
                    Span::styled(
                        format!("{} ", pad(badge, 8)),
                        if selected { reversed() } else { badge_style },
                    ),
                    Span::styled(format!("{} ", pad(&name, name_w)), text_style),
                    Span::styled(
                        pad(&kind, inner_w.saturating_sub(5 + 9 + name_w + 1)),
                        if selected { reversed() } else { st(DIM) },
                    ),
                ]));
            }
        }
    }
    if rows.is_empty() {
        let msg = if cfg!(windows) || app.demo {
            "   ● NOTHING LEFT OVER"
        } else {
            "   Only Windows keeps devices and drivers that aren't connected."
        };
        lines.push(Line::from(Span::styled(msg, bold(FG))));
    }
    for note in &l.notes {
        lines.push(Line::from(Span::styled(
            format!("  NOTE · {note}"),
            st(DIM),
        )));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(" LEFTOVERS ({}) ", rows.len())))
            .style(st(FG)),
        list_area,
    );

    // Detail panel.
    let mut detail: Vec<Line> = Vec::new();
    if let Some(row) = app.selected_leftover() {
        let care = app.leftover_care(row);
        let (badge, badge_style) = care_badge(care);
        match row {
            LeftoverRow::Ghost(g) => {
                let g = &l.ghosts[g];
                detail.push(Line::from(Span::styled(g.name.clone(), bold(ACCENT))));
                detail.push(Line::from(Span::styled(
                    "Device Windows remembers, not connected",
                    st(DIM),
                )));
                detail.push(Line::from(""));
                detail.push(Line::from(Span::styled(format!(" {badge} "), badge_style)));
                detail.push(Line::from(Span::styled(care_help(care), st(FG))));
                detail.push(Line::from(""));
                fact(&mut detail, "Class", g.class.clone());
                if let Some(seen) = &g.last_seen {
                    fact(&mut detail, "Last seen", seen.clone());
                }
            }
            LeftoverRow::Paired(p) => {
                let p = &l.paired[p];
                detail.push(Line::from(Span::styled(p.name.clone(), bold(ACCENT))));
                detail.push(Line::from(Span::styled(
                    "Paired Bluetooth, not connected",
                    st(DIM),
                )));
                detail.push(Line::from(""));
                detail.push(Line::from(Span::styled(format!(" {badge} "), badge_style)));
                detail.push(Line::from(Span::styled(care_help(care), st(FG))));
                detail.push(Line::from(""));
                if let Some(kind) = &p.kind {
                    fact(&mut detail, "Kind", kind.clone());
                }
                fact(&mut detail, "Address", p.address.clone());
                if let Some(seen) = &p.last_connected {
                    fact(&mut detail, "Last connected", seen.clone());
                }
                detail.push(Line::from(""));
                detail.push(Line::from(Span::styled(
                    "Remove it in Settings › Bluetooth & devices.",
                    st(FG),
                )));
            }
            LeftoverRow::Package(p) => {
                let p = &l.packages[p];
                detail.push(Line::from(Span::styled(
                    format!(
                        "{} · {}",
                        p.inf,
                        p.provider.as_deref().unwrap_or("Unknown maker")
                    ),
                    bold(BRIGHT),
                )));
                detail.push(Line::from(Span::styled("Driver package", st(DIM))));
                detail.push(Line::from(""));
                detail.push(Line::from(Span::styled(format!(" {badge} "), badge_style)));
                detail.push(Line::from(Span::styled(care_help(care), st(FG))));
                detail.push(Line::from(""));
                if let Some(class) = &p.class {
                    fact(&mut detail, "Class", class.clone());
                }
                if let Some(version) = &p.version {
                    fact(&mut detail, "Version", version.clone());
                }
                if let Some(date) = &p.date {
                    fact(&mut detail, "Date", date.clone());
                }
                fact(&mut detail, "Usage", p.usage());
            }
        }
        if let Some(cmd) = app.selected_leftover_command() {
            detail.push(Line::from(""));
            detail.push(Line::from(Span::styled(
                "REMOVE IT YOURSELF (admin terminal)",
                st(FAINT),
            )));
            detail.push(Line::from(Span::styled(cmd, bold(FG))));
            detail.push(Line::from(Span::styled(
                "c copies the command. Plugged never removes anything.",
                st(DIM),
            )));
        }
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" LEFTOVER ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_fleet(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let inner_w = list_area.width.saturating_sub(2) as usize;

    if app.fleet_dir.is_none() && !app.demo {
        let text = vec![
            Line::from(Span::styled(
                "MANY COMPUTERS, ONE VIEW — NO SERVER",
                bold(BRIGHT),
            )),
            Line::from(""),
            Line::from("Pick a folder every computer can reach: a network"),
            Line::from("share, NFS, Syncthing, a synced drive folder."),
            Line::from(""),
            Line::from("Each computer writes its report there as <host>.json;"),
            Line::from("this view reads them all, worst first."),
            Line::from(""),
            Line::from(Span::styled("Press f and type the folder path.", bold(FG))),
            Line::from(Span::styled(
                "Then s shares this computer's report there.",
                st(DIM),
            )),
            Line::from(""),
            Line::from(Span::styled(
                "Nothing is sent anywhere by Plugged itself. The folder",
                st(DIM),
            )),
            Line::from(Span::styled(
                "is saved in Plugged's settings.json, shared with the",
                st(DIM),
            )),
            Line::from(Span::styled("upstream app.", st(DIM))),
        ];
        frame.render_widget(
            Paragraph::new(text)
                .block(block(" FLEET ".into()))
                .style(st(FG))
                .wrap(Wrap { trim: false }),
            list_area,
        );
        frame.render_widget(
            Paragraph::new(
                "On another computer, either open Plugged TUI, set the same folder and turn sharing on with s — or run once:\n\n  plugged-tui report --json --to <folder>",
            )
            .block(block(" DETAIL ".into()))
            .style(st(DIM))
            .wrap(Wrap { trim: false }),
            detail_area,
        );
        return;
    }

    let hosts = app.filtered_fleet();
    let dir_line = if app.demo {
        "DEMO FOLDER".to_string()
    } else {
        app.fleet_dir.clone().unwrap_or_default()
    };
    let share = if app.fleet_share {
        "SHARE ON"
    } else {
        "SHARE OFF"
    };
    let mut lines: Vec<Line> = vec![Line::from(vec![
        Span::styled(
            format!("  {} ", trunc(&dir_line, inner_w.saturating_sub(16))),
            st(FAINT),
        ),
        Span::styled(
            share,
            if app.fleet_share {
                bold(BRIGHT)
            } else {
                st(DIM)
            },
        ),
    ])];
    if app.fleet.is_none() {
        let dots = ".".repeat((app.tick / 4 % 4) as usize);
        lines.push(Line::from(Span::styled(
            format!("  READING REPORTS{dots}"),
            bold(BRIGHT),
        )));
    }
    let host_w = inner_w.saturating_sub(5 + 15 + 13 + 13).max(14);
    let (visible, offset) = window(list_area, app.selected + 1, false);
    record_rows(
        app,
        list_area,
        1,
        &(offset..hosts.len().min(offset + visible.saturating_sub(1))).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    for (i, h) in hosts
        .iter()
        .enumerate()
        .skip(offset)
        .take(visible.saturating_sub(1))
    {
        let selected = i == app.selected;
        let bad = h.count(Severity::Bad);
        let warn = h.count(Severity::Warn);
        let stale = now_unix().saturating_sub(h.generated_at) > 2 * 86_400;
        let (glyph, glyph_style, status) = if bad > 0 {
            ("!", bad_rev(), format!("{bad} problems"))
        } else if warn > 0 {
            ("▲", bold(WARN), format!("{warn} warnings"))
        } else {
            ("●", st(DIM), "OK".to_string())
        };
        let text_style = if selected { reversed() } else { st(FG) };
        let dim_style = if selected { reversed() } else { st(DIM) };
        lines.push(Line::from(vec![
            Span::styled(if selected { " ▶ " } else { "   " }, text_style),
            Span::styled(
                format!("{glyph} "),
                if selected { reversed() } else { glyph_style },
            ),
            Span::styled(
                format!("{} ", pad(&h.host, host_w)),
                if selected { reversed() } else { bold(FG) },
            ),
            Span::styled(
                format!("{} ", pad(&status, 14)),
                if selected {
                    reversed()
                } else if bad + warn > 0 {
                    bold(BRIGHT)
                } else {
                    st(DIM)
                },
            ),
            Span::styled(
                format!("{} ", pad(&format!("{} devices", h.devices), 12)),
                dim_style,
            ),
            Span::styled(
                pad(&fleet_age(h.generated_at), 12),
                if selected {
                    reversed()
                } else if stale {
                    bold(BRIGHT)
                } else {
                    st(FAINT)
                },
            ),
        ]));
    }
    if app.fleet.is_some() && hosts.is_empty() {
        lines.push(Line::from(Span::styled(
            "  NO REPORTS IN THIS FOLDER YET",
            bold(FG),
        )));
        lines.push(Line::from(Span::styled(
            "  s shares this computer's report here.",
            st(DIM),
        )));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(
                " FLEET ({}) ",
                app.fleet.as_ref().map_or(0, |f| f.len())
            )))
            .style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(h) = app.selected_host() {
        detail.push(Line::from(Span::styled(h.host.clone(), bold(ACCENT))));
        if h.host == app.host {
            detail.push(Line::from(Span::styled("this computer", st(DIM))));
        }
        detail.push(Line::from(""));
        fact(&mut detail, "Devices", h.devices.to_string());
        fact(&mut detail, "Reported", fleet_age(h.generated_at));
        if !h.plugged.is_empty() {
            fact(&mut detail, "Plugged", h.plugged.clone());
        }
        detail.push(Line::from(""));
        if h.issues.is_empty() {
            detail.push(Line::from(Span::styled(
                "● No issues — every link at full speed.",
                bold(FG),
            )));
        }
        for issue in &h.issues {
            let style = match issue.severity {
                Severity::Bad => reversed(),
                Severity::Warn => bold(BRIGHT),
                Severity::Info => st(INFO),
            };
            detail.push(Line::from(Span::styled(
                format!(" [{}] {} ", issue.kind.label(), issue.title),
                style,
            )));
            detail.push(Line::from(Span::styled(issue.advice.clone(), st(FG))));
            detail.push(Line::from(""));
        }
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" COMPUTER ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_apps(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let inner_w = list_area.width.saturating_sub(2) as usize;
    let rows = app.app_rows();
    let name_w = inner_w.saturating_sub(5 + 9 + 11 + 12).max(16);
    let (visible, offset) = window(list_area, app.selected + 1, false);
    record_rows(
        app,
        list_area,
        1,
        &(offset..rows.len().min(offset + visible.saturating_sub(1))).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    let mut lines: Vec<Line> = vec![Line::from(Span::styled(
        format!(
            "    {} {} {} {}",
            pad("APP", name_w),
            pad("CPU %", 8),
            pad("MEMORY", 10),
            if app.procs_grouped {
                "PROCESSES"
            } else {
                "PID"
            }
        ),
        st(FAINT),
    ))];
    for (i, row) in rows
        .iter()
        .enumerate()
        .skip(offset)
        .take(visible.saturating_sub(1))
    {
        let selected = i == app.selected;
        let text_style = if selected { reversed() } else { st(FG) };
        let dim_style = if selected { reversed() } else { st(DIM) };
        let count = if row.pids.len() > 1 {
            format!("× {}", row.pids.len())
        } else {
            row.pids[0].to_string()
        };
        let lock = if row.protected.is_some() { "■" } else { " " };
        lines.push(Line::from(vec![
            Span::styled(if selected { " ▶ " } else { "   " }, text_style),
            Span::styled(
                format!("{lock} "),
                if selected { reversed() } else { st(FAINT) },
            ),
            Span::styled(
                format!("{} ", pad(&row.name, name_w)),
                if selected { reversed() } else { bold(FG) },
            ),
            Span::styled(
                format!("{} ", pad(&format!("{:.1}", row.cpu), 8)),
                if selected {
                    reversed()
                } else if row.cpu >= 50.0 {
                    bold(BRIGHT)
                } else {
                    st(FG)
                },
            ),
            Span::styled(
                format!("{} ", pad(&crate::apps::fmt_mem(row.mem), 10)),
                dim_style,
            ),
            Span::styled(pad(&count, 11), dim_style),
        ]));
    }
    if rows.is_empty() {
        lines.push(Line::from(Span::styled(
            "  READING PROCESSES…",
            bold(BRIGHT),
        )));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(
                " APPS RUNNING ({}) · {} · SORT {} ",
                app.procs.len(),
                if app.procs_grouped {
                    "GROUPED"
                } else {
                    "EACH PROCESS"
                },
                app.procs_sort.label()
            )))
            .style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(row) = app.selected_app() {
        detail.push(Line::from(Span::styled(row.name.clone(), bold(ACCENT))));
        detail.push(Line::from(""));
        fact(&mut detail, "CPU", format!("{:.1} % of one core", row.cpu));
        fact(&mut detail, "Memory", crate::apps::fmt_mem(row.mem));
        fact(&mut detail, "Status", row.status.clone());
        fact(
            &mut detail,
            "Processes",
            row.pids
                .iter()
                .map(|p| p.to_string())
                .collect::<Vec<_>>()
                .join(", "),
        );
        if let Some(parent) = row.parent {
            fact(&mut detail, "Parent PID", parent.to_string());
        }
        if let Some(exe) = &row.exe {
            fact(&mut detail, "Program", exe.clone());
        }
        detail.push(Line::from(""));
        if let Some(why) = row.protected {
            detail.push(Line::from(Span::styled(
                format!("■ Protected ({why}) — End task is disabled for it."),
                st(DIM),
            )));
        } else {
            detail.push(Line::from(Span::styled(
                "K / Del ends this task (asks first).",
                bold(FG),
            )));
            detail.push(Line::from(Span::styled(
                "Unsaved work in it will be lost.",
                st(DIM),
            )));
        }
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled(
            "t grouped/each · o sort · / find · r refresh",
            st(FAINT),
        )));
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" APP ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_kill_confirm(frame: &mut Frame, app: &App, area: Rect) {
    let Some((name, targets)) = &app.confirm_kill else {
        return;
    };
    let rect = centered(area, 62, 9);
    record_confirm(app, rect, 4, "END TASK");
    frame.render_widget(Clear, rect);
    let text = vec![
        Line::from(Span::styled(format!("End task: {name}?"), bold(BRIGHT))),
        Line::from(""),
        Line::from(Span::styled(
            format!(
                "{} process(es) will be terminated. Unsaved work will be lost.",
                targets.len()
            ),
            st(FG),
        )),
        Line::from(""),
        Line::from(Span::styled("  [Y] END TASK        [N] CANCEL", bold(FG))),
    ];
    frame.render_widget(
        Paragraph::new(text)
            .block(
                Block::default()
                    .borders(Borders::ALL)
                    .border_type(BorderType::Double)
                    .border_style(st(FG))
                    .title(Span::styled(" END TASK ", bold(BRIGHT)))
                    .style(st(FG)),
            )
            .style(st(FG))
            .alignment(Alignment::Center)
            .wrap(Wrap { trim: false }),
        rect,
    );
}

fn draw_net(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let inner_w = list_area.width.saturating_sub(2) as usize;
    let rows = app.net_rows();
    let app_w = inner_w.saturating_sub(4 + 6 + 26 + 10 + 8).max(14);
    let (visible, offset) = window(list_area, app.selected + 1, false);
    record_rows(
        app,
        list_area,
        1,
        &(offset..rows.len().min(offset + visible.saturating_sub(1))).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    let mut lines: Vec<Line> = vec![Line::from(Span::styled(
        format!(
            "    {} {} {} {} {}",
            pad("APP", app_w),
            pad("PROTO", 5),
            pad("ENDPOINT", 25),
            pad("SEEN", 9),
            "OPEN"
        ),
        st(FAINT),
    ))];
    for (i, row) in rows
        .iter()
        .enumerate()
        .skip(offset)
        .take(visible.saturating_sub(1))
    {
        let selected = i == app.selected;
        let dim_style = if selected { reversed() } else { st(DIM) };
        lines.push(Line::from(vec![
            Span::styled(
                if selected { " ▶ " } else { "   " },
                if selected { reversed() } else { st(FG) },
            ),
            Span::styled(
                format!("{} ", pad(&row.app, app_w)),
                if selected { reversed() } else { bold(FG) },
            ),
            Span::styled(format!("{} ", pad(row.proto, 5)), dim_style),
            Span::styled(
                format!("{} ", pad(&row.endpoint, 25)),
                if selected {
                    reversed()
                } else if row.listening {
                    bold(BRIGHT)
                } else {
                    st(FG)
                },
            ),
            Span::styled(
                format!("{} ", pad(&format!("{}×", row.count), 9)),
                if selected { reversed() } else { bold(BRIGHT) },
            ),
            Span::styled(
                if row.now > 0 {
                    row.now.to_string()
                } else {
                    "—".into()
                },
                dim_style,
            ),
        ]));
    }
    if rows.is_empty() {
        lines.push(Line::from(Span::styled("  READING SOCKETS…", bold(BRIGHT))));
    }
    let open_ports = rows.iter().filter(|r| r.listening && r.now > 0).count();
    frame.render_widget(
        Paragraph::new(lines)
            .block(block(format!(
                " OPEN PORTS & CONNECTIONS · {} LISTENING · {} ",
                open_ports,
                app.net_filter.label()
            )))
            .style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(row) = app.selected_net() {
        detail.push(Line::from(Span::styled(row.app.clone(), bold(ACCENT))));
        detail.push(Line::from(""));
        fact(&mut detail, "Protocol", row.proto.to_string());
        fact(&mut detail, "Endpoint", row.endpoint.clone());
        fact(
            &mut detail,
            "Kind",
            if row.listening {
                "open port (listening)".into()
            } else {
                "outgoing connection".into()
            },
        );
        fact(
            &mut detail,
            "Interactions",
            format!("{}× since Plugged TUI started", row.count),
        );
        fact(&mut detail, "Open now", row.now.to_string());
        fact(&mut detail, "First seen", row.first.clone());
        fact(&mut detail, "Last seen", row.last.clone());
        if !row.pids.is_empty() {
            fact(
                &mut detail,
                "PIDs",
                row.pids
                    .iter()
                    .map(|p| p.to_string())
                    .collect::<Vec<_>>()
                    .join(", "),
            );
        }
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled(
            "Logged once per app + endpoint;",
            st(DIM),
        )));
        detail.push(Line::from(Span::styled(
            "repeat talks only raise the × count.",
            st(DIM),
        )));
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled(
            "l all/listen/outgoing · o sort · / find · r refresh",
            st(FAINT),
        )));
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" CONNECTION ".into()))
            .style(st(FG))
            .wrap(Wrap { trim: false })
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn centered(area: Rect, w: u16, h: u16) -> Rect {
    let w = w.min(area.width.saturating_sub(4));
    let h = h.min(area.height.saturating_sub(4));
    Rect {
        x: area.x + (area.width - w) / 2,
        y: area.y + (area.height - h) / 2,
        width: w,
        height: h,
    }
}

fn draw_lan(frame: &mut Frame, app: &App, area: Rect) {
    let (list_area, detail_area) = split_body(area);
    let hosts = app.filtered_lan();
    let inner_w = list_area.width.saturating_sub(2) as usize;
    // marker+glyph (4) · ip (16) · kind (12) · ping (8) · services rest
    let name_w = inner_w.saturating_sub(5 + 16 + 13 + 8 + 18).max(12);
    let (visible, offset) = window(list_area, app.selected, true);
    record_rows(
        app,
        list_area,
        1,
        &(offset..hosts.len().min(offset + visible)).collect::<Vec<_>>(),
    );
    record_detail(app, detail_area);
    let mut lines: Vec<Line> = vec![Line::from(Span::styled(
        format!(
            "    {} {} {} {} {}",
            pad("IP", 15),
            pad("HOSTNAME", name_w),
            pad("KIND", 12),
            pad("PING", 7),
            "SERVICES"
        ),
        st(FAINT),
    ))];
    for (i, h) in hosts.iter().enumerate().skip(offset).take(visible) {
        let selected = i == app.selected;
        let text_style = if selected { reversed() } else { st(FG) };
        let name = if h.hostname.is_empty() {
            "—".to_string()
        } else {
            h.hostname.clone()
        };
        let ping = match h.ping_ms {
            Some(v) if v < 1.0 => "<1ms".to_string(),
            Some(v) => format!("{v:.0}ms"),
            None => "—".to_string(),
        };
        lines.push(Line::from(vec![
            Span::styled(if selected { " ▶ " } else { "   " }, text_style),
            Span::styled(
                if h.is_self { "★" } else { "●" },
                if selected { reversed() } else { bold(BRIGHT) },
            ),
            Span::styled(
                format!("{} ", pad(&h.ip.to_string(), 15)),
                if selected { reversed() } else { bold(FG) },
            ),
            Span::styled(format!("{} ", pad(&name, name_w)), text_style),
            Span::styled(
                format!("{} ", pad(h.kind(), 12)),
                if selected { reversed() } else { st(DIM) },
            ),
            Span::styled(
                format!("{} ", pad(&ping, 7)),
                if selected { reversed() } else { st(DIM) },
            ),
            Span::styled(h.services(), if selected { reversed() } else { st(DIM) }),
        ]));
    }
    if hosts.is_empty() {
        lines.push(Line::from(Span::styled(
            if app.lan_loading || app.lan.is_none() {
                "    SCANNING LAN… ping + ARP + SMB/RDP/SSH/web/printer ports"
            } else if app.lan_subnets.is_empty() {
                "    NO LOCAL NETWORK FOUND"
            } else {
                "    NO HOSTS ANSWERED — press r to scan again"
            },
            bold(BRIGHT),
        )));
    }
    let title = if app.lan_subnets.is_empty() {
        format!(" LAN · {} HOSTS ", hosts.len())
    } else {
        format!(
            " LAN {} · {} HOSTS{} ",
            app.lan_subnets.join(" "),
            hosts.len(),
            if app.lan_loading {
                " · SCANNING…"
            } else {
                ""
            }
        )
    };
    frame.render_widget(
        Paragraph::new(lines).block(block(title)).style(st(FG)),
        list_area,
    );

    let mut detail: Vec<Line> = Vec::new();
    if let Some(h) = app.selected_lan() {
        detail.push(Line::from(Span::styled(
            if h.hostname.is_empty() {
                h.ip.to_string()
            } else {
                format!("{} · {}", h.hostname, h.ip)
            },
            bold(BRIGHT),
        )));
        detail.push(Line::from(""));
        fact(&mut detail, "IP address", h.ip.to_string());
        fact(&mut detail, "Kind", h.kind().to_string());
        if !h.hostname.is_empty() {
            fact(&mut detail, "Hostname", h.hostname.clone());
        }
        if !h.mac.is_empty() {
            fact(&mut detail, "MAC", h.mac.clone());
        }
        if !h.vendor.is_empty() {
            fact(&mut detail, "Maker", h.vendor.clone());
        }
        fact(
            &mut detail,
            "Ping",
            match h.ping_ms {
                Some(v) if v < 1.0 => "<1 ms".into(),
                Some(v) => format!("{v:.0} ms"),
                None => "no reply (found via ARP / open port)".into(),
            },
        );
        if h.ports.is_empty() {
            fact(&mut detail, "Open ports", "none of the probed ports".into());
        } else {
            for port in &h.ports {
                let name = crate::lan::PROBE_PORTS
                    .iter()
                    .find(|(n, _)| n == port)
                    .map(|(_, name)| *name)
                    .unwrap_or("");
                fact(&mut detail, &format!("Port {port}"), name.to_string());
            }
        }
        detail.push(Line::from(""));
        detail.push(Line::from(Span::styled(
            "Found by ping, ARP table, or an open",
            st(DIM),
        )));
        detail.push(Line::from(Span::styled(
            "SMB/RDP/SSH/web/printer port. r rescans.",
            st(DIM),
        )));
        detail.push(Line::from(Span::styled("★ = this PC", st(FAINT))));
    }
    frame.render_widget(
        Paragraph::new(detail)
            .block(block(" HOST ".into()))
            .style(st(FG))
            .scroll((app.detail_scroll, 0)),
        detail_area,
    );
}

fn draw_help(frame: &mut Frame, app: &App, area: Rect) {
    let rect = centered(area, 80, 25);
    app.hits.borrow_mut().help = Some(hit(rect));
    frame.render_widget(Clear, rect);
    let text = vec![
        Line::from(Span::styled("KEYS", bold(INFO))),
        Line::from(""),
        Line::from("  ↑↓ / j k      move            PgUp PgDn   page"),
        Line::from("  g / G         first / last    Shift+J/K   scroll detail"),
        Line::from(
            "  Tab / Shift+Tab  view: Devices Issues Ports Printers Leftovers Fleet Apps Net Board Log",
        ),
        Line::from("  Shift+P/N/R/L  jump to Apps / Net / Printers / LAN scan"),
        Line::from("  1-9           sub-item of this view (row under the tabs)"),
        Line::from("  b / B         cycle sub-item  /           find box"),
        Line::from("  r / F5        rescan now      h           show hidden"),
        Line::from("  Enter         issue → device / rename printer (Printers view)"),
        Line::from("  x             export report .md"),
        Line::from("  E             safe eject      c           copy remove command"),
        Line::from("  f / s         Fleet folder / share this computer (Fleet view)"),
        Line::from("  K / Del       end task, asks first (Apps view; t group, o sort)"),
        Line::from("  l / o         all/listen/outgoing/udp / sort (Net view)"),
        Line::from("  mouse         click tab / sub-item / row; wheel scrolls;"),
        Line::from("                double-click row = Enter action (Apps: end task)"),
        Line::from("  m             mouse on/off (off = select/copy text)"),
        Line::from("  ?             this help (click closes)"),
        Line::from("  q / Esc       quit / clear"),
        Line::from(""),
        Line::from(Span::styled("FIND SYNTAX", bold(INFO))),
        Line::from(""),
        Line::from("  bus:usb  kind:storage  is:slow  is:problem"),
        Line::from("  is:removable  is:off  speed:<5g  -bus:bluetooth"),
        Line::from("  plain words match name, maker, IDs, issue text"),
        Line::from(""),
        Line::from(Span::styled(
            "Actions ask first: safe eject, End task, printer rename",
            st(DIM),
        )),
        Line::from(Span::styled(
            "(rename needs administrator rights on Windows).",
            st(DIM),
        )),
    ];
    frame.render_widget(
        Paragraph::new(text)
            .block(
                Block::default()
                    .borders(Borders::ALL)
                    .border_type(BorderType::Double)
                    .border_style(st(FG))
                    .title(Span::styled(" HELP ", bold(BRIGHT)))
                    .style(st(FG)),
            )
            .style(st(FG)),
        rect,
    );
}

fn draw_eject_confirm(frame: &mut Frame, app: &App, area: Rect) {
    let rect = centered(area, 56, 7);
    record_confirm(app, rect, 2, "EJECT");
    frame.render_widget(Clear, rect);
    let name = app
        .selected_device()
        .map(|d| d.name.clone())
        .unwrap_or_default();
    let text = vec![
        Line::from(Span::styled(format!("Safe-eject {name}?"), bold(BRIGHT))),
        Line::from(""),
        Line::from(Span::styled("  [Y] EJECT        [N] CANCEL", st(FG))),
    ];
    frame.render_widget(
        Paragraph::new(text)
            .block(
                Block::default()
                    .borders(Borders::ALL)
                    .border_type(BorderType::Double)
                    .border_style(st(FG))
                    .title(Span::styled(" SAFE EJECT ", bold(BRIGHT)))
                    .style(st(FG)),
            )
            .style(st(FG))
            .alignment(Alignment::Center),
        rect,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use ratatui::{backend::TestBackend, Terminal};

    fn render(app: &App, w: u16, h: u16) -> (String, Vec<Color>) {
        let backend = TestBackend::new(w, h);
        let mut terminal = Terminal::new(backend).unwrap();
        terminal.draw(|f| draw(f, app)).unwrap();
        let buffer = terminal.backend().buffer().clone();
        let mut text = String::new();
        let mut colors = Vec::new();
        for y in 0..h {
            for x in 0..w {
                let cell = &buffer[(x, y)];
                text.push_str(cell.symbol());
                colors.push(cell.fg);
            }
            text.push('\n');
        }
        (text, colors)
    }

    fn demo_app() -> App {
        let mut app = App::new(true);
        app.rescan("DEMO");
        app
    }

    #[test]
    fn devices_frame_uses_arcade_palette_only() {
        let app = demo_app();
        let (text, colors) = render(&app, 132, 38);
        assert!(text.contains("PLUGGED TUI"), "{text}");
        assert!(text.contains("DEVICES"), "{text}");
        assert!(text.contains("Samsung SSD 990 PRO"), "{text}");
        assert!(
            text.contains("FULL SPEED") || text.contains("SLOW"),
            "{text}"
        );
        let palette = [BG, FG, BRIGHT, DIM, FAINT, ACCENT, OK, WARN, BAD, INFO];
        for color in colors {
            assert!(palette.contains(&color), "off-palette color {color:?}");
        }
    }

    #[test]
    fn issues_and_board_frames() {
        let mut app = demo_app();
        app.view = View::Issues;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("ISSUES"), "{text}");
        assert!(text.contains("WHAT TO TRY"), "{text}");
        app.view = View::Board;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("B850"), "{text}");
        assert!(text.contains("PCIE1"), "{text}");
        app.view = View::Ports;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("FREE"), "{text}");
    }

    #[test]
    fn leftovers_frame() {
        let mut app = demo_app();
        app.load_leftovers_sync();
        app.view = View::Leftovers;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("LEFTOVERS"), "{text}");
        assert!(text.contains("DEVICES NOT CONNECTED"), "{text}");
        assert!(text.contains("SAFE"), "{text}");
        assert!(text.contains("pnputil /remove-device"), "{text}");
        assert!(text.contains("DRIVER PACKAGES"), "{text}");
    }

    #[test]
    fn fleet_frame() {
        let mut app = demo_app();
        app.load_fleet_sync();
        app.view = View::Fleet;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("FLEET"), "{text}");
        assert!(text.contains("DESKTOP-DEMO"), "{text}");
        assert!(text.contains("problems"), "{text}");
        assert!(text.contains("NAS-DEMO"), "{text}");
    }

    #[test]
    fn apps_frame() {
        let mut app = demo_app();
        app.refresh_apps();
        app.view = View::Apps;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("APPS RUNNING"), "{text}");
        assert!(text.contains("chrome.exe"), "{text}");
        assert!(
            text.contains("End task") || text.contains("ends this task"),
            "{text}"
        );
    }

    #[test]
    fn net_frame() {
        let mut app = demo_app();
        for _ in 0..3 {
            app.refresh_net();
        }
        app.view = View::Net;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("OPEN PORTS"), "{text}");
        assert!(text.contains("LISTEN :8080"), "{text}");
        assert!(text.contains('×'), "{text}");
    }

    #[test]
    fn sub_row_changes_per_view() {
        let mut app = demo_app();
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("1 ALL"), "{text}");
        assert!(text.contains("2 USB"), "{text}");
        assert!(text.contains("9 System"), "{text}");
        app.view = View::Issues;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("2 SLOW LINKS"), "{text}");
        app.view = View::Net;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("4 UDP"), "{text}");
        app.view = View::Log;
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("3 ERRORS"), "{text}");
    }

    #[test]
    fn sub_row_placeholder_when_no_sub_items() {
        let spans = sub_spans(&[], 0);
        assert_eq!(spans.len(), 1);
        assert_eq!(spans[0].content.as_ref(), " --- ");
    }

    #[test]
    fn lan_frame() {
        let mut app = demo_app();
        app.view = View::Lan;
        app.load_lan_sync();
        let (text, _) = render(&app, 132, 38);
        assert!(text.contains("LAN 192.168.1.0/24"), "{text}");
        assert!(text.contains("DESKTOP-DEMO"), "{text}");
        assert!(text.contains("WINDOWS PC"), "{text}");
        assert!(text.contains("2 WINDOWS PC"), "{text}");
        app.select_sub(2);
        assert_eq!(app.filtered_lan().len(), 2, "printers only");
    }

    #[test]
    fn hit_map_matches_rendered_tabs_subs_rows() {
        let app = demo_app();
        let (text, _) = render(&app, 132, 38);
        let hits = app.hits.borrow().clone();
        assert_eq!(hits.tabs.len(), 11, "all tabs clickable: {text}");
        // Tab rects sit on the tab row, in order, without overlap.
        for pair in hits.tabs.windows(2) {
            assert_eq!(pair[0].0.y, pair[1].0.y);
            assert!(pair[0].0.x + pair[0].0.width <= pair[1].0.x);
        }
        assert_eq!(
            hits.tab_at(hits.tabs[3].0.x + 1, hits.tabs[3].0.y),
            Some(View::Printers)
        );
        assert_eq!(hits.subs.len(), 9, "Devices sub-items");
        assert_eq!(hits.sub_at(hits.subs[1].0.x + 1, hits.subs[1].0.y), Some(1));
        assert!(!hits.rows.is_empty(), "device rows recorded");
        assert_eq!(hits.rows[0].1, 0);
        assert_eq!(hits.row_at(hits.rows[0].0.x + 2, hits.rows[0].0.y), Some(0));
        // The recorded row is where the first device name renders.
        let first = &hits.rows[0].0;
        let line = text.lines().nth(first.y as usize).unwrap();
        assert!(
            line.contains("▶"),
            "first row is the selected device: {line}"
        );
        assert!(hits.detail.is_some());
    }

    #[test]
    fn hit_map_follows_resize_and_confirm_buttons() {
        let mut app = demo_app();
        let _ = render(&app, 132, 38);
        let wide_tab_y = app.hits.borrow().tabs[0].0.y;
        let _ = render(&app, 80, 24);
        let hits = app.hits.borrow().clone();
        assert!(hits.tabs.iter().all(|(r, _)| r.x + r.width <= 80));
        assert!(hits.rows.iter().all(|(r, _)| r.y < 24));
        let _ = wide_tab_y;
        app.confirm_rename = Some(("Old".into(), "New".into()));
        let (text, _) = render(&app, 132, 38);
        let hits = app.hits.borrow().clone();
        let yes = hits.confirm_yes.expect("yes rect");
        let no = hits.confirm_no.expect("no rect");
        let line = text.lines().nth(yes.y as usize).unwrap();
        assert!(line.contains("[Y] RENAME"), "{line}");
        assert!(line.contains("[N] CANCEL"), "{line}");
        // Rect x positions land on the button text itself.
        let chars: Vec<char> = line.chars().collect();
        assert_eq!(chars[yes.x as usize + 2], '[');
        assert_eq!(chars[no.x as usize], '[');
    }

    #[test]
    fn small_terminal_does_not_panic() {
        let app = demo_app();
        let _ = render(&app, 50, 14);
        let _ = render(&app, 30, 8);
    }
}
