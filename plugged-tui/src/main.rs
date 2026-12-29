// SPDX-License-Identifier: AGPL-3.0-or-later

//! PLUGGED TUI — Plugged (TriptoAfsin/plugged) rewritten as a phosphor
//! terminal UI, in the style of Terminal Whisper.
//!
//! The hardware reading and issue rules are upstream's own crates
//! (plugged-probe, plugged-core, pinned in Cargo.toml); the GPUI window
//! is replaced by ratatui. Read-only like upstream, with two actions:
//! safe eject through the OS's own eject, and End task in the Apps view
//! (always confirmed, system processes protected).

mod app;
mod apps;
mod demo;
mod lan;
mod net;
mod printers;
mod ui;

use app::{App, View};
use crossterm::{
    event::{
        self, DisableMouseCapture, EnableMouseCapture, Event, KeyCode, KeyEventKind, KeyModifiers,
        MouseButton, MouseEvent, MouseEventKind,
    },
    execute,
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
};
use plugged_core::Bus;
use ratatui::{backend::CrosstermBackend, Terminal};
use std::io::Stdout;
use std::sync::mpsc;
use std::time::{Duration, Instant};

const HELP: &str = "\
PLUGGED TUI — see what's plugged in, how it's connected, and whether
it runs at full speed. Phosphor terminal edition of Plugged
(https://github.com/TriptoAfsin/plugged).

USAGE
  plugged-tui                  open the TUI
  plugged-tui --demo           TUI with demo data
  plugged-tui list [filter]    devices as a plain table
  plugged-tui issues           slow links, problems, what to try
  plugged-tui ports            ports, free ones first
  plugged-tui printers [rename <old> <new>]  printers, drivers, status
  plugged-tui leftovers [--ids]  ghosts, paired Bluetooth, driver packages
                               (--ids also shows remove commands)
  plugged-tui summary          counts only
  plugged-tui fleet [DIR]      every computer in the Fleet folder, worst first
  plugged-tui apps             running apps by CPU (grouped; --each for processes)
  plugged-tui net [--out|--listen]  open ports and connections by app
  plugged-tui lan              scan the local network for PCs and devices
  plugged-tui report [--md|--json|--csv] [--to DIR]
                               --to writes <host>.json into a Fleet folder
  plugged-tui --frame [WxH] [--view devices|issues|ports|printers|leftovers|fleet|apps|net|lan|board|log]
              [--bus usb] [--sub 1-9] [--query bus:usb] [--demo]
                               print one TUI frame as text
  plugged-tui --help | --version

FILTER   bus:usb  kind:storage  is:slow  is:problem  speed:<5g
         -bus:bluetooth  or plain words (name, maker, IDs)
";

fn main() -> std::process::ExitCode {
    // Die quietly on broken pipe (plugged-tui apps | head) instead of
    // panicking in println!.
    #[cfg(unix)]
    unsafe {
        extern "C" {
            fn signal(signum: i32, handler: usize) -> usize;
        }
        signal(13, 0); // SIGPIPE -> SIG_DFL
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    let demo = args.iter().any(|a| a == "--demo");
    let plain: Vec<&str> = args
        .iter()
        .map(String::as_str)
        .filter(|a| *a != "--demo")
        .collect();

    match plain.first().copied() {
        Some("--help" | "-h" | "help") => {
            print!("{HELP}");
            std::process::ExitCode::SUCCESS
        }
        Some("--version" | "-V" | "version") => {
            println!("plugged-tui {}", env!("CARGO_PKG_VERSION"));
            std::process::ExitCode::SUCCESS
        }
        Some(
            "list" | "issues" | "ports" | "printers" | "leftovers" | "fleet" | "apps" | "net"
            | "lan" | "summary" | "report",
        ) => {
            print_plain(&plain, demo);
            std::process::ExitCode::SUCCESS
        }
        Some("--frame") => {
            print_frame(&plain, demo);
            std::process::ExitCode::SUCCESS
        }
        None => run_tui(demo),
        Some(other) => {
            eprintln!("unknown command: {other}\n\n{HELP}");
            std::process::ExitCode::from(2)
        }
    }
}

fn scanned_app(demo: bool) -> App {
    let mut app = App::new(demo);
    app.rescan(if demo { "DEMO" } else { "SCAN" });
    app
}

fn print_plain(args: &[&str], demo: bool) {
    let mut app = scanned_app(demo);
    match args[0] {
        "printers" => {
            if args.get(1) == Some(&"rename") {
                match (args.get(2), args.get(3)) {
                    (Some(old), Some(new)) => match printers::rename(old, new) {
                        Ok(()) => println!("Renamed {old} to {new}"),
                        Err(e) => println!("{e}"),
                    },
                    _ => println!("usage: plugged-tui printers rename <old> <new>"),
                }
                return;
            }
            app.load_printers_sync();
            app.view = View::Printers;
            for p in app.filtered_printers() {
                let mark = if p.is_default { "*" } else { " " };
                println!(
                    "{mark} {:<36} {:<10} {:<40} {}",
                    p.name.chars().take(36).collect::<String>(),
                    p.state.label(),
                    p.driver_label().chars().take(40).collect::<String>(),
                    p.port
                );
                let di = &p.driver_info;
                let mut parts: Vec<String> = Vec::new();
                if !di.version_number.is_empty() {
                    parts.push(format!("version {}", di.version_number));
                }
                if !di.date.is_empty() {
                    parts.push(format!("date {}", di.date));
                }
                if !di.manufacturer.is_empty() {
                    parts.push(di.manufacturer.clone());
                }
                if !p.print_processor.is_empty() {
                    parts.push(format!("processor {}", p.print_processor));
                }
                let file = if !di.driver_file.is_empty() {
                    &di.driver_file
                } else if !di.config_file.is_empty() {
                    &di.config_file
                } else {
                    &di.ppd_path
                };
                if !file.is_empty() {
                    parts.push(file.clone());
                }
                if !parts.is_empty() {
                    println!("    driver: {}", parts.join(" · "));
                }
            }
            if app.filtered_printers().is_empty() {
                println!("No printers found on this computer.");
            }
        }
        "lan" => {
            let subnets = if demo {
                Vec::new()
            } else {
                lan::local_subnets()
            };
            if !demo {
                for s in &subnets {
                    println!("scanning {} (this PC {}) …", s.label(), s.me);
                }
                if subnets.is_empty() {
                    println!("No local network found.");
                }
            }
            app.load_lan_sync();
            app.view = View::Lan;
            for h in app.filtered_lan() {
                println!(
                    "{} {:<15} {:<20} {:<12} {:<7} {}",
                    if h.is_self { "*" } else { " " },
                    h.ip,
                    if h.hostname.is_empty() {
                        "—"
                    } else {
                        &h.hostname
                    },
                    h.kind(),
                    match h.ping_ms {
                        Some(v) if v < 1.0 => "<1ms".to_string(),
                        Some(v) => format!("{v:.0}ms"),
                        None => "—".to_string(),
                    },
                    h.services()
                );
                if !h.mac.is_empty() {
                    println!(
                        "    mac {}{}",
                        h.mac,
                        if h.vendor.is_empty() {
                            String::new()
                        } else {
                            format!(" · {}", h.vendor)
                        }
                    );
                }
            }
            println!("{} hosts", app.filtered_lan().len());
        }
        "summary" => {
            let (devices, full, slow, problems, free) = app.kpis();
            println!("host        {}", app.host);
            println!("devices     {devices}");
            println!("full speed  {full}");
            println!("slow links  {slow}");
            println!("problems    {problems}");
            println!("free ports  {free}");
            app.load_printers_sync();
            println!(
                "printers    {}",
                app.printers.as_ref().map_or(0, |p| p.len())
            );
        }
        "list" => {
            let filter: Vec<&str> = args[1..]
                .iter()
                .copied()
                .filter(|a| *a != "--all")
                .collect();
            app.show_hidden = args.contains(&"--all");
            app.query = filter.join(" ");
            for d in app.filtered_devices() {
                let mark = if !d.has_driver || d.problem != 0 {
                    "!"
                } else if d.is_slow() {
                    "▲"
                } else {
                    "●"
                };
                println!(
                    "{mark} {:<44} {:<14} {:<16} {}",
                    d.name.chars().take(44).collect::<String>(),
                    d.bus_short(),
                    d.running.map(|s| s.short()).unwrap_or_else(|| "—".into()),
                    d.capable.map(|s| s.short()).unwrap_or_else(|| "—".into()),
                );
            }
        }
        "issues" => {
            if app.issues.is_empty() {
                println!("● nothing wrong — every link at full speed");
            }
            for issue in &app.issues {
                println!("[{}] {}", issue.kind.label(), issue.title);
                println!("    {}", issue.advice);
            }
        }
        "ports" => {
            for p in app.filtered_ports() {
                println!(
                    "{} {:<36} {:<28} {}",
                    if app.port_free(p) {
                        "○ FREE  "
                    } else {
                        "● IN USE"
                    },
                    p.name,
                    p.spec,
                    p.capable.map(|s| s.short()).unwrap_or_default(),
                );
            }
        }
        "leftovers" => {
            app.load_leftovers_sync();
            let l = app.leftovers.as_ref().unwrap();
            if !cfg!(windows) && !demo {
                println!("Nothing to list: only Windows keeps devices and drivers that aren't connected.");
                return;
            }
            let ids = args.contains(&"--ids");
            println!("Devices that aren't connected: {}", l.ghosts.len());
            for g in &l.ghosts {
                println!(
                    "  {:<8} {:<40} {:<14}{}",
                    format!("{:?}", g.care).to_lowercase(),
                    g.name.chars().take(40).collect::<String>(),
                    g.class.chars().take(14).collect::<String>(),
                    g.last_seen
                        .as_deref()
                        .map(|d| format!(" last seen {d}"))
                        .unwrap_or_default()
                );
                if ids {
                    println!(
                        "           {}",
                        plugged_core::leftovers::remove_command(&g.instance_id)
                    );
                }
            }
            println!(
                "Bluetooth pairings that aren't connected: {}",
                l.paired.len()
            );
            for p in &l.paired {
                println!(
                    "  {:<8} {:<40} {:<14}{}",
                    format!("{:?}", p.care).to_lowercase(),
                    p.name.chars().take(40).collect::<String>(),
                    p.kind.as_deref().unwrap_or("Bluetooth"),
                    p.last_connected
                        .as_deref()
                        .map(|d| format!(" last connected {d}"))
                        .unwrap_or_default()
                );
            }
            println!("Driver packages: {}", l.packages.len());
            for p in &l.packages {
                println!(
                    "  {:<8} {:<12} {:<28} {}",
                    format!("{:?}", p.care()).to_lowercase(),
                    p.inf,
                    p.provider.as_deref().unwrap_or("Unknown maker"),
                    p.usage()
                );
                if ids {
                    println!(
                        "           {}",
                        plugged_core::leftovers::delete_command(&p.inf)
                    );
                }
            }
            for note in &l.notes {
                println!("note: {note}");
            }
            println!(
                "\nPlugged never removes anything. Remove commands: plugged-tui leftovers --ids"
            );
            println!("(instance IDs can contain serial numbers). Bluetooth: Settings > Bluetooth & devices.");
        }
        "fleet" => {
            if let Some(dir) = args.get(1) {
                app.fleet_dir = Some(dir.to_string());
            }
            match &app.fleet_dir {
                None if !demo => {
                    println!("No Fleet folder set. Pass one: plugged-tui fleet <folder>");
                    println!("or set it in the TUI (Fleet view, press f).");
                }
                _ => {
                    app.load_fleet_sync();
                    let hosts = app.fleet.as_ref().unwrap();
                    if hosts.is_empty() {
                        println!("No reports in the Fleet folder yet.");
                    }
                    for h in hosts {
                        let bad = h.count(plugged_core::Severity::Bad);
                        let warn = h.count(plugged_core::Severity::Warn);
                        let mark = if bad > 0 {
                            "!"
                        } else if warn > 0 {
                            "▲"
                        } else {
                            "●"
                        };
                        println!(
                            "{mark} {:<28} {:<14} {:<12} {}",
                            h.host,
                            if bad > 0 {
                                format!("{bad} problems")
                            } else if warn > 0 {
                                format!("{warn} warnings")
                            } else {
                                "OK".into()
                            },
                            format!("{} devices", h.devices),
                            app::fleet_age(h.generated_at)
                        );
                        for issue in &h.issues {
                            println!("    [{}] {}", issue.kind.label(), issue.title);
                        }
                    }
                }
            }
        }
        "apps" => {
            app.procs_grouped = !args.contains(&"--each");
            app.refresh_apps();
            for row in app.app_rows() {
                println!(
                    "{:<32} {:>6.1}%  {:>9}  {}",
                    row.name.chars().take(32).collect::<String>(),
                    row.cpu,
                    apps::fmt_mem(row.mem),
                    if row.pids.len() > 1 {
                        format!("x {}", row.pids.len())
                    } else {
                        row.pids[0].to_string()
                    }
                );
            }
        }
        "net" => {
            if args.contains(&"--out") {
                app.net_filter = crate::net::NetFilter::OutgoingOnly;
            } else if args.contains(&"--listen") {
                app.net_filter = crate::net::NetFilter::ListenOnly;
            }
            app.refresh_net();
            for row in app.net_rows() {
                println!(
                    "{:<32} {:<4} {:<28} {}x  open {}",
                    row.app.chars().take(32).collect::<String>(),
                    row.proto,
                    row.endpoint,
                    row.count,
                    row.now
                );
            }
        }
        "report" => {
            let to = args
                .iter()
                .position(|a| *a == "--to")
                .and_then(|i| args.get(i + 1));
            if args.contains(&"--to") && to.is_none() {
                eprintln!("--to needs a folder: plugged-tui report --json --to DIR");
                return;
            }
            if let Some(dir) = to {
                let meta = plugged_core::fleet::Meta {
                    host: plugged_probe::host_name(),
                    generated_at: app::now_unix(),
                    plugged: env!("CARGO_PKG_VERSION").to_string(),
                };
                let json = plugged_core::fleet::report_json(&app.snap, &app.issues, &meta);
                let path =
                    std::path::Path::new(dir).join(plugged_core::fleet::file_name(&meta.host));
                let tmp = path.with_extension("json.tmp");
                match std::fs::write(&tmp, json).and_then(|()| std::fs::rename(&tmp, &path)) {
                    Ok(()) => println!("{}", path.display()),
                    Err(e) => eprintln!("Couldn't write {}: {e}", path.display()),
                }
                return;
            }
            let text = if args.contains(&"--json") {
                let meta = plugged_core::fleet::Meta {
                    host: plugged_probe::host_name(),
                    generated_at: app::now_unix(),
                    plugged: env!("CARGO_PKG_VERSION").to_string(),
                };
                plugged_core::fleet::report_json(&app.snap, &app.issues, &meta)
            } else if args.contains(&"--csv") {
                plugged_core::report::csv(&app.snap)
            } else {
                plugged_core::report::markdown(&app.snap, &app.issues)
            };
            print!("{text}");
            if !text.ends_with('\n') {
                println!();
            }
        }
        _ => unreachable!(),
    }
}

/// Render one frame to stdout as text — for screenshots and checks.
fn print_frame(args: &[&str], demo: bool) {
    let (mut w, mut h) = (132u16, 38u16);
    let mut sub_arg: Option<usize> = None;
    let mut app = scanned_app(demo);
    let mut i = 1;
    while i < args.len() {
        match args[i] {
            "--view" if i + 1 < args.len() => {
                if let Some(view) = View::parse(args[i + 1]) {
                    app.view = view;
                }
                i += 2;
            }
            "--bus" if i + 1 < args.len() => {
                app.bus = Bus::ALL
                    .into_iter()
                    .find(|b| b.label().eq_ignore_ascii_case(args[i + 1]));
                if let Some(bus) = app.bus {
                    let names = [
                        "",
                        "usb",
                        "pcie",
                        "nvme",
                        "ram",
                        "bluetooth",
                        "display",
                        "network",
                        "system",
                    ];
                    let key = match bus {
                        Bus::Storage => "nvme",
                        Bus::Memory => "ram",
                        other => other.label(),
                    };
                    if let Some(pos) = names.iter().position(|n| n.eq_ignore_ascii_case(key)) {
                        app.sub[View::Devices.index()] = pos;
                    }
                }
                i += 2;
            }
            "--sub" if i + 1 < args.len() => {
                sub_arg = args[i + 1]
                    .parse::<usize>()
                    .ok()
                    .and_then(|n| n.checked_sub(1));
                i += 2;
            }
            "--query" if i + 1 < args.len() => {
                app.query = args[i + 1].to_string();
                i += 2;
            }
            "--fleet-dir" if i + 1 < args.len() => {
                app.fleet_dir = Some(args[i + 1].to_string());
                i += 2;
            }
            size => {
                if let Some((a, b)) = size.split_once('x') {
                    if let (Ok(a), Ok(b)) = (a.parse(), b.parse()) {
                        w = a;
                        h = b;
                    }
                }
                i += 1;
            }
        }
    }
    if let Some(index) = sub_arg {
        app.select_sub(index);
    }
    if app.view == View::Leftovers {
        app.load_leftovers_sync();
    }
    if app.view == View::Printers {
        app.load_printers_sync();
    }
    if app.view == View::Fleet {
        app.load_fleet_sync();
    }
    if app.view == View::Apps {
        app.refresh_apps();
    }
    if app.view == View::Net {
        for _ in 0..3 {
            app.refresh_net();
        }
    }
    if app.view == View::Lan {
        app.load_lan_sync();
    }
    app.clamp_selection();
    let backend = ratatui::backend::TestBackend::new(w, h);
    let mut terminal = Terminal::new(backend).expect("test backend");
    terminal.draw(|f| ui::draw(f, &app)).expect("draw");
    let buffer = terminal.backend().buffer().clone();
    let ansi = args.contains(&"--ansi");
    for y in 0..h {
        let mut line = String::new();
        for x in 0..w {
            let cell = &buffer[(x, y)];
            if ansi {
                if let (
                    ratatui::style::Color::Rgb(r, g, b),
                    ratatui::style::Color::Rgb(br, bg, bb),
                ) = (cell.fg, cell.bg)
                {
                    line.push_str(&format!("\x1b[38;2;{r};{g};{b};48;2;{br};{bg};{bb}m"));
                }
            }
            line.push_str(cell.symbol());
        }
        if ansi {
            line.push_str("\x1b[0m");
            println!("{line}");
        } else {
            println!("{}", line.trim_end());
        }
    }
}

fn run_tui(demo: bool) -> std::process::ExitCode {
    let mut app = App::new(demo);

    // Live updates: the OS tells us when something is plugged in or out.
    let (tx, rx) = mpsc::channel::<()>();
    let _watcher = if demo {
        None
    } else {
        plugged_probe::watch(move || {
            let _ = tx.send(());
        })
    };
    let mut pending_rescan: Option<Instant> = None;

    // Restore the terminal even on panic: raw mode, alternate screen
    // and mouse capture must never leak into the user's shell.
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        disable_raw_mode().ok();
        execute!(
            std::io::stdout(),
            DisableMouseCapture,
            LeaveAlternateScreen,
            crossterm::cursor::Show
        )
        .ok();
        default_hook(info);
    }));
    enable_raw_mode().expect("raw mode");
    let mut stdout = std::io::stdout();
    execute!(stdout, EnterAlternateScreen, EnableMouseCapture).expect("alternate screen");
    let backend = CrosstermBackend::new(stdout);
    let mut terminal = Terminal::new(backend).expect("terminal");

    let (ltx, lrx) = mpsc::channel::<plugged_core::Leftovers>();
    let (ftx, frx) = mpsc::channel::<Vec<plugged_core::fleet::Host>>();
    let (ntx, nrx) = mpsc::channel::<(Vec<String>, Vec<lan::LanHost>)>();
    let result = event_loop(
        &mut terminal,
        &mut app,
        &rx,
        &ltx,
        &lrx,
        &ftx,
        &frx,
        &ntx,
        &nrx,
        &mut pending_rescan,
    );

    disable_raw_mode().ok();
    execute!(
        terminal.backend_mut(),
        DisableMouseCapture,
        LeaveAlternateScreen
    )
    .ok();
    terminal.show_cursor().ok();

    match result {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("plugged-tui: {e}");
            std::process::ExitCode::FAILURE
        }
    }
}

