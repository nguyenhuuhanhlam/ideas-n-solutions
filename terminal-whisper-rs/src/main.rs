//! TERMINAL WHISPER — ephemeral P2P terminal chat.
//! Rust + ratatui UI, iroh transport (QUIC hole-punching with
//! encrypted relay fallback). Session history lives in RAM only;
//! /end destroys it on both machines.

mod net;
mod proto;
mod ui;

use anyhow::{bail, Result};
use crossterm::{
    clipboard::CopyToClipboard,
    event::{
        DisableBracketedPaste, DisableMouseCapture, EnableBracketedPaste, EnableMouseCapture,
        Event, EventStream, KeyCode, KeyEventKind, KeyModifiers, MouseEventKind,
    },
    execute,
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
};
use futures::StreamExt;
use net::{NetCmd, NetEvent, NetOpts};
use proto::HistoryMsg;
use ratatui::{backend::CrosstermBackend, Terminal};
use std::io::Stdout;
use std::path::PathBuf;
use std::time::Duration;
use tokio::sync::mpsc;
use ui::{App, Side, Transfer};

const HELP: &str = "\
TERMINAL WHISPER — ephemeral P2P terminal chat

USAGE:
  terminal-whisper            start menu: choose HOST or JOIN (invite dialog)
  terminal-whisper host [--name NAME] [--room ROOM] [--offline] [--save-dir DIR]
  terminal-whisper join <INVITE> [--name NAME] [--offline] [--save-dir DIR]
  terminal-whisper demo [--name NAME]

  host    create a room and print an invite code, wait for peer to join
  join    join a room from an invite code
  demo    offline UI demo with a simulated peer

  --offline   direct/LAN connections only, no relay servers
  --save-dir  where received files land
              (default: received-files/ next to the app)

IN CHAT:
  /send <path>   offer a file (peer must accept; saves to received-files/)
  /invite        show + copy the invite code
  /end           end the session and destroy history on both machines
  /clear         clear local history
  /help          list commands
  Ctrl+C         quit (disconnect only)
";

enum Mode {
    Menu,
    Host,
    Join(String),
    Demo,
}

struct Args {
    mode: Mode,
    name: Option<String>,
    room: Option<String>,
    offline: bool,
    save_dir: Option<PathBuf>,
}

fn parse_args() -> Result<Option<Args>> {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let mut args = Args {
        mode: Mode::Menu,
        name: None,
        room: None,
        offline: false,
        save_dir: None,
    };
    let mut i = 0;
    let mut first = true;
    while i < argv.len() {
        let arg = &argv[i];
        match arg.as_str() {
            "-h" | "--help" => {
                print!("{HELP}");
                return Ok(None);
            }
            "-V" | "--version" => {
                println!("terminal-whisper {}", env!("CARGO_PKG_VERSION"));
                return Ok(None);
            }
            "host" if first => args.mode = Mode::Host,
            "demo" if first => args.mode = Mode::Demo,
            "join" if first => {
                i += 1;
                let code = argv
                    .get(i)
                    .cloned()
                    .ok_or_else(|| anyhow::anyhow!("join needs an invite code"))?;
                args.mode = Mode::Join(code);
            }
            "--offline" => args.offline = true,
            "--name" => {
                i += 1;
                args.name = argv.get(i).cloned();
                if args.name.is_none() {
                    bail!("--name needs a value");
                }
            }
            "--room" => {
                i += 1;
                args.room = argv.get(i).cloned();
                if args.room.is_none() {
                    bail!("--room needs a value");
                }
            }
            "--save-dir" => {
                i += 1;
                args.save_dir = argv.get(i).map(PathBuf::from);
                if args.save_dir.is_none() {
                    bail!("--save-dir needs a value");
                }
            }
            other => bail!("unknown argument: {other}\n\n{HELP}"),
        }
        first = false;
        i += 1;
    }
    Ok(Some(args))
}

fn default_name(is_host: bool) -> String {
    std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| proto::sanitize_name(&s))
        .unwrap_or_else(|| {
            if is_host {
                "HOST".into()
            } else {
                "GUEST".into()
            }
        })
}

fn copy_to_clipboard(text: &str) {
    let _ = execute!(std::io::stdout(), CopyToClipboard::to_clipboard_from(text));
}

struct TerminalGuard;

