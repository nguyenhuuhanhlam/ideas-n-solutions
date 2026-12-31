//! ratatui rendering. Every glyph is phosphor green, matching the
//! web CRT Terminal 84: hierarchy comes from green brightness only
//! (#33ff66 body, brighter for emphasis, dimmer for metadata).

use crate::net::FileMeta;
use ratatui::{
    layout::{Constraint, Direction, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, BorderType, Borders, Clear, Paragraph},
    Frame,
};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use unicode_width::UnicodeWidthChar;

pub const BG: Color = Color::Rgb(0x01, 0x0d, 0x05);
pub const FG: Color = Color::Rgb(0x33, 0xff, 0x66);
pub const BRIGHT: Color = Color::Rgb(0x8d, 0xff, 0xab);
pub const DIM: Color = Color::Rgb(0x1e, 0x9e, 0x4a);
pub const FAINT: Color = Color::Rgb(0x0f, 0x5c, 0x2a);

fn style(color: Color) -> Style {
    Style::default().fg(color).bg(BG)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Host,
    Guest,
    System,
}

#[derive(Debug, Clone)]
pub struct Msg {
    pub side: Side,
    pub name: String,
    pub text: String,
    pub time: String,
    pub born: Instant,
    /// Incoming chat reveals with the terminal typing effect.
    pub incoming: bool,
}

impl Msg {
    /// Characters visible now: ~17/s like the web app, but a long
    /// message never takes more than 1.5 s to finish.
    pub fn revealed(&self) -> usize {
        let total = self.text.chars().count();
        if !self.incoming {
            return total;
        }
        let elapsed = self.born.elapsed().as_secs_f64();
        let rate = (total as f64 / 1.5).max(17.0);
        ((elapsed * rate) as usize).min(total)
    }

    pub fn typing(&self) -> bool {
        self.incoming && self.revealed() < self.text.chars().count()
    }
}

#[derive(Debug, Clone)]
pub struct Transfer {
    pub id: String,
    pub name: String,
    pub done: u64,
    pub total: u64,
    pub outgoing: bool,
    pub state: String,
}

pub struct App {
    pub room: String,
    pub my_name: String,
    pub peer_name: Option<String>,
    pub is_host: bool,
    pub status: String,
    pub invite: Option<String>,
    pub messages: Vec<Msg>,
    pub input: Vec<char>,
    pub cursor: usize,
    pub scroll_up: usize,
    pub transfers: Vec<Transfer>,
    pub pending_offer: Option<FileMeta>,
    pub save_dir: PathBuf,
    pub last_type: Instant,
}

impl App {
    pub fn new(room: String, my_name: String, is_host: bool, save_dir: PathBuf) -> Self {
        Self {
            room,
            my_name,
            peer_name: None,
            is_host,
            status: "STARTING".into(),
            invite: None,
            messages: Vec::new(),
            input: Vec::new(),
            cursor: 0,
            scroll_up: 0,
            transfers: Vec::new(),
            pending_offer: None,
            save_dir,
            last_type: Instant::now() - Duration::from_secs(2),
        }
    }

    pub fn now_time() -> String {
        chrono::Local::now().format("%H:%M:%S").to_string()
    }

    pub fn push_system(&mut self, text: impl Into<String>) {
        self.messages.push(Msg {
            side: Side::System,
            name: "SYSTEM".into(),
            text: text.into(),
            time: Self::now_time(),
            born: Instant::now(),
            incoming: false,
        });
        self.scroll_up = 0;
    }

    pub fn push_chat(&mut self, side: Side, name: String, text: String, incoming: bool) {
        self.messages.push(Msg {
            side,
            name,
            text,
            time: Self::now_time(),
            born: Instant::now(),
            incoming,
        });
        if self.scroll_up == 0 {
            // stay pinned to bottom
        }
    }

    pub fn chat_count(&self) -> usize {
        self.messages
            .iter()
            .filter(|m| m.side != Side::System)
            .count()
    }