fn event_loop(
    terminal: &mut Terminal<CrosstermBackend<Stdout>>,
    app: &mut App,
    rx: &mpsc::Receiver<()>,
    ltx: &mpsc::Sender<plugged_core::Leftovers>,
    lrx: &mpsc::Receiver<plugged_core::Leftovers>,
    ftx: &mpsc::Sender<Vec<plugged_core::fleet::Host>>,
    frx: &mpsc::Receiver<Vec<plugged_core::fleet::Host>>,
    ntx: &mpsc::Sender<(Vec<String>, Vec<lan::LanHost>)>,
    nrx: &mpsc::Receiver<(Vec<String>, Vec<lan::LanHost>)>,
    pending_rescan: &mut Option<Instant>,
) -> std::io::Result<()> {
    let mut mouse_applied = true; // capture enabled in run_tui
    let mut last_click: Option<(Instant, u16, u16, usize)> = None;
    loop {
        terminal.draw(|f| ui::draw(f, app))?;
        if !app.scanned {
            app.rescan(if app.demo { "DEMO" } else { "SCAN" });
            continue;
        }
        // Leftovers load off the UI thread, first time the view opens
        // and when r asks for a reload there.
        if let Ok(l) = lrx.try_recv() {
            let total = l.ghosts.len() + l.paired.len() + l.packages.len();
            app.leftovers = Some(l);
            app.leftovers_loading = false;
            app.status = format!("LEFTOVERS · {total} items");
            app.clamp_selection();
        }
        if app.view == View::Leftovers
            && !app.leftovers_loading
            && (app.leftovers.is_none() || app.leftovers_reload)
        {
            app.leftovers_reload = false;
            if app.demo {
                app.load_leftovers_sync();
            } else {
                app.leftovers_loading = true;
                let tx = ltx.clone();
                std::thread::spawn(move || {
                    let _ = tx.send(plugged_probe::leftovers());
                });
            }
            continue;
        }
        if app.view == View::Printers && (app.printers.is_none() || app.printers_reload) {
            app.load_printers_sync();
            app.status = format!(
                "PRINTERS · {} on this computer",
                app.printers.as_ref().map_or(0, |p| p.len())
            );
            continue;
        }
        // LAN scan runs off the UI thread (ping sweep takes seconds).
        if let Ok((subnets, hosts)) = nrx.try_recv() {
            app.status = format!("LAN · {} hosts on {}", hosts.len(), subnets.join(" "));
            app.lan_subnets = subnets;
            app.lan = Some(hosts);
            app.lan_loading = false;
            app.clamp_selection();
        }
        if app.view == View::Lan && !app.lan_loading && (app.lan.is_none() || app.lan_reload) {
            app.lan_reload = false;
            if app.demo {
                app.load_lan_sync();
                app.status = format!(
                    "LAN · {} hosts on {}",
                    app.lan.as_ref().map_or(0, |h| h.len()),
                    app.lan_subnets.join(" ")
                );
            } else {
                app.lan_loading = true;
                app.status = "Scanning LAN…".into();
                let tx = ntx.clone();
                std::thread::spawn(move || {
                    let subnets = lan::local_subnets();
                    let labels: Vec<String> = subnets.iter().map(|s| s.label()).collect();
                    let hosts = lan::scan_subnets(&subnets);
                    let _ = tx.send((labels, hosts));
                });
            }
            continue;
        }
        // Fleet reads its folder off the UI thread, when the view shows
        // and when r asks for a reload there.
        if let Ok(hosts) = frx.try_recv() {
            app.status = format!("FLEET · {} computers", hosts.len());
            app.fleet = Some(hosts);
            app.fleet_loading = false;
            app.clamp_selection();
        }
        if app.view == View::Fleet
            && !app.fleet_loading
            && (app.fleet.is_none() || app.fleet_reload)
            && (app.demo || app.fleet_dir.is_some())
        {
            app.fleet_reload = false;
            if app.demo {
                app.load_fleet_sync();
            } else {
                app.fleet_loading = true;
                let tx = ftx.clone();
                let dir = app.fleet_dir.clone().unwrap_or_default();
                std::thread::spawn(move || {
                    let _ = tx.send(app::read_fleet_dir(&dir));
                });
            }
            continue;
        }
        if rx.try_recv().is_ok() {
            // Debounce: one plug can fire several OS notifications.
            *pending_rescan = Some(Instant::now() + Duration::from_millis(400));
            while rx.try_recv().is_ok() {}
        }
        if pending_rescan.is_some_and(|t| Instant::now() >= t) {
            *pending_rescan = None;
            app.rescan("LIVE");
            continue;
        }
        if app.view == View::Net
            && app
                .net_at
                .is_none_or(|t| t.elapsed() >= Duration::from_secs(2))
        {
            app.refresh_net();
            continue;
        }
        if app.view == View::Apps
            && app.confirm_kill.is_none()
            && app
                .procs_at
                .is_none_or(|t| t.elapsed() >= Duration::from_secs(1))
        {
            app.refresh_apps();
            continue;
        }
        app.tick += 1;
        if !event::poll(Duration::from_millis(100))? {
            continue;
        }
        match event::read()? {
            Event::Mouse(mouse) => {
                handle_mouse(app, mouse, &mut last_click);
            }
            Event::Key(key) => {
                if key.kind == KeyEventKind::Release {
                    continue;
                }
                if handle_key(app, key.code, key.modifiers) {
                    return Ok(());
                }
            }
            _ => continue,
        }
        if app.mouse != mouse_applied {
            mouse_applied = app.mouse;
            if app.mouse {
                execute!(terminal.backend_mut(), EnableMouseCapture).ok();
            } else {
                execute!(terminal.backend_mut(), DisableMouseCapture).ok();
            }
        }
        if let Some(cmd) = app.pending_copy.take() {
            execute!(
                terminal.backend_mut(),
                crossterm::clipboard::CopyToClipboard::to_clipboard_from(cmd.as_str())
            )
            .ok();
        }
    }
}