impl TerminalGuard {
    fn enter() -> Result<Terminal<CrosstermBackend<Stdout>>> {
        enable_raw_mode()?;
        let mut stdout = std::io::stdout();
        execute!(
            stdout,
            EnterAlternateScreen,
            EnableBracketedPaste,
            EnableMouseCapture
        )?;
        Ok(Terminal::new(CrosstermBackend::new(stdout))?)
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = disable_raw_mode();
        let _ = execute!(
            std::io::stdout(),
            LeaveAlternateScreen,
            DisableBracketedPaste,
            DisableMouseCapture
        );
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    let Some(mut args) = parse_args()? else {
        return Ok(());
    };
    // Restore the terminal even on panic.
    let original_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let _ = disable_raw_mode();
        let _ = execute!(
            std::io::stdout(),
            LeaveAlternateScreen,
            DisableBracketedPaste,
            DisableMouseCapture
        );
        original_hook(info);
    }));

    let _guard = TerminalGuard;
    let mut terminal = TerminalGuard::enter()?;
    let mut term_events = EventStream::new();
    let mut tick = tokio::time::interval(Duration::from_millis(50));

    // No host/join argument: start menu — HOST waits for a peer,
    // JOIN opens the invite-code dialog.
    if matches!(args.mode, Mode::Menu) {
        let menu_name = args
            .name
            .clone()
            .map(|n| proto::sanitize_name(&n))
            .unwrap_or_else(|| default_name(true));
        let mut screen = ui::StartScreen::new(menu_name);
        let chosen = 'menu: loop {
            terminal.draw(|frame| ui::draw_start(frame, &screen))?;
            tokio::select! {
                _ = tick.tick() => {}
                term_event = term_events.next() => {
                    match term_event {
                        Some(Ok(Event::Key(key))) if key.kind != KeyEventKind::Release => {
                            match screen.handle_key(key.code, key.modifiers) {
                                ui::StartAction::Host => break 'menu Some(Mode::Host),
                                ui::StartAction::Join(code) => {
                                    break 'menu Some(Mode::Join(code))
                                }
                                ui::StartAction::Quit => break 'menu None,
                                ui::StartAction::None => {}
                            }
                        }
                        Some(Ok(Event::Paste(text))) => screen.paste(&text),
                        Some(Ok(_)) => {}
                        Some(Err(_)) | None => break 'menu None,
                    }
                }
            }
        };
        match chosen {
            Some(mode) => args.mode = mode,
            None => return Ok(()),
        }
    }

    let is_host = matches!(args.mode, Mode::Host | Mode::Demo);
    let my_name = args
        .name
        .clone()
        .map(|n| proto::sanitize_name(&n))
        .unwrap_or_else(|| default_name(is_host));
    let save_dir = args.save_dir.clone().unwrap_or_else(net::default_save_dir);
    let opts = NetOpts {
        offline: args.offline,
        save_dir: save_dir.clone(),
    };

    let room = match &args.mode {
        Mode::Host => args.room.clone().unwrap_or_else(proto::random_room),
        Mode::Demo => "demo".to_string(),
        Mode::Join(code) => proto::Invite::decode(code)
            .map(|inv| inv.room)
            .unwrap_or_else(|_| "—".into()),
        Mode::Menu => unreachable!("menu resolved above"),
    };

    let (event_tx, mut event_rx) = mpsc::unbounded_channel::<NetEvent>();
    let (cmd_tx, cmd_rx) = mpsc::unbounded_channel::<NetCmd>();
    let net_task = match &args.mode {
        Mode::Host => net::spawn_host(my_name.clone(), room.clone(), opts, event_tx, cmd_rx),
        Mode::Join(code) => net::spawn_join(code.clone(), my_name.clone(), opts, event_tx, cmd_rx),
        Mode::Demo => net::spawn_demo(event_tx, cmd_rx),
        Mode::Menu => unreachable!("menu resolved above"),
    };

    let mut app = App::new(room, my_name, is_host, save_dir);
    match &args.mode {
        Mode::Host => app.push_system(
            "room created — waiting for peer to join. Share the invite code below.",
        ),
        Mode::Join(_) => app.push_system("joining room…"),
        Mode::Demo => app.push_system("demo mode — no network, peer is simulated."),
        Mode::Menu => unreachable!("menu resolved above"),
    }

    let mut offer_queue: Vec<net::FileMeta> = Vec::new();
    let mut pending_guest_chat: Vec<String> = Vec::new();
    let mut final_message: Option<String> = None;

    'main: loop {
        terminal.draw(|frame| ui::draw(frame, &app))?;

        tokio::select! {
            _ = tick.tick() => {}
            event = event_rx.recv() => {
                match event {
                    Some(ev) => {
                        if let Some(msg) = handle_net_event(
                            ev, &mut app, &cmd_tx, &mut offer_queue, &mut pending_guest_chat,
                        ) {
                            final_message = Some(msg);
                            break 'main;
                        }
                    }
                    None => break 'main,
                }
            }
            term_event = term_events.next() => {
                match term_event {
                    Some(Ok(Event::Key(key))) if key.kind != KeyEventKind::Release => {
                        if let Some(msg) = handle_key(
                            key.code, key.modifiers, &mut app, &cmd_tx,
                            &mut offer_queue, &mut pending_guest_chat,
                        ) {
                            final_message = msg;
                            break 'main;
                        }
                    }
                    Some(Ok(Event::Paste(text))) => {
                        if app.pending_offer.is_none() {
                            let cleaned: String = text
                                .chars()
                                .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
                                .filter(|c| !c.is_control())
                                .collect();
                            for c in cleaned.chars() {
                                app.input.insert(app.cursor, c);
                                app.cursor += 1;
                            }
                            app.last_type = std::time::Instant::now();
                        }
                    }
                    Some(Ok(Event::Mouse(mouse))) => match mouse.kind {
                        MouseEventKind::ScrollUp => app.scroll_up = app.scroll_up.saturating_add(3),
                        MouseEventKind::ScrollDown => app.scroll_up = app.scroll_up.saturating_sub(3),
                        _ => {}
                    },
                    Some(Ok(_)) => {}
                    Some(Err(_)) | None => break 'main,
                }
            }
        }
    }

    drop(terminal);
    drop(_guard);
    net_task.abort();
    if let Some(msg) = final_message {
        println!("{msg}");
    }
    Ok(())
}

