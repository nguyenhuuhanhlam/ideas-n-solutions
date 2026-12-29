//! App state: the latest snapshot, the issue list derived from it, and
//! where the user is looking (view, bus filter, find box, selection).

use plugged_core::events::{self, EventKind};
use plugged_core::fleet::{self, Host};
use plugged_core::leftovers::{delete_command, remove_command, Care};
use plugged_core::query::Query;
use plugged_core::{
    issues as compute_issues, Bus, Device, DropoutTracker, History, Issue, Leftovers, Port,
    Severity, Snapshot,
};
use std::cell::RefCell;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum View {
    Devices,
    Issues,
    Ports,
    Printers,
    Leftovers,
    Fleet,
    Apps,
    Net,
    Lan,
    Board,
    Log,
}

/// One row of the Leftovers view: a ghost device, a paired Bluetooth
/// device that isn't connected, or a driver package. Indices point into
/// the matching vec of `Leftovers`.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum LeftoverRow {
    Ghost(usize),
    Paired(usize),
    Package(usize),
}

impl View {
    pub const ALL: [View; 11] = [
        View::Devices,
        View::Issues,
        View::Ports,
        View::Printers,
        View::Leftovers,
        View::Fleet,
        View::Apps,
        View::Net,
        View::Lan,
        View::Board,
        View::Log,
    ];

    pub fn label(self) -> &'static str {
        match self {
            View::Devices => "DEVICES",
            View::Issues => "ISSUES",
            View::Ports => "PORTS",
            View::Printers => "PRINTERS",
            View::Leftovers => "LEFTOVERS",
            View::Fleet => "FLEET",
            View::Apps => "APPS",
            View::Net => "NET",
            View::Lan => "LAN",
            View::Board => "BOARD",
            View::Log => "LOG",
        }
    }

    pub fn parse(s: &str) -> Option<View> {
        View::ALL
            .into_iter()
            .find(|v| v.label().eq_ignore_ascii_case(s))
    }

    pub fn next(self) -> View {
        let i = View::ALL.iter().position(|v| *v == self).unwrap_or(0);
        View::ALL[(i + 1) % View::ALL.len()]
    }

    pub fn index(self) -> usize {
        View::ALL.iter().position(|v| *v == self).unwrap_or(0)
    }

    /// Sub-items shown in the row under the main tabs for this view.
    /// Keys 1-9 select them; every view remembers its own choice.
    /// An empty list would render as "---" so the layout never jumps.
    pub fn sub_items(self) -> &'static [&'static str] {
        match self {
            View::Devices => &[
                "ALL",
                "USB",
                "PCIe",
                "NVMe",
                "RAM",
                "Bluetooth",
                "Display",
                "Network",
                "System",
            ],
            View::Issues => &["ALL", "SLOW LINKS", "PROBLEMS", "WARNINGS"],
            View::Ports => &["ALL", "FREE", "OCCUPIED", "USB-C", "USB-A"],
            View::Printers => &["ALL", "READY", "OFFLINE", "DEFAULT", "SHARED"],
            View::Leftovers => &[
                "ALL",
                "GHOST DEVICES",
                "BLUETOOTH PAIRED",
                "DRIVER PACKAGES",
            ],
            View::Fleet => &["ALL MACHINES", "PROBLEMS FIRST", "ONLINE"],
            View::Apps => &["ALL", "USER APPS", "SYSTEM", "BACKGROUND"],
            View::Net => &["ALL", "LISTEN", "OUTGOING", "UDP"],
            View::Lan => &["ALL", "WINDOWS PC", "PRINTERS", "SSH", "WEB"],
            View::Board => &["ALL", "BOTTLENECKS"],
            View::Log => &["ALL", "EVENTS", "ERRORS"],
        }
    }

    pub fn prev(self) -> View {
        let i = View::ALL.iter().position(|v| *v == self).unwrap_or(0);
        View::ALL[(i + View::ALL.len() - 1) % View::ALL.len()]
    }
}

pub fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn clock() -> String {
    let (h, m, s) = plugged_probe::local_clock();
    format!("{h:02}:{m:02}:{s:02}")
}

/// Start of today (unix seconds), for "dropouts today".
fn today_start(now: u64) -> u64 {
    let (h, m, s) = plugged_probe::local_clock();
    now.saturating_sub(u64::from(h) * 3600 + u64::from(m) * 60 + u64::from(s))
}

fn settings_path() -> Option<std::path::PathBuf> {
    plugged_core::paths::settings_dir().map(|d| d.join("settings.json"))
}

/// Every Plugged report in a Fleet folder, worst first. Files that are
/// not reports, and files over 16 MB, are skipped (upstream's rules).
pub fn read_fleet_dir(dir: &str) -> Vec<Host> {
    let mut hosts: Vec<Host> = std::fs::read_dir(dir)
        .map(|it| {
            it.flatten()
                .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
                .filter(|e| e.metadata().is_ok_and(|m| m.len() < 16 << 20))
                .filter_map(|e| {
                    let stem = e
                        .path()
                        .file_stem()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_default();
                    let text = std::fs::read_to_string(e.path()).ok()?;
                    fleet::parse(&text, &stem)
                })
                .collect()
        })
        .unwrap_or_default();
    fleet::sort(&mut hosts);
    hosts
}

/// "just now", "5 min ago", "3 h ago", "2 days ago".
pub fn fleet_age(at: u64) -> String {
    if at == 0 {
        return "unknown time".into();
    }
    let s = now_unix().saturating_sub(at);
    match s {
        0..=59 => "just now".into(),
        60..=3599 => format!("{} min ago", s / 60),
        3600..=86_399 => format!("{} h ago", s / 3600),
        _ => format!("{} days ago", s / 86_400),
    }
}

/// A screen rectangle recorded while drawing, for mouse hit-testing.
/// Coordinates are terminal cells, exactly as rendered last frame, so
/// clicks stay correct after a resize (the next frame re-records).
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct HitRect {
    pub x: u16,
    pub y: u16,
    pub width: u16,
    pub height: u16,
}

impl HitRect {
    pub fn contains(&self, x: u16, y: u16) -> bool {
        self.width > 0
            && self.height > 0
            && x >= self.x
            && x < self.x.saturating_add(self.width)
            && y >= self.y
            && y < self.y.saturating_add(self.height)
    }
}