/// Returns true when the app should quit.
fn handle_key(app: &mut App, code: KeyCode, modifiers: KeyModifiers) -> bool {
    if modifiers.contains(KeyModifiers::CONTROL) && code == KeyCode::Char('c') {
        return true;
    }
    if app.confirm_eject {
        match code {
            KeyCode::Char('y' | 'Y') => {
                app.confirm_eject = false;
                app.eject_selected();
                app.rescan("EJECT");
            }
            _ => app.confirm_eject = false,
        }
        return false;
    }
    if app.confirm_kill.is_some() {
        match code {
            KeyCode::Char('y' | 'Y') | KeyCode::Enter => app.do_end_task(),
            _ => app.confirm_kill = None,
        }
        return false;
    }
    if app.help {
        app.help = false;
        return false;
    }
    if app.confirm_rename.is_some() {
        match code {
            KeyCode::Char('y' | 'Y') | KeyCode::Enter => app.do_printer_rename(),
            _ => app.confirm_rename = None,
        }
        return false;
    }
    if app.printer_rename.is_some() {
        match code {
            KeyCode::Esc => app.printer_rename = None,
            KeyCode::Enter => app.submit_printer_rename(),
            KeyCode::Backspace => {
                if let Some((_, input)) = &mut app.printer_rename {
                    input.pop();
                }
            }
            KeyCode::Char(c) if !modifiers.contains(KeyModifiers::CONTROL) => {
                if let Some((_, input)) = &mut app.printer_rename {
                    input.push(c);
                }
            }
            _ => {}
        }
        return false;
    }
    if app.fleet_input.is_some() {
        match code {
            KeyCode::Esc => app.fleet_input = None,
            KeyCode::Enter => {
                let dir = app.fleet_input.take().unwrap_or_default();
                let dir = dir.trim().trim_matches('"').to_string();
                if std::path::Path::new(&dir).is_dir() {
                    app.set_fleet_dir(dir);
                } else {
                    app.status = format!("Fleet folder does not exist: {dir}");
                    app.fleet_input = Some(dir);
                }
            }
            KeyCode::Backspace => {
                if let Some(input) = &mut app.fleet_input {
                    input.pop();
                }
            }
            KeyCode::Char(c) if !modifiers.contains(KeyModifiers::CONTROL) => {
                if let Some(input) = &mut app.fleet_input {
                    input.push(c);
                }
            }
            _ => {}
        }
        return false;
    }
    if app.searching {
        match code {
            KeyCode::Esc => {
                app.query.clear();
                app.searching = false;
                app.selected = 0;
            }
            KeyCode::Enter => app.searching = false,
            KeyCode::Backspace => {
                app.query.pop();
                app.selected = 0;
            }
            KeyCode::Up => app.move_selection(-1),
            KeyCode::Down => app.move_selection(1),
            KeyCode::Char(c) if !modifiers.contains(KeyModifiers::CONTROL) => {
                app.query.push(c);
                app.selected = 0;
                app.detail_scroll = 0;
            }
            _ => {}
        }
        app.clamp_selection();
        return false;
    }

    match code {
        // Sub-item of the current view. Modal/search/fleet-input
        // modes returned above, so digits type normally there.
        KeyCode::Char(c @ '1'..='9') if !modifiers.contains(KeyModifiers::CONTROL) => {
            app.select_sub(c as usize - '1' as usize);
        }
        KeyCode::Char('q') => return true,
        KeyCode::Esc => {
            if app.query.is_empty() {
                return true;
            }
            app.query.clear();
            app.selected = 0;
        }
        KeyCode::Up | KeyCode::Char('k') => app.move_selection(-1),
        KeyCode::Down | KeyCode::Char('j') => app.move_selection(1),
        KeyCode::PageUp => app.move_selection(-10),
        KeyCode::PageDown => app.move_selection(10),
        KeyCode::Home | KeyCode::Char('g') => {
            app.selected = 0;
            app.detail_scroll = 0;
        }
        KeyCode::End | KeyCode::Char('G') => {
            app.selected = app.list_len().saturating_sub(1);
            app.detail_scroll = 0;
        }
        KeyCode::Char('J') => app.detail_scroll = app.detail_scroll.saturating_add(3),
        KeyCode::Char('K') if app.view == View::Apps => app.request_end_task(),
        KeyCode::Delete if app.view == View::Apps => app.request_end_task(),
        KeyCode::Char('t') if app.view == View::Apps => {
            let keep = app.selected_app().map(|r| r.name);
            app.procs_grouped = !app.procs_grouped;
            if let Some(name) = keep {
                if let Some(i) = app.app_rows().iter().position(|r| r.name == name) {
                    app.selected = i;
                }
            }
            app.status = if app.procs_grouped {
                "Apps grouped by program".into()
            } else {
                "Every process".into()
            };
        }
        KeyCode::Char('l') if app.view == View::Net => {
            let keep = app.selected_net().map(|e| (e.app, e.endpoint));
            app.net_filter = app.net_filter.next();
            app.sync_net_sub();
            app.selected = 0;
            if let Some((name, endpoint)) = keep {
                if let Some(i) = app
                    .net_rows()
                    .iter()
                    .position(|e| e.app == name && e.endpoint == endpoint)
                {
                    app.selected = i;
                }
            }
            app.status = match app.net_filter {
                crate::net::NetFilter::All => "All connections".into(),
                crate::net::NetFilter::ListenOnly => "Open ports only".into(),
                crate::net::NetFilter::OutgoingOnly => "Outgoing connections only".into(),
                crate::net::NetFilter::UdpOnly => "UDP sockets only".into(),
            };
        }
        KeyCode::Char('o') if app.view == View::Net => {
            let keep = app.selected_net().map(|e| (e.app, e.endpoint));
            app.net_sort = app.net_sort.next();
            if let Some((name, endpoint)) = keep {
                if let Some(i) = app
                    .net_rows()
                    .iter()
                    .position(|e| e.app == name && e.endpoint == endpoint)
                {
                    app.selected = i;
                }
            }
            app.status = format!("Sort by {}", app.net_sort.label());
        }
        KeyCode::Char('o') if app.view == View::Apps => {
            let keep = app.selected_app().map(|r| r.name);
            app.procs_sort = app.procs_sort.next();
            if let Some(name) = keep {
                if let Some(i) = app.app_rows().iter().position(|r| r.name == name) {
                    app.selected = i;
                }
            }
            app.status = format!("Sort by {}", app.procs_sort.label());
        }
        KeyCode::Char('K') => app.detail_scroll = app.detail_scroll.saturating_sub(3),
        KeyCode::Char('P') => {
            app.view = View::Apps;
            app.selected = 0;
            app.detail_scroll = 0;
            app.refresh_apps();
        }
        KeyCode::Char('R') => {
            app.view = View::Printers;
            app.selected = 0;
            app.detail_scroll = 0;
            if app.printers.is_none() {
                app.load_printers_sync();
            }
        }
        KeyCode::Char('L') => {
            app.view = View::Lan;
            app.selected = 0;
            app.detail_scroll = 0;
        }
        KeyCode::Char('N') => {
            app.view = View::Net;
            app.selected = 0;
            app.detail_scroll = 0;
            app.refresh_net();
        }
        KeyCode::Tab => {
            app.view = app.view.next();
            app.selected = 0;
            app.detail_scroll = 0;
        }
        KeyCode::BackTab => {
            app.view = app.view.prev();
            app.selected = 0;
            app.detail_scroll = 0;
        }
        KeyCode::Char('b') => app.cycle_bus(true),
        KeyCode::Char('B') => app.cycle_bus(false),
        KeyCode::Char('/') => app.searching = true,
        KeyCode::Char('r') | KeyCode::F(5) => {
            if app.view == View::Printers {
                app.printers_reload = true;
            } else if app.view == View::Leftovers {
                app.leftovers_reload = true;
            } else if app.view == View::Fleet {
                app.fleet_reload = true;
            } else if app.view == View::Apps {
                app.refresh_apps();
            } else if app.view == View::Net {
                app.refresh_net();
            } else if app.view == View::Lan {
                app.lan_reload = true;
            } else {
                app.rescan("RESCAN");
            }
        }
        KeyCode::Char('f') if app.view == View::Fleet => {
            app.fleet_input = Some(app.fleet_dir.clone().unwrap_or_default());
        }
        KeyCode::Char('s') if app.view == View::Fleet => {
            if app.fleet_dir.is_none() && !app.demo {
                app.status = "Set the Fleet folder first (f)".into();
            } else {
                app.toggle_fleet_share();
            }
        }
        KeyCode::Char('c') if app.view == View::Lan => {
            if let Some(ip) = app.selected_lan().map(|h| h.ip) {
                app.status = format!("Copied: {ip}");
                app.pending_copy = Some(ip.to_string());
            }
        }
        KeyCode::Char('c') => match app.selected_leftover_command() {
            Some(cmd) if app.view == View::Leftovers => {
                app.status = format!("Copied: {cmd}");
                app.pending_copy = Some(cmd);
            }
            _ if app.view == View::Leftovers => {
                app.status =
                    "Bluetooth pairings are removed in Settings > Bluetooth & devices".into();
            }
            _ => {}
        },
        KeyCode::Char('h') => {
            app.show_hidden = !app.show_hidden;
            app.status = if app.show_hidden {
                "Showing hidden / software devices".into()
            } else {
                "Hiding hidden / software devices".into()
            };
            app.clamp_selection();
        }
        KeyCode::Char('x') => app.export_report(),
        KeyCode::Char('E') => match app.selected_device().and_then(|d| d.eject.as_ref()) {
            Some(_) => app.confirm_eject = true,
            None => {
                app.status = "Selected device cannot be ejected".into();
            }
        },
        KeyCode::Char('m') => {
            app.mouse = !app.mouse;
            app.status = if app.mouse {
                "Mouse on: click tabs, sub-items, rows; wheel scrolls".into()
            } else {
                "Mouse off: terminal text selection/copy works; m turns it back on".into()
            };
        }
        KeyCode::Char('?') => app.help = true,
        KeyCode::Enter if app.view == View::Issues => app.jump_to_selected_issue_device(),
        KeyCode::Enter if app.view == View::Printers => app.begin_printer_rename(),
        KeyCode::Enter if app.view == View::Lan => {
            if let Some(ip) = app.selected_lan().map(|h| h.ip) {
                app.status = format!("Copied: {ip}");
                app.pending_copy = Some(ip.to_string());
            }
        }
        _ => {}
    }
    false
}