/// Returns Some(final message) when the app should exit.
fn handle_net_event(
    event: NetEvent,
    app: &mut App,
    cmd_tx: &mpsc::UnboundedSender<NetCmd>,
    offer_queue: &mut Vec<net::FileMeta>,
    pending_guest_chat: &mut Vec<String>,
) -> Option<String> {
    match event {
        NetEvent::InviteReady(code) => {
            copy_to_clipboard(&code);
            app.push_system(format!(
                "invite code (copied to clipboard):\n{code}\npeer runs: terminal-whisper join <code>"
            ));
            app.invite = Some(code);
        }
        NetEvent::Status(status) => {
            if app.peer_name.is_none() {
                app.status = status;
            }
        }
        NetEvent::PeerJoined { name } => {
            app.peer_name = Some(name.clone());
            app.status = "CONNECTED".into();
            app.push_system(format!("{name} joined the room."));
            if app.is_host {
                let history: Vec<HistoryMsg> = app
                    .messages
                    .iter()
                    .filter(|m| m.side != Side::System)
                    .map(|m| HistoryMsg {
                        from_host: m.side == Side::Host,
                        name: m.name.clone(),
                        text: m.text.clone(),
                        time: m.time.clone(),
                    })
                    .collect();
                if !history.is_empty() {
                    let _ = cmd_tx.send(NetCmd::History(history));
                }
            } else {
                for text in pending_guest_chat.drain(..) {
                    let _ = cmd_tx.send(NetCmd::Chat(text));
                }
            }
        }
        NetEvent::History(messages) => {
            let system: Vec<ui::Msg> = app
                .messages
                .iter()
                .filter(|m| m.side == Side::System)
                .cloned()
                .collect();
            let own: Vec<ui::Msg> = app
                .messages
                .iter()
                .filter(|m| m.side == Side::Guest)
                .cloned()
                .collect();
            let mut rebuilt = system;
            for m in messages {
                rebuilt.push(ui::Msg {
                    side: if m.from_host { Side::Host } else { Side::Guest },
                    name: m.name,
                    text: m.text,
                    time: m.time,
                    born: std::time::Instant::now(),
                    incoming: false,
                });
            }
            rebuilt.extend(own);
            app.messages = rebuilt;
        }
        NetEvent::Chat { text } => {
            let name = app.peer_name.clone().unwrap_or_else(|| "PEER".into());
            let side = app.peer_side();
            app.push_chat(side, name, text, true);
        }
        NetEvent::FileOfferSent(meta) => {
            app.push_system(format!(
                "offered {} ({}) — waiting for peer to accept.",
                meta.name,
                ui::human_size(meta.size)
            ));
            app.upsert_transfer(Transfer {
                id: meta.id,
                name: meta.name,
                done: 0,
                total: meta.size,
                outgoing: true,
                state: "WAITING ACCEPT".into(),
            });
        }
        NetEvent::FileOffer(meta) => {
            app.push_system(format!(
                "incoming file: {} ({})",
                meta.name,
                ui::human_size(meta.size)
            ));
            if app.pending_offer.is_none() {
                app.pending_offer = Some(meta);
            } else {
                offer_queue.push(meta);
            }
        }
        NetEvent::FileProgress {
            id,
            name,
            done,
            total,
            outgoing,
        } => {
            app.upsert_transfer(Transfer {
                id,
                name,
                done,
                total,
                outgoing,
                state: String::new(),
            });
        }
        NetEvent::FileDone {
            id,
            name,
            path,
            outgoing,
        } => {
            let total = app
                .transfers
                .iter()
                .find(|t| t.id == id)
                .map(|t| t.total)
                .unwrap_or(0);
            app.upsert_transfer(Transfer {
                id,
                name: name.clone(),
                done: total,
                total,
                outgoing,
                state: "DONE".into(),
            });
            match path {
                Some(path) => app.push_system(format!("saved {} → {}", name, path.display())),
                None => app.push_system(format!("sent {name}.")),
            }
        }
        NetEvent::FileFailed { id, name, message } => {
            if !id.is_empty() {
                let (done, total, outgoing) = app
                    .transfers
                    .iter()
                    .find(|t| t.id == id)
                    .map(|t| (t.done, t.total, t.outgoing))
                    .unwrap_or((0, 0, true));
                app.upsert_transfer(Transfer {
                    id,
                    name: name.clone(),
                    done,
                    total,
                    outgoing,
                    state: "FAILED".into(),
                });
            }
            if name.is_empty() {
                app.push_system(format!("file error: {message}"));
            } else {
                app.push_system(format!("file {name}: {message}"));
            }
        }
        NetEvent::PeerEnded => {
            return Some("Session ended by peer. History destroyed.".into());
        }
        NetEvent::PeerLeft(why) => {
            let name = app.peer_name.take().unwrap_or_else(|| "peer".into());
            app.status = if app.is_host {
                "WAITING FOR PEER".into()
            } else {
                "DISCONNECTED".into()
            };
            app.push_system(format!("{name} left ({why})."));
        }
        NetEvent::Fatal(message) => {
            app.status = "ERROR".into();
            app.push_system(format!("error: {message}"));
        }
    }
    None
}