/// Clickable areas of the last drawn frame.
#[derive(Clone, Default, Debug)]
pub struct HitMap {
    pub tabs: Vec<(HitRect, View)>,
    pub subs: Vec<(HitRect, usize)>,
    /// Visible list rows: (rect, index into the current filtered list).
    pub rows: Vec<(HitRect, usize)>,
    /// Detail panel (wheel scrolls it instead of the list).
    pub detail: Option<HitRect>,
    pub confirm_yes: Option<HitRect>,
    pub confirm_no: Option<HitRect>,
    pub help: Option<HitRect>,
}

impl HitMap {
    pub fn tab_at(&self, x: u16, y: u16) -> Option<View> {
        self.tabs
            .iter()
            .find(|(r, _)| r.contains(x, y))
            .map(|(_, v)| *v)
    }
    pub fn sub_at(&self, x: u16, y: u16) -> Option<usize> {
        self.subs
            .iter()
            .find(|(r, _)| r.contains(x, y))
            .map(|(_, i)| *i)
    }
    pub fn row_at(&self, x: u16, y: u16) -> Option<usize> {
        self.rows
            .iter()
            .find(|(r, _)| r.contains(x, y))
            .map(|(_, i)| *i)
    }
}

pub struct App {
    pub snap: Snapshot,
    pub issues: Vec<Issue>,
    pub view: View,
    /// Selected sub-item index per view (keys 1-9).
    pub sub: [usize; 11],
    /// Devices bus filter, derived from the Devices sub-item.
    /// None = every bus.
    pub bus: Option<Bus>,
    pub query: String,
    pub searching: bool,
    pub show_hidden: bool,
    pub selected: usize,
    pub detail_scroll: u16,
    pub status: String,
    pub host: String,
    pub last_scan: String,
    pub demo: bool,
    pub help: bool,
    pub confirm_eject: bool,
    pub history: History,
    /// Loaded lazily the first time the Leftovers view opens (it reads
    /// every device Windows ever saw, so it is slower than a snapshot).
    pub leftovers: Option<Leftovers>,
    pub leftovers_loading: bool,
    pub leftovers_reload: bool,
    /// A remove command the event loop should put on the clipboard.
    pub pending_copy: Option<String>,
    /// Fleet (F44): the shared folder, whether this computer puts its
    /// report there, and the hosts read from it. The folder + share
    /// switch live in upstream Plugged's own settings.json, so the GPUI
    /// app and this TUI share one Fleet setup.
    pub fleet_dir: Option<String>,
    pub fleet_share: bool,
    pub fleet: Option<Vec<Host>>,
    pub fleet_loading: bool,
    pub fleet_reload: bool,
    /// Some while the user types a Fleet folder path.
    pub fleet_input: Option<String>,
    /// Running apps (processes). Refreshed every second while the Apps
    /// view shows; `sys` is kept so CPU % has a previous sample.
    pub procs: Vec<crate::apps::ProcRow>,
    pub procs_grouped: bool,
    pub procs_sort: crate::apps::ProcSort,
    pub procs_at: Option<std::time::Instant>,
    sys: sysinfo::System,
    /// End-task confirmation: (app name, [(pid, start_time), …]).
    pub confirm_kill: Option<(String, Vec<(u32, u64)>)>,
    /// Printers on this computer, loaded when the view first opens
    /// (and on r there). Rename input: (old name, typed name);
    /// confirmation: (old name, new name).
    pub printers: Option<Vec<crate::printers::Printer>>,
    pub printers_reload: bool,
    pub printer_rename: Option<(String, String)>,
    pub confirm_rename: Option<(String, String)>,
    /// Open ports + interaction log (logged once per app+endpoint,
    /// counted). Refreshed every 2 s while the Net view shows.
    pub net_log: crate::net::InteractionLog,
    pub net_filter: crate::net::NetFilter,
    pub net_sort: crate::net::NetSort,
    pub net_at: Option<std::time::Instant>,
    /// LAN scan results; scanned on a worker thread when the view
    /// first opens and on r there. None = not scanned yet.
    pub lan: Option<Vec<crate::lan::LanHost>>,
    pub lan_subnets: Vec<String>,
    pub lan_loading: bool,
    pub lan_reload: bool,
    net_round: u64,
    tracker: DropoutTracker,
    pub log_lines: Vec<String>,
    pub tick: u64,
    pub scanned: bool,
    /// Mouse capture on (default). Key m toggles it so terminal text
    /// selection/copy works again while off.
    pub mouse: bool,
    /// Clickable rects from the last drawn frame (ui::draw records).
    pub hits: RefCell<HitMap>,
}

impl App {
    pub fn new(demo: bool) -> App {
        let mut app = App {
            snap: Snapshot::default(),
            issues: Vec::new(),
            view: View::Devices,
            sub: [0; 11],
            bus: None,
            query: String::new(),
            searching: false,
            show_hidden: false,
            selected: 0,
            detail_scroll: 0,
            status: "SCANNING HARDWARE…".into(),
            host: if demo {
                "DEMO".into()
            } else {
                let h = plugged_probe::host_name();
                if h.is_empty() {
                    "THIS COMPUTER".into()
                } else {
                    h
                }
            },
            last_scan: "--:--:--".into(),
            demo,
            help: false,
            confirm_eject: false,
            history: History::default(),
            leftovers: None,
            leftovers_loading: false,
            leftovers_reload: false,
            pending_copy: None,
            fleet_dir: None,
            fleet_share: false,
            fleet: None,
            fleet_loading: false,
            fleet_reload: false,
            fleet_input: None,
            procs: Vec::new(),
            procs_grouped: true,
            procs_sort: crate::apps::ProcSort::Cpu,
            procs_at: None,
            sys: sysinfo::System::new(),
            confirm_kill: None,
            printers: None,
            printers_reload: false,
            printer_rename: None,
            confirm_rename: None,
            net_log: crate::net::InteractionLog::default(),
            net_filter: crate::net::NetFilter::All,
            net_sort: crate::net::NetSort::Count,
            net_at: None,
            lan: None,
            lan_subnets: Vec::new(),
            lan_loading: false,
            lan_reload: false,
            net_round: 0,
            tracker: DropoutTracker::default(),
            log_lines: Vec::new(),
            tick: 0,
            scanned: false,
            mouse: true,
            hits: RefCell::new(HitMap::default()),
        };
        app.load_fleet_settings();
        app
    }