/// Mouse: click only (no drag/selection). Hit rects come from the
/// last drawn frame, so they match the screen at any terminal size.
fn handle_mouse(
    app: &mut App,
    mouse: MouseEvent,
    last_click: &mut Option<(Instant, u16, u16, usize)>,
) {
    if !app.mouse {
        return;
    }
    let (x, y) = (mouse.column, mouse.row);
    let hits = app.hits.borrow().clone();

    // Confirmation dialogs: only [Y]/[N] react, clicks elsewhere do
    // nothing (never confirm or cancel by accident).
    if app.confirm_eject || app.confirm_kill.is_some() || app.confirm_rename.is_some() {
        if mouse.kind != MouseEventKind::Down(MouseButton::Left) {
            return;
        }
        if hits.confirm_yes.is_some_and(|r| r.contains(x, y)) {
            if app.confirm_eject {
                app.confirm_eject = false;
                app.eject_selected();
                app.rescan("EJECT");
            } else if app.confirm_kill.is_some() {
                app.do_end_task();
            } else {
                app.do_printer_rename();
            }
        } else if hits.confirm_no.is_some_and(|r| r.contains(x, y)) {
            app.confirm_eject = false;
            app.confirm_kill = None;
            app.confirm_rename = None;
        }
        return;
    }
    if app.help {
        if mouse.kind == MouseEventKind::Down(MouseButton::Left) {
            app.help = false;
        }
        return;
    }
    // Typing a printer name / Fleet folder: clicks must not lose input.
    if app.printer_rename.is_some() || app.fleet_input.is_some() {
        return;
    }

    match mouse.kind {
        MouseEventKind::ScrollDown | MouseEventKind::ScrollUp => {
            let down = mouse.kind == MouseEventKind::ScrollDown;
            if hits.detail.is_some_and(|r| r.contains(x, y)) && app.list_len() > 0 {
                // Wheel over the detail panel scrolls the detail.
                app.detail_scroll = if down {
                    app.detail_scroll.saturating_add(3)
                } else {
                    app.detail_scroll.saturating_sub(3)
                };
            } else if app.list_len() > 0 {
                app.move_selection(if down { 3 } else { -3 });
            } else {
                // Board / Log: the whole body is scrollable text.
                app.detail_scroll = if down {
                    app.detail_scroll.saturating_add(3)
                } else {
                    app.detail_scroll.saturating_sub(3)
                };
            }
        }
        MouseEventKind::Down(MouseButton::Left) => {
            if let Some(view) = hits.tab_at(x, y) {
                if !app.searching && view != app.view {
                    app.view = view;
                    app.selected = 0;
                    app.detail_scroll = 0;
                    match view {
                        View::Apps => app.refresh_apps(),
                        View::Net => app.refresh_net(),
                        View::Printers if app.printers.is_none() => app.load_printers_sync(),
                        _ => {}
                    }
                }
                *last_click = None;
                return;
            }
            if let Some(sub) = hits.sub_at(x, y) {
                if !app.searching {
                    app.select_sub(sub);
                }
                *last_click = None;
                return;
            }
            if let Some(row) = hits.row_at(x, y) {
                let now = Instant::now();
                let double = last_click.is_some_and(|(t, lx, ly, lrow)| {
                    lrow == row
                        && lx == x
                        && ly == y
                        && now.duration_since(t) < Duration::from_millis(400)
                });
                app.selected = row;
                app.detail_scroll = 0;
                app.clamp_selection();
                if double {
                    *last_click = None;
                    // Primary action of the view, same as its key;
                    // destructive ones still ask first.
                    match app.view {
                        View::Printers => app.begin_printer_rename(),
                        View::Issues => app.jump_to_selected_issue_device(),
                        View::Apps => app.request_end_task(),
                        _ => {}
                    }
                } else {
                    *last_click = Some((now, x, y, row));
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod mouse_tests {
    use super::*;
    use crate::app::HitRect;

    fn click(x: u16, y: u16) -> MouseEvent {
        MouseEvent {
            kind: MouseEventKind::Down(MouseButton::Left),
            column: x,
            row: y,
            modifiers: KeyModifiers::NONE,
        }
    }

    fn demo_app() -> App {
        let mut app = App::new(true);
        app.rescan("DEMO");
        app
    }

    #[test]
    fn click_tab_sub_and_row() {
        let mut app = demo_app();
        {
            let mut hits = app.hits.borrow_mut();
            hits.tabs.push((
                HitRect {
                    x: 10,
                    y: 4,
                    width: 8,
                    height: 1,
                },
                View::Printers,
            ));
            hits.subs.push((
                HitRect {
                    x: 2,
                    y: 5,
                    width: 6,
                    height: 1,
                },
                1,
            ));
            hits.rows.push((
                HitRect {
                    x: 2,
                    y: 8,
                    width: 40,
                    height: 1,
                },
                2,
            ));
        }
        let mut last = None;
        handle_mouse(&mut app, click(3, 5), &mut last);
        assert_eq!(app.sub_of(View::Devices), 1, "sub click selects filter");
        handle_mouse(&mut app, click(5, 8), &mut last);
        assert_eq!(app.selected, 2, "row click selects row");
        handle_mouse(&mut app, click(12, 4), &mut last);
        assert_eq!(app.view, View::Printers, "tab click switches view");
        assert_eq!(app.selected, 0);
    }

    #[test]
    fn double_click_printer_starts_rename() {
        let mut app = demo_app();
        app.view = View::Printers;
        app.load_printers_sync();
        app.hits.borrow_mut().rows.push((
            HitRect {
                x: 2,
                y: 8,
                width: 40,
                height: 1,
            },
            0,
        ));
        let mut last = None;
        handle_mouse(&mut app, click(5, 8), &mut last);
        assert!(app.printer_rename.is_none(), "single click only selects");
        handle_mouse(&mut app, click(5, 8), &mut last);
        assert!(app.printer_rename.is_some(), "double click = Enter action");
    }

    #[test]
    fn wheel_scrolls_selection_and_m_toggles() {
        let mut app = demo_app();
        let mut last = None;
        let wheel = MouseEvent {
            kind: MouseEventKind::ScrollDown,
            column: 5,
            row: 10,
            modifiers: KeyModifiers::NONE,
        };
        handle_mouse(&mut app, wheel, &mut last);
        assert_eq!(app.selected, 3);
        assert!(app.mouse, "mouse on by default");
        assert!(!handle_key(
            &mut app,
            KeyCode::Char('m'),
            KeyModifiers::NONE
        ));
        assert!(!app.mouse, "m turns mouse off");
        handle_mouse(&mut app, wheel, &mut last);
        assert_eq!(app.selected, 3, "no mouse handling while off");
    }

    #[test]
    fn confirm_clicks_only_on_buttons() {
        let mut app = demo_app();
        app.confirm_rename = Some(("Old".into(), "New".into()));
        {
            let mut hits = app.hits.borrow_mut();
            hits.confirm_yes = Some(HitRect {
                x: 20,
                y: 12,
                width: 10,
                height: 1,
            });
            hits.confirm_no = Some(HitRect {
                x: 38,
                y: 12,
                width: 10,
                height: 1,
            });
        }
        let mut last = None;
        handle_mouse(&mut app, click(5, 5), &mut last);
        assert!(app.confirm_rename.is_some(), "click elsewhere keeps dialog");
        handle_mouse(&mut app, click(40, 12), &mut last);
        assert!(app.confirm_rename.is_none(), "[N] cancels");
    }
}