/// Returns Some(final message or None) wrapped: outer Some = exit.
fn handle_key(
    code: KeyCode,
    modifiers: KeyModifiers,
    app: &mut App,
    cmd_tx: &mpsc::UnboundedSender<NetCmd>,
    offer_queue: &mut Vec<net::FileMeta>,
    pending_guest_chat: &mut Vec<String>,
) -> Option<Option<String>> {
    if modifiers.contains(KeyModifiers::CONTROL) {
        match code {
            KeyCode::Char('c') | KeyCode::Char('q') => return Some(None),
            KeyCode::Char('a') => app.cursor = 0,
            KeyCode::Char('e') => app.cursor = app.input.len(),
            KeyCode::Char('u') => {
                app.input.drain(..app.cursor);
                app.cursor = 0;
            }
            KeyCode::Char('k') => {
                app.input.truncate(app.cursor);
            }
            KeyCode::Char('w') => {
                while app.cursor > 0 && app.input[app.cursor - 1] == ' ' {
                    app.cursor -= 1;
                    app.input.remove(app.cursor);
                }
                while app.cursor > 0 && app.input[app.cursor - 1] != ' ' {
                    app.cursor -= 1;
                    app.input.remove(app.cursor);
                }
            }
            _ => {}
        }
        app.last_type = std::time::Instant::now();
        return None;
    }

    // Incoming-file popup captures keys.
    if let Some(offer) = app.pending_offer.clone() {
        let decision = match code {
            KeyCode::Char('a') | KeyCode::Char('A') | KeyCode::Enter => Some(true),
            KeyCode::Char('d') | KeyCode::Char('D') | KeyCode::Esc => Some(false),
            _ => None,
        };
        if let Some(accept) = decision {
            let _ = cmd_tx.send(NetCmd::FileDecision {
                id: offer.id.clone(),
                accept,
            });
            if accept {
                app.upsert_transfer(Transfer {
                    id: offer.id.clone(),
                    name: offer.name.clone(),
                    done: 0,
                    total: offer.size,
                    outgoing: false,
                    state: String::new(),
                });
            } else {
                app.push_system(format!("declined {}.", offer.name));
            }
            app.pending_offer = if offer_queue.is_empty() {
                None
            } else {
                Some(offer_queue.remove(0))
            };
        }
        return None;
    }

    match code {
        KeyCode::Enter => {
            let text: String = app.input.iter().collect();
            app.input.clear();
            app.cursor = 0;
            app.scroll_up = 0;
            return submit(text, app, cmd_tx, pending_guest_chat);
        }
        KeyCode::Backspace => {
            if app.cursor > 0 {
                app.cursor -= 1;
                app.input.remove(app.cursor);
            }
        }
        KeyCode::Delete => {
            if app.cursor < app.input.len() {
                app.input.remove(app.cursor);
            }
        }
        KeyCode::Left => app.cursor = app.cursor.saturating_sub(1),
        KeyCode::Right => app.cursor = (app.cursor + 1).min(app.input.len()),
        KeyCode::Home => app.cursor = 0,
        KeyCode::End => app.cursor = app.input.len(),
        KeyCode::PageUp => app.scroll_up = app.scroll_up.saturating_add(10),
        KeyCode::PageDown => app.scroll_up = app.scroll_up.saturating_sub(10),
        KeyCode::Char(c) => {
            app.input.insert(app.cursor, c);
            app.cursor += 1;
        }
        _ => {}
    }
    app.last_type = std::time::Instant::now();
    None
}