    pub fn my_side(&self) -> Side {
        if self.is_host {
            Side::Host
        } else {
            Side::Guest
        }
    }

    pub fn peer_side(&self) -> Side {
        if self.is_host {
            Side::Guest
        } else {
            Side::Host
        }
    }

    pub fn upsert_transfer(&mut self, t: Transfer) {
        if let Some(existing) = self
            .transfers
            .iter_mut()
            .find(|x| x.id == t.id && !t.id.is_empty())
        {
            *existing = t;
        } else {
            self.transfers.push(t);
        }
        // Keep only the most recent few lines on screen.
        if self.transfers.len() > 4 {
            self.transfers.drain(..self.transfers.len() - 4);
        }
    }
}

pub fn human_size(bytes: u64) -> String {
    const UNITS: &[&str] = &["B", "KiB", "MiB", "GiB", "TiB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{bytes} B")
    } else {
        format!("{value:.1} {}", UNITS[unit])
    }
}

fn char_width(c: char) -> usize {
    UnicodeWidthChar::width(c).unwrap_or(0)
}

pub fn text_width(s: &str) -> usize {
    s.chars().map(char_width).sum()
}

/// Word wrap to `width` columns; words longer than the width
/// (invite codes) are hard-broken.
pub fn wrap_text(text: &str, width: usize) -> Vec<String> {
    if width == 0 {
        return vec![String::new()];
    }
    let mut lines = Vec::new();
    for paragraph in text.split('\n') {
        let mut line = String::new();
        let mut line_w = 0usize;
        for word in paragraph.split(' ') {
            let word_w = text_width(word);
            if word_w > width {
                // Flush current line, then hard-break the long word.
                if !line.is_empty() {
                    lines.push(std::mem::take(&mut line));
                }
                let mut chunk = String::new();
                let mut chunk_w = 0usize;
                for c in word.chars() {
                    let cw = char_width(c);
                    if chunk_w + cw > width && !chunk.is_empty() {
                        lines.push(std::mem::take(&mut chunk));
                        chunk_w = 0;
                    }
                    chunk.push(c);
                    chunk_w += cw;
                }
                line = chunk;
                line_w = chunk_w;
                continue;
            }
            let sep = if line.is_empty() { 0 } else { 1 };
            if line_w + sep + word_w > width && !line.is_empty() {
                lines.push(std::mem::take(&mut line));
                line_w = 0;
            }
            if !line.is_empty() {
                line.push(' ');
                line_w += 1;
            }
            line.push_str(word);
            line_w += word_w;
        }
        lines.push(line);
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

fn message_lines(app: &App, width: usize) -> Vec<Line<'static>> {
    let bubble = ((width as f64) * 0.72) as usize;
    let bubble = bubble.max(10).min(width);
    let mut lines: Vec<Line<'static>> = Vec::new();
    for msg in &app.messages {
        let right = msg.side == Side::Host;
        let header = format!("[{}] {}", msg.time, msg.name);
        let header_w = text_width(&header);
        let pad = if right {
            width.saturating_sub(header_w)
        } else {
            0
        };
        lines.push(Line::from(vec![
            Span::styled(" ".repeat(pad), style(BG)),
            Span::styled(header, style(DIM)),
        ]));

        let revealed: String = msg.text.chars().take(msg.revealed()).collect();
        let body_color = if msg.side == Side::System { DIM } else { FG };
        let wrapped = wrap_text(&revealed, bubble);
        let last = wrapped.len() - 1;
        for (i, chunk) in wrapped.into_iter().enumerate() {
            let mut spans = Vec::new();
            let chunk_w = text_width(&chunk);
            let extra = if msg.typing() && i == last { 1 } else { 0 };
            if right {
                let pad = width.saturating_sub(chunk_w + extra);
                spans.push(Span::styled(" ".repeat(pad), style(BG)));
            }
            spans.push(Span::styled(chunk, style(body_color)));
            if extra == 1 {
                spans.push(Span::styled(
                    "█",
                    style(BRIGHT).add_modifier(Modifier::BOLD),
                ));
            }
            lines.push(Line::from(spans));
        }
        lines.push(Line::from(Span::styled("", style(BG))));
    }
    lines
}

fn transfer_line(t: &Transfer, width: usize) -> Line<'static> {
    let pct = if t.total == 0 {
        100
    } else {
        (t.done * 100 / t.total).min(100)
    };
    let arrow = if t.outgoing { "SENDING" } else { "RECEIVING" };
    let label = format!(
        "{} {} — {} {} / {} ({}%)",
        arrow,
        t.name,
        t.state,
        human_size(t.done),
        human_size(t.total),
        pct
    );
    let bar_w = width.saturating_sub(text_width(&label) + 3);
    let filled = if bar_w == 0 {
        0
    } else {
        (bar_w as u64 * pct / 100) as usize
    };
    Line::from(vec![
        Span::styled(label, style(DIM)),
        Span::styled(" [", style(FAINT)),
        Span::styled("█".repeat(filled), style(FG)),
        Span::styled("░".repeat(bar_w.saturating_sub(filled)), style(FAINT)),
        Span::styled("]", style(FAINT)),
    ])
}