    /// Fleet settings from upstream Plugged's settings.json (same file,
    /// same keys), or $PLUGGED_FLEET_DIR when set.
    pub fn load_fleet_settings(&mut self) {
        if self.demo {
            return;
        }
        if let Ok(dir) = std::env::var("PLUGGED_FLEET_DIR") {
            if !dir.is_empty() {
                self.fleet_dir = Some(dir);
            }
        }
        let Some(path) = settings_path() else { return };
        let Ok(text) = std::fs::read_to_string(path) else {
            return;
        };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
            return;
        };
        if self.fleet_dir.is_none() {
            self.fleet_dir = v
                .get("fleet_dir")
                .and_then(|x| x.as_str())
                .filter(|d| !d.is_empty())
                .map(str::to_string);
        }
        self.fleet_share = v
            .get("fleet_share")
            .and_then(|x| x.as_bool())
            .unwrap_or(false);
    }

    /// Write fleet_dir / fleet_share back, preserving every other key
    /// upstream Plugged keeps in settings.json.
    pub fn save_fleet_settings(&self) {
        if self.demo {
            return;
        }
        let Some(path) = settings_path() else { return };
        let mut v = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
            .filter(|v| v.is_object())
            .unwrap_or_else(|| serde_json::json!({}));
        v["fleet_dir"] = match &self.fleet_dir {
            Some(d) => serde_json::Value::String(d.clone()),
            None => serde_json::Value::Null,
        };
        v["fleet_share"] = serde_json::Value::Bool(self.fleet_share);
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(&path, serde_json::to_string_pretty(&v).unwrap_or_default());
    }

    /// Read the hardware (or the demo data) and fold it into the state:
    /// diff events, dropout tracking, issue rules.
    pub fn rescan(&mut self, reason: &str) {
        let snap = if self.demo {
            crate::demo::snapshot()
        } else {
            plugged_probe::snapshot()
        };
        self.apply(snap, reason);
    }

    fn apply(&mut self, snap: Snapshot, reason: &str) {
        let now = now_unix();
        if self.scanned {
            for e in events::diff(&self.snap, &snap, now) {
                self.log_lines.push(format!(
                    "{} {:<12} {} — {}",
                    clock(),
                    e.kind.label().to_uppercase(),
                    e.name,
                    e.detail
                ));
            }
        }
        let dropped = self.tracker.observe(&snap, now, &mut self.history.dropouts);
        for id in &dropped {
            let e = events::dropout_event(&snap, id, &self.history.dropouts, now);
            self.log_lines.push(format!(
                "{} {:<12} {} — {}",
                clock(),
                EventKind::Dropout.label().to_uppercase(),
                e.name,
                e.detail
            ));
        }
        self.snap = snap;
        self.issues = compute_issues(&self.snap, &self.history.dropouts, today_start(now));
        self.issues.sort_by_key(|i| match i.severity {
            Severity::Bad => 0,
            Severity::Warn => 1,
            Severity::Info => 2,
        });
        self.last_scan = clock();
        self.scanned = true;
        self.status = format!(
            "{reason} · {} devices · {} issues",
            self.snap.connected().count(),
            self.issues.len()
        );
        if self.fleet_share && !self.demo {
            self.share_fleet_report();
        }
        if self.log_lines.len() > 500 {
            let excess = self.log_lines.len() - 500;
            self.log_lines.drain(..excess);
        }
        self.clamp_selection();
    }

    fn haystack(&self, d: &Device) -> String {
        let mut s = format!(
            "{} {} {} {} {:?}",
            d.name,
            d.kind.group(),
            d.bus_label,
            d.bus.label(),
            d.kind
        );
        if let Some(p) = d.port.as_deref().and_then(|p| self.snap.port(p)) {
            s.push(' ');
            s.push_str(&p.name);
        }
        if let Some(m) = &d.manufacturer {
            s.push(' ');
            s.push_str(m);
        }
        if let (Some(v), Some(p)) = (d.vendor_id, d.product_id) {
            s.push_str(&format!(" {v:04x} {p:04x} {v:04x}:{p:04x}"));
        }
        for (_, v) in &d.extra {
            s.push(' ');
            s.push_str(v);
        }
        for i in self.issues.iter().filter(|i| i.device == d.id) {
            s.push(' ');
            s.push_str(&i.title);
        }
        s.to_lowercase()
    }

    /// Devices the current bus filter + find box keep, grouped by bus.
    pub fn filtered_devices(&self) -> Vec<&Device> {
        let q = Query::parse(&self.query);
        let mut out: Vec<&Device> = self
            .snap
            .devices
            .iter()
            .filter(|d| self.show_hidden || !d.hidden)
            .filter(|d| self.bus.is_none_or(|b| d.bus == b))
            .filter(|d| q.keys_match(d))
            .filter(|d| {
                q.words.is_empty() || {
                    let h = self.haystack(d);
                    q.words.iter().all(|w| h.contains(w.as_str()))
                }
            })
            .collect();
        out.sort_by(|a, b| {
            a.bus
                .cmp(&b.bus)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        out
    }

    pub fn filtered_issues(&self) -> Vec<&Issue> {
        let q = self.query.to_lowercase();
        let sub = self.sub_of(View::Issues);
        self.issues
            .iter()
            .filter(|i| match sub {
                1 => format!("{:?}", i.kind) == "Speed",
                2 => i.severity == Severity::Bad,
                3 => i.severity == Severity::Warn,
                _ => true,
            })
            .filter(|i| {
                q.is_empty()
                    || i.title.to_lowercase().contains(&q)
                    || i.advice.to_lowercase().contains(&q)
            })
            .collect()
    }

    /// Free ports first, then the rest, each by name.
    pub fn filtered_ports(&self) -> Vec<&Port> {
        let q = self.query.to_lowercase();
        let sub = self.sub_of(View::Ports);
        let mut out: Vec<&Port> = self
            .snap
            .ports
            .iter()
            .filter(|p| match sub {
                1 => self.port_free(p),
                2 => !self.port_free(p),
                3 => format!("{:?}", p.kind) == "UsbC",
                4 => format!("{:?}", p.kind) == "UsbA",
                _ => true,
            })
            .filter(|p| {
                q.is_empty()
                    || p.name.to_lowercase().contains(&q)
                    || p.spec.to_lowercase().contains(&q)
            })
            .collect();
        out.sort_by(|a, b| {
            self.port_free(b)
                .cmp(&self.port_free(a))
                .then_with(|| a.name.cmp(&b.name))
        });
        out
    }

    pub fn port_free(&self, p: &Port) -> bool {
        p.user_visible && self.snap.on_port(&p.id).next().is_none()
    }

    pub fn list_len(&self) -> usize {
        match self.view {
            View::Devices => self.filtered_devices().len(),
            View::Issues => self.filtered_issues().len(),
            View::Ports => self.filtered_ports().len(),
            View::Printers => self.filtered_printers().len(),
            View::Leftovers => self.filtered_leftovers().len(),
            View::Fleet => self.filtered_fleet().len(),
            View::Apps => self.app_rows().len(),
            View::Net => self.net_rows().len(),
            View::Lan => self.filtered_lan().len(),
            View::Board | View::Log => 0,
        }
    }

    pub fn clamp_selection(&mut self) {
        let len = self.list_len();
        if len == 0 {
            self.selected = 0;
        } else if self.selected >= len {
            self.selected = len - 1;
        }
    }

    pub fn move_selection(&mut self, delta: isize) {
        let len = self.list_len();
        if len == 0 {
            return;
        }
        let cur = self.selected as isize;
        self.selected = (cur + delta).clamp(0, len as isize - 1) as usize;
        self.detail_scroll = 0;
    }

    pub fn selected_device(&self) -> Option<&Device> {
        match self.view {
            View::Devices => self.filtered_devices().get(self.selected).copied(),
            View::Issues => self
                .filtered_issues()
                .get(self.selected)
                .and_then(|i| self.snap.device(&i.device)),
            _ => None,
        }
    }

    /// Enter on an issue: open that device in the Devices view.
    pub fn jump_to_selected_issue_device(&mut self) {
        let issues = self.filtered_issues();
        let Some(issue) = issues.get(self.selected) else {
            return;
        };
        let id = issue.device.clone();
        self.view = View::Devices;
        self.sub[View::Devices.index()] = 0;
        self.bus = None;
        self.query.clear();
        if let Some(pos) = self.filtered_devices().iter().position(|d| d.id == id) {
            self.selected = pos;
        }
        self.detail_scroll = 0;
    }

    pub fn sub_of(&self, view: View) -> usize {
        self.sub[view.index()].min(view.sub_items().len().saturating_sub(1))
    }

    /// Bus behind a Devices sub-item index.
    fn device_bus(index: usize) -> Option<Bus> {
        match index {
            1 => Some(Bus::Usb),
            2 => Some(Bus::Pcie),
            3 => Some(Bus::Storage),
            4 => Some(Bus::Memory),
            5 => Some(Bus::Bluetooth),
            6 => Some(Bus::Display),
            7 => Some(Bus::Network),
            8 => Some(Bus::System),
            _ => None,
        }
    }

    /// Select sub-item `index` (0-based) of the current view.
    pub fn select_sub(&mut self, index: usize) {
        let items = self.view.sub_items();
        if index >= items.len() {
            return;
        }
        self.sub[self.view.index()] = index;
        if self.view == View::Devices {
            self.bus = Self::device_bus(index);
        }
        if self.view == View::Net {
            self.net_filter = match index {
                1 => crate::net::NetFilter::ListenOnly,
                2 => crate::net::NetFilter::OutgoingOnly,
                3 => crate::net::NetFilter::UdpOnly,
                _ => crate::net::NetFilter::All,
            };
        }
        self.selected = 0;
        self.detail_scroll = 0;
        self.status = format!("{} · {}", self.view.label(), items[index]);
        self.clamp_selection();
    }

    /// Keep the Net sub-item in step when 'l' cycles the filter.
    pub fn sync_net_sub(&mut self) {
        self.sub[View::Net.index()] = match self.net_filter {
            crate::net::NetFilter::All => 0,
            crate::net::NetFilter::ListenOnly => 1,
            crate::net::NetFilter::OutgoingOnly => 2,
            crate::net::NetFilter::UdpOnly => 3,
        };
    }

    /// Cycle the current view's sub-item (b / B).
    pub fn cycle_bus(&mut self, forward: bool) {
        let n = self.view.sub_items().len();
        if n == 0 {
            return;
        }
        let i = self.sub_of(self.view);
        self.select_sub(if forward {
            (i + 1) % n
        } else {
            (i + n - 1) % n
        });
    }

    /// Read printers now (plain commands, frame dumps, first open).
    pub fn load_printers_sync(&mut self) {
        self.printers = Some(if self.demo {
            crate::demo::printers()
        } else {
            crate::printers::list()
        });
        self.printers_reload = false;
        self.clamp_selection();
    }

    pub fn filtered_printers(&self) -> Vec<&crate::printers::Printer> {
        use crate::printers::PrinterState;
        let Some(printers) = &self.printers else {
            return Vec::new();
        };
        let q = self.query.to_lowercase();
        let sub = self.sub_of(View::Printers);
        printers
            .iter()
            .filter(|p| match sub {
                1 => p.state == PrinterState::Ready,
                2 => p.state == PrinterState::Offline,
                3 => p.is_default,
                4 => p.shared,
                _ => true,
            })
            .filter(|p| {
                q.is_empty()
                    || format!(
                        "{} {} {} {} {}",
                        p.name, p.driver, p.port, p.location, p.comment
                    )
                    .to_lowercase()
                    .contains(&q)
            })
            .collect()
    }

    pub fn selected_printer(&self) -> Option<&crate::printers::Printer> {
        self.filtered_printers().get(self.selected).copied()
    }

    /// Scan the LAN now (plain command, frame dump, demo).
    pub fn load_lan_sync(&mut self) {
        if self.demo {
            self.lan = Some(crate::demo::lan_hosts());
            self.lan_subnets = vec!["192.168.1.0/24".into()];
        } else {
            let subnets = crate::lan::local_subnets();
            self.lan_subnets = subnets.iter().map(|s| s.label()).collect();
            self.lan = Some(crate::lan::scan_subnets(&subnets));
        }
        self.lan_loading = false;
        self.lan_reload = false;
        self.clamp_selection();
    }

    pub fn filtered_lan(&self) -> Vec<&crate::lan::LanHost> {
        let Some(hosts) = &self.lan else {
            return Vec::new();
        };
        let q = self.query.to_lowercase();
        let sub = self.sub_of(View::Lan);
        hosts
            .iter()
            .filter(|h| match sub {
                1 => h.has(445) || h.has(3389),
                2 => h.has(9100) || h.has(631),
                3 => h.has(22),
                4 => h.has(80) || h.has(443) || h.has(8080),
                _ => true,
            })
            .filter(|h| {
                q.is_empty()
                    || format!(
                        "{} {} {} {} {}",
                        h.ip,
                        h.hostname,
                        h.mac,
                        h.vendor,
                        h.kind()
                    )
                    .to_lowercase()
                    .contains(&q)
            })
            .collect()
    }

    pub fn selected_lan(&self) -> Option<&crate::lan::LanHost> {
        self.filtered_lan().get(self.selected).copied()
    }

    /// Enter in the Printers view: start renaming the selected one.
    pub fn begin_printer_rename(&mut self) {
        match self.selected_printer() {
            Some(p) => {
                self.printer_rename = Some((p.name.clone(), p.name.clone()));
            }
            None => {
                self.status = "No printer selected".into();
            }
        }
    }

    /// Enter while typing the new name: validate, then ask to confirm.
    pub fn submit_printer_rename(&mut self) {
        let Some((old, typed)) = self.printer_rename.take() else {
            return;
        };
        match crate::printers::valid_new_name(&typed) {
            Err(e) => {
                self.status = e;
                self.printer_rename = Some((old, typed));
            }
            Ok(new) if new == old => {
                self.status = "Name unchanged".into();
            }
            Ok(new)
                if self
                    .printers
                    .as_ref()
                    .is_some_and(|ps| ps.iter().any(|p| p.name.eq_ignore_ascii_case(&new))) =>
            {
                self.status = format!("A printer named {new} already exists");
                self.printer_rename = Some((old, typed));
            }
            Ok(new) => {
                self.confirm_rename = Some((old, new));
            }
        }
    }

    /// Confirmed rename. Demo renames in memory; real machines go
    /// through the OS and the list is re-read either way.
    pub fn do_printer_rename(&mut self) {
        let Some((old, new)) = self.confirm_rename.take() else {
            return;
        };
        if self.demo {
            if let Some(ps) = &mut self.printers {
                for p in ps.iter_mut().filter(|p| p.name == old) {
                    p.name = new.clone();
                }
            }
            self.status = format!("Renamed {old} to {new} (demo)");
            return;
        }
        match crate::printers::rename(&old, &new) {
            Ok(()) => {
                self.status = format!("Renamed {old} to {new}");
                self.load_printers_sync();
                if let Some(i) = self.filtered_printers().iter().position(|p| p.name == new) {
                    self.selected = i;
                }
            }
            Err(e) => {
                self.status = e;
            }
        }
    }

    /// Read leftovers now (plain commands and frame dumps; the TUI loads
    /// them on a background thread instead).
    pub fn load_leftovers_sync(&mut self) {
        self.leftovers = Some(if self.demo {
            crate::demo::leftovers()
        } else {
            plugged_probe::leftovers()
        });
        self.leftovers_loading = false;
        self.leftovers_reload = false;
        self.clamp_selection();
    }

    pub fn leftovers_total(&self) -> usize {
        self.leftovers
            .as_ref()
            .map_or(0, |l| l.ghosts.len() + l.paired.len() + l.packages.len())
    }

    /// Leftovers the find box keeps, grouped ghost / paired / package,
    /// safest to remove first inside each group.
    pub fn filtered_leftovers(&self) -> Vec<LeftoverRow> {
        let Some(l) = &self.leftovers else {
            return Vec::new();
        };
        let q = self.query.to_lowercase();
        let hit = |text: String| q.is_empty() || text.to_lowercase().contains(&q);
        let mut ghosts: Vec<usize> = l
            .ghosts
            .iter()
            .enumerate()
            .filter(|(_, g)| hit(format!("{} {} {:?}", g.name, g.class, g.care)))
            .map(|(i, _)| i)
            .collect();
        ghosts.sort_by(|a, b| {
            l.ghosts[*a]
                .care
                .cmp(&l.ghosts[*b].care)
                .then_with(|| l.ghosts[*a].name.cmp(&l.ghosts[*b].name))
        });
        let mut paired: Vec<usize> = l
            .paired
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                hit(format!(
                    "{} {} {:?}",
                    p.name,
                    p.kind.as_deref().unwrap_or("Bluetooth"),
                    p.care
                ))
            })
            .map(|(i, _)| i)
            .collect();
        paired.sort_by(|a, b| {
            l.paired[*a]
                .care
                .cmp(&l.paired[*b].care)
                .then_with(|| l.paired[*a].name.cmp(&l.paired[*b].name))
        });
        let mut packages: Vec<usize> = l
            .packages
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                hit(format!(
                    "{} {} {} {:?}",
                    p.inf,
                    p.provider.as_deref().unwrap_or(""),
                    p.class.as_deref().unwrap_or(""),
                    p.care()
                ))
            })
            .map(|(i, _)| i)
            .collect();
        packages.sort_by(|a, b| {
            l.packages[*a]
                .care()
                .cmp(&l.packages[*b].care())
                .then_with(|| l.packages[*a].inf.cmp(&l.packages[*b].inf))
        });
        let sub = self.sub_of(View::Leftovers);
        let mut out = Vec::new();
        if sub == 0 || sub == 1 {
            out.extend(ghosts.into_iter().map(LeftoverRow::Ghost));
        }
        if sub == 0 || sub == 2 {
            out.extend(paired.into_iter().map(LeftoverRow::Paired));
        }
        if sub == 0 || sub == 3 {
            out.extend(packages.into_iter().map(LeftoverRow::Package));
        }
        out
    }

    pub fn selected_leftover(&self) -> Option<LeftoverRow> {
        self.filtered_leftovers().get(self.selected).copied()
    }

    /// The pnputil command that removes the selected leftover, if there
    /// is one. Plugged never runs it — the user copies and runs it.
    pub fn selected_leftover_command(&self) -> Option<String> {
        let l = self.leftovers.as_ref()?;
        match self.selected_leftover()? {
            LeftoverRow::Ghost(i) => Some(remove_command(&l.ghosts[i].instance_id)),
            LeftoverRow::Package(i) => Some(delete_command(&l.packages[i].inf)),
            LeftoverRow::Paired(_) => None,
        }
    }

    /// Care level of a leftover row, for the badge.
    pub fn leftover_care(&self, row: LeftoverRow) -> Care {
        let Some(l) = &self.leftovers else {
            return Care::Leave;
        };
        match row {
            LeftoverRow::Ghost(i) => l.ghosts[i].care,
            LeftoverRow::Paired(i) => l.paired[i].care,
            LeftoverRow::Package(i) => l.packages[i].care(),
        }
    }

    /// Read every host report in the Fleet folder now (plain commands
    /// and frame dumps; the TUI reads it on a background thread).
    pub fn load_fleet_sync(&mut self) {
        self.fleet = Some(if self.demo {
            crate::demo::fleet()
        } else {
            self.fleet_dir
                .as_deref()
                .map(read_fleet_dir)
                .unwrap_or_default()
        });
        self.fleet_loading = false;
        self.fleet_reload = false;
        self.clamp_selection();
    }

    pub fn filtered_fleet(&self) -> Vec<&Host> {
        let q = self.query.to_lowercase();
        let sub = self.sub_of(View::Fleet);
        let now = now_unix();
        let mut out: Vec<&Host> = self
            .fleet
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .filter(|h| {
                q.is_empty()
                    || h.host.to_lowercase().contains(&q)
                    || h.issues.iter().any(|i| i.title.to_lowercase().contains(&q))
            })
            .filter(|h| sub != 2 || now.saturating_sub(h.generated_at) <= 2 * 86_400)
            .collect();
        if sub == 1 {
            out.sort_by(|a, b| {
                let score = |h: &Host| h.count(Severity::Bad) * 10 + h.count(Severity::Warn);
                score(b).cmp(&score(a)).then_with(|| a.host.cmp(&b.host))
            });
        }
        out
    }

    pub fn selected_host(&self) -> Option<&Host> {
        self.filtered_fleet().get(self.selected).copied()
    }

    /// Put this computer's report in the Fleet folder (atomic rename,
    /// on a thread: the folder may be a slow network share).
    pub fn share_fleet_report(&self) {
        let Some(dir) = self.fleet_dir.clone() else {
            return;
        };
        let host = {
            let h = plugged_probe::host_name();
            if h.is_empty() {
                self.host.clone()
            } else {
                h
            }
        };
        let meta = fleet::Meta {
            host: host.clone(),
            generated_at: now_unix(),
            plugged: env!("CARGO_PKG_VERSION").to_string(),
        };
        let json = fleet::report_json(&self.snap, &self.issues, &meta);
        std::thread::spawn(move || {
            let path = std::path::Path::new(&dir).join(fleet::file_name(&host));
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        });
    }

    pub fn set_fleet_dir(&mut self, dir: String) {
        self.fleet_dir = Some(dir);
        self.fleet = None;
        self.fleet_reload = true;
        self.selected = 0;
        self.save_fleet_settings();
        if self.fleet_share && !self.demo {
            self.share_fleet_report();
        }
        self.status = "Fleet folder saved".into();
    }

    pub fn toggle_fleet_share(&mut self) {
        self.fleet_share = !self.fleet_share;
        self.save_fleet_settings();
        if self.fleet_share {
            if !self.demo {
                self.share_fleet_report();
            }
            self.fleet_reload = true;
            self.status = "Sharing this computer's report in the Fleet folder".into();
        } else {
            self.status = "Not sharing this computer's report".into();
        }
    }

    /// Read running processes now. First read takes two samples so CPU
    /// percentages are real; later reads reuse the previous sample.
    pub fn refresh_apps(&mut self) {
        let keep = self.selected_app().map(|r| (r.name, r.pids));
        self.procs = if self.demo {
            crate::demo::processes()
        } else if self.procs_at.is_none() {
            crate::apps::refresh_with_cpu(&mut self.sys)
        } else {
            crate::apps::refresh(&mut self.sys)
        };
        self.procs_at = Some(std::time::Instant::now());
        // Keep the selection on the same app across refreshes.
        if let Some((name, pids)) = keep {
            if let Some(i) = self
                .app_rows()
                .iter()
                .position(|r| r.name == name && r.pids.iter().any(|p| pids.contains(p)))
            {
                self.selected = i;
            }
        }
        self.clamp_selection();
    }

    pub fn app_rows(&self) -> Vec<crate::apps::AppRow> {
        let class = match self.sub_of(View::Apps) {
            1 => Some(crate::apps::AppClass::User),
            2 => Some(crate::apps::AppClass::System),
            3 => Some(crate::apps::AppClass::Background),
            _ => None,
        };
        crate::apps::rows(
            &self.procs,
            self.procs_grouped,
            self.procs_sort,
            &self.query,
            class,
        )
    }

    /// Log lines kept by the Log sub-item (ALL / EVENTS / ERRORS).
    pub fn filtered_log(&self) -> Vec<&String> {
        let sub = self.sub_of(View::Log);
        self.log_lines
            .iter()
            .filter(|line| {
                let upper = line.to_uppercase();
                let error = upper.contains("FAIL")
                    || upper.contains("ERROR")
                    || upper.contains("REFUSED")
                    || upper.contains("DROPOUT");
                match sub {
                    1 => !error,
                    2 => error,
                    _ => true,
                }
            })
            .collect()
    }

    pub fn selected_app(&self) -> Option<crate::apps::AppRow> {
        self.app_rows().into_iter().nth(self.selected)
    }

    /// Ask before ending the selected app; protected rows refuse here.
    pub fn request_end_task(&mut self) {
        let Some(row) = self.selected_app() else {
            return;
        };
        if let Some(why) = row.protected {
            self.status = format!("{} is protected ({why}) — not ending it", row.name);
            return;
        }
        let targets: Vec<(u32, u64)> = self
            .procs
            .iter()
            .filter(|p| row.pids.contains(&p.pid))
            .map(|p| (p.pid, p.start_time))
            .collect();
        self.confirm_kill = Some((row.name, targets));
    }

    pub fn do_end_task(&mut self) {
        let Some((name, targets)) = self.confirm_kill.take() else {
            return;
        };
        if self.demo {
            self.status = format!("Demo: would end {name} ({} processes)", targets.len());
            return;
        }
        let (ended, failed) = crate::apps::end_tasks(&mut self.sys, &targets);
        self.status = if failed == 0 {
            format!("Ended {name} ({ended} processes)")
        } else {
            format!(
                "Ended {ended} of {} {name} processes ({failed} refused/gone)",
                targets.len()
            )
        };
        self.log_lines.push(format!(
            "{}  END TASK  {name} · {ended} ended, {failed} refused",
            clock()
        ));
        self.refresh_apps();
    }

    pub fn refresh_net(&mut self) {
        self.net_round += 1;
        let (conns, names) = if self.demo {
            (
                crate::demo::connections(self.net_round),
                crate::demo::process_names(),
            )
        } else {
            let conns = match crate::net::read() {
                Ok(c) => c,
                Err(e) => {
                    self.status = format!("Socket read failed: {e}");
                    Vec::new()
                }
            };
            let names = crate::apps::process_names(&mut self.sys);
            (conns, names)
        };
        let keep = self.selected_net().map(|e| (e.app, e.endpoint));
        self.net_log.observe(&conns, &names, &clock());
        self.net_at = Some(std::time::Instant::now());
        if let Some((app, endpoint)) = keep {
            if let Some(i) = self
                .net_rows()
                .iter()
                .position(|e| e.app == app && e.endpoint == endpoint)
            {
                self.selected = i;
            }
        }
        self.clamp_selection();
    }

    pub fn net_rows(&self) -> Vec<crate::net::NetEntry> {
        crate::net::rows(&self.net_log, self.net_filter, self.net_sort, &self.query)
    }

    pub fn selected_net(&self) -> Option<crate::net::NetEntry> {
        self.net_rows().into_iter().nth(self.selected)
    }

    /// (devices, full speed, slow, problems, free ports)
    pub fn kpis(&self) -> (usize, usize, usize, usize, usize) {
        let devices = self.snap.connected().count();
        let mut full = 0;
        let mut slow = 0;
        for d in self.snap.connected() {
            if d.is_slow() {
                slow += 1;
            } else if d.running.is_some() && d.capable.is_some() {
                full += 1;
            }
        }
        let problems = self
            .issues
            .iter()
            .filter(|i| i.severity != Severity::Info)
            .count();
        let free = self.snap.ports.iter().filter(|p| self.port_free(p)).count();
        (devices, full, slow, problems, free)
    }

    pub fn eject_selected(&mut self) {
        let Some(d) = self.selected_device() else {
            return;
        };
        let (name, target, id) = (d.name.clone(), d.eject.clone(), d.id.clone());
        let Some(target) = target else {
            self.status = format!("{name} cannot be ejected");
            return;
        };
        if self.demo {
            self.status = format!("DEMO · would eject {name}");
            return;
        }
        self.tracker.ejected(&id);
        match plugged_probe::eject(&target) {
            Ok(()) => self.status = format!("Ejected {name}"),
            Err(e) => self.status = format!("Eject failed: {e}"),
        }
    }

    pub fn export_report(&mut self) {
        let text = plugged_core::report::markdown(&self.snap, &self.issues);
        match std::fs::write("plugged-report.md", text) {
            Ok(()) => self.status = "Report written: plugged-report.md".into(),
            Err(e) => self.status = format!("Report failed: {e}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use plugged_core::DropoutLog;

    fn demo_app() -> App {
        let mut app = App::new(true);
        app.rescan("DEMO");
        app
    }

    #[test]
    fn demo_has_slow_and_problem_devices() {
        let app = demo_app();
        let (devices, _full, slow, problems, free) = app.kpis();
        assert!(devices >= 10, "devices={devices}");
        assert!(slow >= 2, "slow={slow}");
        assert!(problems >= 2, "problems={problems}");
        assert_eq!(free, 2);
        assert!(!app.issues.is_empty());
    }

    #[test]
    fn query_syntax_filters() {
        let mut app = demo_app();
        app.query = "bus:usb is:slow".into();
        let names: Vec<&str> = app
            .filtered_devices()
            .iter()
            .map(|d| d.name.as_str())
            .collect();
        assert_eq!(names, ["SanDisk Extreme Portable SSD"]);
        app.query = "samsung".into();
        assert_eq!(app.filtered_devices().len(), 1);
    }

    #[test]
    fn leftovers_demo_rows_and_command() {
        let mut app = demo_app();
        app.load_leftovers_sync();
        assert_eq!(app.leftovers_total(), 9);
        let rows = app.filtered_leftovers();
        assert_eq!(rows.len(), 9);
        // Safest first inside the ghost group.
        assert_eq!(app.leftover_care(rows[0]), Care::Safe);
        app.view = View::Leftovers;
        app.selected = 0;
        let cmd = app.selected_leftover_command().unwrap();
        assert!(cmd.starts_with("pnputil /remove-device"), "{cmd}");
        app.query = "oem".into();
        assert_eq!(app.filtered_leftovers().len(), 3);
    }

    #[test]
    fn fleet_demo_worst_first() {
        let mut app = demo_app();
        app.load_fleet_sync();
        let hosts = app.filtered_fleet();
        assert_eq!(hosts.len(), 4);
        assert_eq!(hosts[0].host, "DESKTOP-DEMO");
        assert!(hosts[0].count(Severity::Bad) > 0);
        assert_eq!(app.selected_host().unwrap().host, "DESKTOP-DEMO");
    }

    #[test]
    fn fleet_folder_round_trip() {
        let dir = std::env::temp_dir().join(format!("plugged-tui-fleet-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let snap = crate::demo::snapshot();
        let issues = compute_issues(&snap, &DropoutLog::default(), 0);
        for host in ["alpha-box", "beta-box"] {
            let meta = fleet::Meta {
                host: host.into(),
                generated_at: now_unix(),
                plugged: "0.1.0".into(),
            };
            std::fs::write(
                dir.join(fleet::file_name(host)),
                fleet::report_json(&snap, &issues, &meta),
            )
            .unwrap();
        }
        std::fs::write(dir.join("notes.json"), "not a report").unwrap();
        std::fs::write(dir.join("readme.txt"), "ignored").unwrap();
        let hosts = read_fleet_dir(dir.to_str().unwrap());
        assert_eq!(hosts.len(), 2);
        assert!(hosts.iter().all(|h| h.devices > 0));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn apps_demo_rows() {
        let mut app = demo_app();
        app.refresh_apps();
        app.view = View::Apps;
        let rows = app.app_rows();
        assert_eq!(rows[0].name, "chrome.exe");
        assert_eq!(rows[0].pids.len(), 4);
        app.procs_grouped = false;
        assert_eq!(app.app_rows().len(), app.procs.len());
        // Protected rows refuse end task.
        app.query = "svchost".into();
        app.selected = 0;
        app.request_end_task();
        assert!(app.confirm_kill.is_none());
        app.query = "notepad".into();
        app.selected = 0;
        app.request_end_task();
        assert!(app.confirm_kill.is_some());
    }

    #[test]
    fn net_demo_counts() {
        let mut app = demo_app();
        for _ in 0..3 {
            app.refresh_net();
        }
        app.view = View::Net;
        let rows = app.net_rows();
        let chrome = rows
            .iter()
            .find(|e| e.app == "chrome.exe" && e.endpoint.contains("142.250"))
            .unwrap();
        assert!(chrome.count >= 3, "count {}", chrome.count);
        assert!(rows
            .iter()
            .any(|e| e.listening && e.endpoint == "LISTEN :8080"));
    }

    #[test]
    fn sub_items_filter_and_remember() {
        let mut app = demo_app();
        // Devices: 2 = USB only, remembered across views.
        app.select_sub(1);
        assert!(app.filtered_devices().iter().all(|d| d.bus == Bus::Usb));
        app.view = View::Issues;
        app.select_sub(1); // SLOW LINKS
        assert!(app
            .filtered_issues()
            .iter()
            .all(|i| format!("{:?}", i.kind) == "Speed"));
        assert!(!app.filtered_issues().is_empty());
        app.select_sub(2); // PROBLEMS
        assert!(app
            .filtered_issues()
            .iter()
            .all(|i| i.severity == Severity::Bad));
        app.view = View::Devices;
        assert_eq!(app.sub_of(View::Devices), 1, "Devices sub remembered");
        assert_eq!(app.sub_of(View::Issues), 2, "Issues sub remembered");
        // Ports: FREE / USB-C
        app.view = View::Ports;
        app.select_sub(1);
        assert!(app.filtered_ports().iter().all(|p| app.port_free(p)));
        app.select_sub(3);
        assert!(app
            .filtered_ports()
            .iter()
            .all(|p| format!("{:?}", p.kind) == "UsbC"));
        assert_eq!(app.filtered_ports().len(), 2);
        // Leftovers groups
        app.load_leftovers_sync();
        app.view = View::Leftovers;
        app.select_sub(3);
        assert!(app
            .filtered_leftovers()
            .iter()
            .all(|r| matches!(r, LeftoverRow::Package(_))));
        // Fleet online drops the 3-day-old NAS
        app.load_fleet_sync();
        app.view = View::Fleet;
        app.select_sub(2);
        assert!(app.filtered_fleet().iter().all(|h| h.host != "NAS-DEMO"));
        app.select_sub(1);
        assert_eq!(app.filtered_fleet()[0].host, "DESKTOP-DEMO");
        // Apps classes
        app.refresh_apps();
        app.view = View::Apps;
        app.select_sub(2);
        assert!(app.app_rows().iter().any(|r| r.name == "svchost.exe"));
        assert!(app.app_rows().iter().all(|r| r.name != "chrome.exe"));
        app.select_sub(1);
        assert!(app.app_rows().iter().any(|r| r.name == "chrome.exe"));
        // Net UDP
        for _ in 0..3 {
            app.refresh_net();
        }
        app.view = View::Net;
        app.select_sub(3);
        assert!(!app.net_rows().is_empty());
        assert!(app.net_rows().iter().all(|e| e.proto == "UDP"));
        // Log errors
        app.log_lines = vec![
            "10:00:00 CONNECTED  Mouse".into(),
            "10:01:00 END TASK  x - 0 ended, 1 refused".into(),
        ];
        app.view = View::Log;
        app.select_sub(2);
        assert_eq!(app.filtered_log().len(), 1);
        app.select_sub(1);
        assert_eq!(app.filtered_log().len(), 1);
        // Out-of-range sub is ignored
        app.select_sub(8);
        assert_eq!(app.sub_of(View::Log), 1);
    }

    #[test]
    fn bus_cycle_and_jump() {
        let mut app = demo_app();
        app.cycle_bus(true);
        assert_eq!(app.bus, Some(Bus::Usb));
        assert_eq!(app.sub_of(View::Devices), 1);
        app.view = View::Issues;
        app.selected = 0;
        app.jump_to_selected_issue_device();
        assert_eq!(app.view, View::Devices);
        assert!(app.selected_device().is_some());
    }
    #[test]
    fn printers_filter_and_rename_flow() {
        let mut app = demo_app();
        app.load_printers_sync();
        app.view = View::Printers;
        assert_eq!(app.filtered_printers().len(), 3);
        app.select_sub(2); // OFFLINE
        assert_eq!(app.filtered_printers().len(), 1);
        assert_eq!(app.filtered_printers()[0].name, "HP DesignJet HPGL2");
        app.select_sub(3); // DEFAULT
        assert_eq!(app.filtered_printers().len(), 1);
        assert!(app.filtered_printers()[0].is_default);
        app.select_sub(4); // SHARED
        assert_eq!(app.filtered_printers().len(), 1);
        app.select_sub(0);
        // Rename: begin -> type -> confirm -> done (demo, in memory)
        app.selected = 1;
        app.begin_printer_rename();
        let (old, _) = app.printer_rename.clone().unwrap();
        assert_eq!(old, "Microsoft Print to PDF");
        app.printer_rename = Some((old.clone(), "PDF Printer".into()));
        app.submit_printer_rename();
        assert_eq!(app.confirm_rename, Some((old, "PDF Printer".to_string())));
        app.do_printer_rename();
        assert!(app
            .filtered_printers()
            .iter()
            .any(|p| p.name == "PDF Printer"));
        // Duplicate and invalid names stay in the input
        app.selected = 0;
        app.begin_printer_rename();
        let (old, _) = app.printer_rename.clone().unwrap();
        app.printer_rename = Some((old.clone(), "HP DesignJet HPGL2".into()));
        app.submit_printer_rename();
        assert!(app.confirm_rename.is_none());
        assert!(app.printer_rename.is_some());
        app.printer_rename = Some((old, "bad\\name".into()));
        app.submit_printer_rename();
        assert!(app.confirm_rename.is_none());
        assert!(app.printer_rename.is_some());
    }
}