fn submit(
    text: String,
    app: &mut App,
    cmd_tx: &mpsc::UnboundedSender<NetCmd>,
    pending_guest_chat: &mut Vec<String>,
) -> Option<Option<String>> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('/') {
        let mut parts = rest.splitn(2, char::is_whitespace);
        let cmd = parts.next().unwrap_or("").to_ascii_lowercase();
        let arg = parts.next().unwrap_or("").trim();
        match cmd.as_str() {
            "help" => app.push_system(
                "/send <path> offer a file · /invite show invite · /end end + destroy history · /clear clear local · /quit disconnect",
            ),
            "invite" => match &app.invite {
                Some(code) => {
                    copy_to_clipboard(code);
                    app.push_system(format!("invite code (copied):\n{code}"));
                }
                None => app.push_system("only the host has an invite code."),
            },
            "send" => {
                if arg.is_empty() {
                    app.push_system("usage: /send <path>");
                } else if app.peer_name.is_none() {
                    app.push_system("peer not connected yet — file not offered.");
                } else {
                    let path = expand_path(arg.trim_matches(|c| c == '"' || c == '\''));
                    let _ = cmd_tx.send(NetCmd::SendFile(path));
                }
            }
            "end" => {
                let _ = cmd_tx.send(NetCmd::End);
                return Some(Some("Session ended. History destroyed.".into()));
            }
            "clear" => app.messages.clear(),
            "quit" | "exit" => return Some(None),
            "summary" | "json" => {
                app.push_system("summary/JSON is not in this build yet.")
            }
            other => app.push_system(format!("unknown command /{other} — try /help")),
        }
        return None;
    }

    let side = app.my_side();
    let name = app.my_name.clone();
    app.push_chat(side, name, trimmed.clone(), false);
    if app.peer_name.is_some() {
        let _ = cmd_tx.send(NetCmd::Chat(trimmed));
    } else if !app.is_host {
        pending_guest_chat.push(trimmed);
    }
    // Host messages typed while waiting sync via History on join.
    None
}

fn expand_path(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(raw)
}