fn input_line(app: &App, width: usize) -> Line<'static> {
    edit_line(&app.input, app.cursor, app.last_type, width)
}

fn edit_line(input: &[char], cursor: usize, last_type: Instant, width: usize) -> Line<'static> {
    // Block cursor, hard blink 1.06 s like the web app; solid while
    // typing and for 0.6 s after the last keystroke.
    let solid = last_type.elapsed() < Duration::from_millis(600)
        || (last_type.elapsed().as_millis() % 1060) < 530;
    let cursor_style = if solid {
        Style::default().fg(BG).bg(FG)
    } else {
        style(FG)
    };

    // Horizontal scroll so the cursor stays visible.
    let mut start = 0usize;
    let mut w = 0usize;
    for (i, c) in input.iter().enumerate() {
        if i >= cursor {
            break;
        }
        w += char_width(*c);
        if w >= width.saturating_sub(1) {
            start = i + 1;
            w = input[start..=i].iter().map(|c| char_width(*c)).sum();
        }
    }

    let mut spans = Vec::new();
    let mut used = 0usize;
    for i in start..=input.len() {
        if used >= width {
            break;
        }
        if i == cursor {
            let ch = input.get(i).copied().unwrap_or(' ');
            spans.push(Span::styled(ch.to_string(), cursor_style));
            used += char_width(ch).max(1);
        } else if let Some(c) = input.get(i) {
            spans.push(Span::styled(c.to_string(), style(FG)));
            used += char_width(*c);
        }
    }
    Line::from(spans)
}

pub fn draw(frame: &mut Frame, app: &App) {
    let area = frame.area();
    frame.render_widget(Paragraph::new("").style(style(FG)), area);

    let peer_dot = if app.peer_name.is_some() {
        "●"
    } else {
        "○"
    };
    let outer = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(style(DIM))
        .style(style(FG))
        .title_top(
            Line::from(Span::styled(
                " TERMINAL WHISPER ",
                style(BRIGHT).add_modifier(Modifier::BOLD),
            ))
            .left_aligned(),
        )
        .title_top(
            Line::from(Span::styled(
                format!(" PEER {peer_dot}  MSG {:03} ", app.chat_count()),
                style(DIM),
            ))
            .right_aligned(),
        );
    let inner = outer.inner(area);
    frame.render_widget(outer, area);
    if inner.width < 4 || inner.height < 6 {
        return;
    }

    let transfer_rows = app.transfers.len().min(3) as u16;
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(1), // status
            Constraint::Length(1), // divider
            Constraint::Min(1),    // messages
            Constraint::Length(transfer_rows),
            Constraint::Length(1), // divider
            Constraint::Length(1), // input
            Constraint::Length(1), // hints
        ])
        .split(inner);

    let clock = App::now_time();
    let peer_label = app.peer_name.as_deref().unwrap_or("—");
    let status = format!(
        " ROOM {}   {}   PEER {}   [{}]",
        app.room, app.status, peer_label, clock
    );
    frame.render_widget(
        Paragraph::new(Line::from(Span::styled(status, style(DIM)))),
        chunks[0],
    );
    let divider = "─".repeat(inner.width as usize);
    frame.render_widget(
        Paragraph::new(Line::from(Span::styled(divider.clone(), style(FAINT)))),
        chunks[1],
    );

    // Messages, pinned to the bottom unless scrolled up.
    let lines = message_lines(app, chunks[2].width as usize);
    let view_h = chunks[2].height as usize;
    let total = lines.len();
    let max_scroll = total.saturating_sub(view_h);
    let scroll = app.scroll_up.min(max_scroll);
    let start = total.saturating_sub(view_h + scroll);
    let visible: Vec<Line<'static>> = lines.into_iter().skip(start).take(view_h).collect();
    frame.render_widget(Paragraph::new(visible), chunks[2]);

    if transfer_rows > 0 {
        let tlines: Vec<Line<'static>> = app
            .transfers
            .iter()
            .rev()
            .take(transfer_rows as usize)
            .rev()
            .map(|t| transfer_line(t, chunks[3].width as usize))
            .collect();
        frame.render_widget(Paragraph::new(tlines), chunks[3]);
    }

    frame.render_widget(
        Paragraph::new(Line::from(Span::styled(divider, style(FAINT)))),
        chunks[4],
    );
    frame.render_widget(
        Paragraph::new(input_line(app, chunks[5].width as usize)),
        chunks[5],
    );
    frame.render_widget(
        Paragraph::new(Line::from(Span::styled(
            " /help · /send <path> · /invite · /end · PgUp/PgDn scroll · Ctrl+C quit",
            style(FAINT),
        ))),
        chunks[6],
    );

    if let Some(offer) = &app.pending_offer {
        draw_offer_popup(frame, area, offer, &app.save_dir);
    }
}

fn draw_offer_popup(frame: &mut Frame, area: Rect, offer: &FileMeta, save_dir: &PathBuf) {
    let w = 64.min(area.width.saturating_sub(4));
    let h = 9.min(area.height.saturating_sub(2));
    if w < 20 || h < 5 {
        return;
    }
    let rect = Rect {
        x: area.x + (area.width - w) / 2,
        y: area.y + (area.height - h) / 2,
        width: w,
        height: h,
    };
    frame.render_widget(Clear, rect);
    let block = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(style(FG))
        .style(style(FG))
        .title_top(
            Line::from(Span::styled(
                " INCOMING FILE ",
                style(BRIGHT).add_modifier(Modifier::BOLD),
            ))
            .left_aligned(),
        );
    let inner = block.inner(rect);
    frame.render_widget(block, rect);
    let lines = vec![
        Line::from(Span::styled(
            format!(" {}  ({})", offer.name, human_size(offer.size)),
            style(FG),
        )),
        Line::from(Span::styled(
            format!(" saves to {}", save_dir.display()),
            style(DIM),
        )),
        Line::from(Span::styled("", style(BG))),
        Line::from(vec![
            Span::styled(" [A] ACCEPT", style(BRIGHT).add_modifier(Modifier::BOLD)),
            Span::styled("    [D] DECLINE", style(DIM)),
        ]),
    ];
    frame.render_widget(Paragraph::new(lines), inner);
}

/// Startup screen shown when the app runs with no host/join
/// argument (e.g. a customer double-clicks the exe): pick HOST to
/// create a room and wait for the peer, or JOIN and paste the
/// invite code into the dialog.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartChoice {
    Host,
    Join,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartAction {
    None,
    Quit,
    Host,
    Join(String),
}

pub struct StartScreen {
    pub selected: StartChoice,
    pub entering_code: bool,
    pub code: Vec<char>,
    pub cursor: usize,
    pub error: Option<String>,
    pub name: String,
    pub last_type: Instant,
}

impl StartScreen {
    pub fn new(name: String) -> Self {
        Self {
            selected: StartChoice::Host,
            entering_code: false,
            code: Vec::new(),
            cursor: 0,
            error: None,
            name,
            last_type: Instant::now() - Duration::from_secs(2),
        }
    }

    pub fn paste(&mut self, text: &str) {
        if !self.entering_code {
            return;
        }
        for c in text.chars().filter(|c| !c.is_whitespace() && !c.is_control()) {
            self.code.insert(self.cursor, c);
            self.cursor += 1;
        }
        self.error = None;
        self.last_type = Instant::now();
    }

    pub fn handle_key(
        &mut self,
        code: crossterm::event::KeyCode,
        modifiers: crossterm::event::KeyModifiers,
    ) -> StartAction {
        use crossterm::event::{KeyCode, KeyModifiers};
        if modifiers.contains(KeyModifiers::CONTROL) {
            match code {
                KeyCode::Char('c') | KeyCode::Char('q') => return StartAction::Quit,
                KeyCode::Char('u') if self.entering_code => {
                    self.code.drain(..self.cursor);
                    self.cursor = 0;
                }
                _ => {}
            }
            self.last_type = Instant::now();
            return StartAction::None;
        }

        if self.entering_code {
            match code {
                KeyCode::Esc => {
                    self.entering_code = false;
                    self.error = None;
                }
                KeyCode::Enter => {
                    let text: String = self.code.iter().collect();
                    let text = text.trim().to_string();
                    if text.is_empty() {
                        self.error = Some("paste the invite code first".into());
                    } else if crate::proto::Invite::decode(&text).is_ok() {
                        return StartAction::Join(text);
                    } else {
                        self.error =
                            Some("invalid invite code — check it and try again".into());
                    }
                }
                KeyCode::Backspace => {
                    if self.cursor > 0 {
                        self.cursor -= 1;
                        self.code.remove(self.cursor);
                    }
                    self.error = None;
                }
                KeyCode::Delete => {
                    if self.cursor < self.code.len() {
                        self.code.remove(self.cursor);
                    }
                }
                KeyCode::Left => self.cursor = self.cursor.saturating_sub(1),
                KeyCode::Right => self.cursor = (self.cursor + 1).min(self.code.len()),
                KeyCode::Home => self.cursor = 0,
                KeyCode::End => self.cursor = self.code.len(),
                KeyCode::Char(c) if !c.is_whitespace() => {
                    self.code.insert(self.cursor, c);
                    self.cursor += 1;
                    self.error = None;
                }
                _ => {}
            }
            self.last_type = Instant::now();
            return StartAction::None;
        }

        match code {
            KeyCode::Esc => return StartAction::Quit,
            KeyCode::Up | KeyCode::Down | KeyCode::Tab => {
                self.selected = match self.selected {
                    StartChoice::Host => StartChoice::Join,
                    StartChoice::Join => StartChoice::Host,
                };
            }
            KeyCode::Char('h') | KeyCode::Char('H') => {
                self.selected = StartChoice::Host;
                return StartAction::Host;
            }
            KeyCode::Char('j') | KeyCode::Char('J') => {
                self.selected = StartChoice::Join;
                self.entering_code = true;
            }
            KeyCode::Enter => match self.selected {
                StartChoice::Host => return StartAction::Host,
                StartChoice::Join => self.entering_code = true,
            },
            _ => {}
        }
        self.last_type = Instant::now();
        StartAction::None
    }
}

pub fn draw_start(frame: &mut Frame, screen: &StartScreen) {
    let area = frame.area();
    frame.render_widget(Paragraph::new("").style(style(FG)), area);
    let outer = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(style(DIM))
        .style(style(FG))
        .title_top(
            Line::from(Span::styled(
                " TERMINAL WHISPER ",
                style(BRIGHT).add_modifier(Modifier::BOLD),
            ))
            .left_aligned(),
        )
        .title_top(
            Line::from(Span::styled(
                format!(" NAME {} ", screen.name),
                style(DIM),
            ))
            .right_aligned(),
        );
    frame.render_widget(outer, area);
    if area.width < 30 || area.height < 12 {
        return;
    }

    let w = 68.min(area.width.saturating_sub(4));
    let h = 13.min(area.height.saturating_sub(2));
    let rect = Rect {
        x: area.x + (area.width - w) / 2,
        y: area.y + (area.height - h) / 2,
        width: w,
        height: h,
    };
    frame.render_widget(Clear, rect);
    let title = if screen.entering_code {
        " ENTER INVITE CODE "
    } else {
        " START SESSION "
    };
    let block = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(style(FG))
        .style(style(FG))
        .title_top(
            Line::from(Span::styled(
                title,
                style(BRIGHT).add_modifier(Modifier::BOLD),
            ))
            .left_aligned(),
        );
    let inner = block.inner(rect);
    frame.render_widget(block, rect);
    if inner.width < 10 || inner.height < 5 {
        return;
    }

    let mut lines: Vec<Line<'static>> = vec![Line::from(Span::styled("", style(BG)))];
    if screen.entering_code {
        lines.push(Line::from(Span::styled(
            " Paste the invite code from the host:",
            style(DIM),
        )));
        lines.push(Line::from(Span::styled("", style(BG))));
        let field_w = (inner.width as usize).saturating_sub(4);
        let mut field = vec![Span::styled("  ", style(BG))];
        field.extend(edit_line(&screen.code, screen.cursor, screen.last_type, field_w).spans);
        lines.push(Line::from(field));
        lines.push(Line::from(Span::styled(
            format!("  {}", "─".repeat(field_w)),
            style(FAINT),
        )));
        lines.push(Line::from(Span::styled("", style(BG))));
        match &screen.error {
            Some(err) => lines.push(Line::from(Span::styled(
                format!("  {err}"),
                style(BRIGHT).add_modifier(Modifier::BOLD),
            ))),
            None => lines.push(Line::from(Span::styled(
                format!("  {} characters", screen.code.len()),
                style(FAINT),
            ))),
        }
        lines.push(Line::from(Span::styled("", style(BG))));
        lines.push(Line::from(Span::styled(
            "  Enter join · Esc back · Ctrl+C quit",
            style(FAINT),
        )));
    } else {
        let option = |choice: StartChoice, label: &str, desc: &str| {
            let active = screen.selected == choice;
            let marker = if active { " ► " } else { "   " };
            let label_style = if active {
                style(BRIGHT).add_modifier(Modifier::BOLD)
            } else {
                style(FG)
            };
            Line::from(vec![
                Span::styled(marker, label_style),
                Span::styled(label.to_string(), label_style),
                Span::styled(format!("  {desc}"), style(DIM)),
            ])
        };
        lines.push(option(
            StartChoice::Host,
            "[H] HOST",
            "create a room, wait for peer to join",
        ));
        lines.push(Line::from(Span::styled("", style(BG))));
        lines.push(option(
            StartChoice::Join,
            "[J] JOIN",
            "enter an invite code",
        ));
        lines.push(Line::from(Span::styled("", style(BG))));
        lines.push(Line::from(Span::styled("", style(BG))));
        lines.push(Line::from(Span::styled(
            "  ↑↓ choose · Enter confirm · Esc quit",
            style(FAINT),
        )));
    }
    frame.render_widget(Paragraph::new(lines), inner);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wrap_words_and_long_tokens() {
        assert_eq!(
            wrap_text("hello brave new world", 11),
            vec!["hello brave", "new world"]
        );
        let code = "tw1.abcdefghijklmnopqrstuvwxyz";
        let lines = wrap_text(code, 10);
        assert!(lines.iter().all(|l| text_width(l) <= 10));
        assert_eq!(lines.concat(), code);
        assert_eq!(wrap_text("xin chào bạn", 8), vec!["xin chào", "bạn"]);
    }

    #[test]
    fn draw_renders_green_terminal() {
        use ratatui::{backend::TestBackend, Terminal};
        let mut app = App::new(
            "phosphor-fox-7319".into(),
            "HOST".into(),
            true,
            PathBuf::from("received-files"),
        );
        app.peer_name = Some("GUEST".into());
        app.status = "CONNECTED".into();
        app.push_chat(Side::Host, "HOST".into(), "chào bạn".into(), false);
        app.push_chat(Side::Guest, "GUEST".into(), "chào host".into(), false);
        let backend = TestBackend::new(100, 30);
        let mut terminal = Terminal::new(backend).unwrap();
        terminal.draw(|f| draw(f, &app)).unwrap();
        let buffer = terminal.backend().buffer().clone();
        let text: String = buffer.content().iter().map(|cell| cell.symbol()).collect();
        assert!(text.contains("TERMINAL WHISPER"), "title missing");
        assert!(text.contains("phosphor-fox-7319"), "room missing");
        assert!(text.contains("chào bạn"), "host message missing");
        assert!(text.contains("chào host"), "guest message missing");
        // Host chat sits on the right, guest on the left.
        let rows: Vec<String> = buffer
            .content()
            .chunks(100)
            .map(|row| row.iter().map(|cell| cell.symbol()).collect())
            .collect();
        let host_row = rows.iter().find(|r| r.contains("chào bạn")).unwrap();
        let guest_row = rows.iter().find(|r| r.contains("chào host")).unwrap();
        assert!(
            host_row.find("chào bạn").unwrap() > 50,
            "host message should be right-aligned: {host_row:?}"
        );
        assert!(
            guest_row.find("chào host").unwrap() < 10,
            "guest message should be left-aligned: {guest_row:?}"
        );
        // Every non-space glyph is a green shade.
        for cell in buffer.content() {
            if cell.symbol() != " " {
                match cell.fg {
                    Color::Rgb(r, g, b) => {
                        assert!(g > r && g > b, "non-green fg {:?}", cell.fg)
                    }
                    other => panic!("non-rgb fg {other:?} for {:?}", cell.symbol()),
                }
            }
        }
    }

    #[test]
    fn start_screen_menu_and_invite_dialog() {
        use crossterm::event::{KeyCode, KeyModifiers};
        use ratatui::{backend::TestBackend, Terminal};
        let mut screen = StartScreen::new("HOST".into());
        let backend = TestBackend::new(100, 30);
        let mut terminal = Terminal::new(backend).unwrap();
        terminal.draw(|f| draw_start(f, &screen)).unwrap();
        let text: String = terminal
            .backend()
            .buffer()
            .content()
            .iter()
            .map(|cell| cell.symbol())
            .collect();
        assert!(text.contains("START SESSION"), "menu title missing");
        assert!(text.contains("[H] HOST"), "host option missing");
        assert!(text.contains("[J] JOIN"), "join option missing");

        // J opens the invite dialog; a bad code is rejected in place.
        assert_eq!(
            screen.handle_key(KeyCode::Char('j'), KeyModifiers::NONE),
            StartAction::None
        );
        assert!(screen.entering_code);
        screen.paste("not-a-code\n");
        assert_eq!(
            screen.handle_key(KeyCode::Enter, KeyModifiers::NONE),
            StartAction::None
        );
        assert!(screen.error.is_some());
        // Esc returns to the menu; H starts hosting.
        screen.handle_key(KeyCode::Esc, KeyModifiers::NONE);
        assert!(!screen.entering_code);
        assert_eq!(
            screen.handle_key(KeyCode::Char('h'), KeyModifiers::NONE),
            StartAction::Host
        );
    }

    #[test]
    fn typing_reveal_rate() {
        let mut msg = Msg {
            side: Side::Guest,
            name: "G".into(),
            text: "x".repeat(170),
            time: "00:00:00".into(),
            born: Instant::now(),
            incoming: true,
        };
        assert!(msg.revealed() < 170);
        msg.born = Instant::now() - Duration::from_millis(1600);
        assert_eq!(msg.revealed(), 170);
        assert!(!msg.typing());
    }
}
