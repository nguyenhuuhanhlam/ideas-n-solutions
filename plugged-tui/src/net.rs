//! Open ports and the apps talking through them. Interactions are
//! logged once per (app, protocol, endpoint): when the same app talks
//! to the same endpoint again, the entry's count goes up instead of a
//! new line appearing — "chrome.exe → 142.250.0.0:443 (37×)".

use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Conn {
    pub proto: &'static str, // TCP / UDP
    pub local: String,
    pub local_port: u16,
    pub remote: String,
    pub remote_port: u16,
    pub state: String, // LISTEN, ESTABLISHED, …; UDP sockets: OPEN
    pub pids: Vec<u32>,
}

impl Conn {
    pub fn listening(&self) -> bool {
        self.state == "LISTEN" || self.proto == "UDP"
    }
    /// The endpoint an interaction is logged against: the local port
    /// for a listening socket, the remote address for a connection.
    pub fn endpoint(&self) -> String {
        if self.listening() {
            format!("LISTEN :{}", self.local_port)
        } else {
            format!("→ {}:{}", self.remote, self.remote_port)
        }
    }
    fn identity(&self, pid: u32) -> (u32, &'static str, String, u16, String, u16) {
        (
            pid,
            self.proto,
            self.local.clone(),
            self.local_port,
            self.remote.clone(),
            self.remote_port,
        )
    }
}

/// Every socket the OS reports, with owning PIDs where available.
/// macOS restricts libproc socket inspection to the caller's own
/// processes for a bare executable, so there we read lsof's field
/// output instead (same data the user sees in Terminal).
#[cfg(target_os = "macos")]
pub fn read() -> Result<Vec<Conn>, String> {
    let out = std::process::Command::new("/usr/sbin/lsof")
        .args(["-nP", "-iTCP", "-iUDP", "-FpcPnT"])
        .output()
        .map_err(|e| e.to_string())?;
    Ok(parse_lsof(&String::from_utf8_lossy(&out.stdout)))
}

#[cfg(not(target_os = "macos"))]
pub fn read() -> Result<Vec<Conn>, String> {
    use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo};
    let af = AddressFamilyFlags::IPV4 | AddressFamilyFlags::IPV6;
    let proto = ProtocolFlags::TCP | ProtocolFlags::UDP;
    let sockets = get_sockets_info(af, proto).map_err(|e| format!("{e:?}"))?;
    Ok(sockets
        .into_iter()
        .map(|si| match si.protocol_socket_info {
            ProtocolSocketInfo::Tcp(t) => Conn {
                proto: "TCP",
                local: t.local_addr.to_string(),
                local_port: t.local_port,
                remote: t.remote_addr.to_string(),
                remote_port: t.remote_port,
                state: format!("{}", t.state).to_uppercase(),
                pids: si.associated_pids,
            },
            ProtocolSocketInfo::Udp(u) => Conn {
                proto: "UDP",
                local: u.local_addr.to_string(),
                local_port: u.local_port,
                remote: String::new(),
                remote_port: 0,
                state: "OPEN".into(),
                pids: si.associated_pids,
            },
        })
        .collect())
}

#[derive(Clone, Debug)]
pub struct NetEntry {
    pub app: String,
    pub proto: &'static str,
    pub endpoint: String,
    pub listening: bool,
    /// Interactions seen since the app started (logged once, counted).
    pub count: u64,
    /// Sockets of this entry open right now.
    pub now: usize,
    pub pids: Vec<u32>,
    pub first: String,
    pub last: String,
}

#[derive(Default)]
pub struct InteractionLog {
    entries: BTreeMap<(String, &'static str, String), NetEntry>,
    prev: HashSet<(u32, &'static str, String, u16, String, u16)>,
}

impl InteractionLog {
    /// Fold one socket snapshot into the log. A connection identity
    /// that was not in the previous snapshot is one new interaction
    /// for its (app, protocol, endpoint) entry.
    pub fn observe(&mut self, conns: &[Conn], names: &HashMap<u32, String>, now: &str) {
        let mut current = HashSet::new();
        for entry in self.entries.values_mut() {
            entry.now = 0;
            entry.pids.clear();
        }
        for conn in conns {
            let pids: &[u32] = if conn.pids.is_empty() {
                &[0]
            } else {
                &conn.pids
            };
            for &pid in pids {
                let app = names.get(&pid).cloned().unwrap_or_else(|| {
                    if pid == 0 {
                        "(unknown)".into()
                    } else {
                        format!("pid {pid}")
                    }
                });
                let key = (app.clone(), conn.proto, conn.endpoint());
                let identity = conn.identity(pid);
                let is_new = !self.prev.contains(&identity);
                current.insert(identity);
                let entry = self.entries.entry(key).or_insert_with(|| NetEntry {
                    app,
                    proto: conn.proto,
                    endpoint: conn.endpoint(),
                    listening: conn.listening(),
                    count: 0,
                    now: 0,
                    pids: Vec::new(),
                    first: now.to_string(),
                    last: now.to_string(),
                });
                if is_new {
                    entry.count += 1;
                    entry.last = now.to_string();
                }
                entry.now += 1;
                if pid != 0 && !entry.pids.contains(&pid) {
                    entry.pids.push(pid);
                }
            }
        }
        self.prev = current;
    }

    pub fn entries(&self) -> Vec<NetEntry> {
        self.entries.values().cloned().collect()
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum NetSort {
    Count,
    Recent,
    App,
}

impl NetSort {
    pub fn next(self) -> NetSort {
        match self {
            NetSort::Count => NetSort::Recent,
            NetSort::Recent => NetSort::App,
            NetSort::App => NetSort::Count,
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            NetSort::Count => "INTERACTIONS",
            NetSort::Recent => "RECENT",
            NetSort::App => "APP",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum NetFilter {
    All,
    ListenOnly,
    OutgoingOnly,
    UdpOnly,
}

impl NetFilter {
    pub fn next(self) -> NetFilter {
        match self {
            NetFilter::All => NetFilter::ListenOnly,
            NetFilter::ListenOnly => NetFilter::OutgoingOnly,
            NetFilter::OutgoingOnly => NetFilter::UdpOnly,
            NetFilter::UdpOnly => NetFilter::All,
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            NetFilter::All => "ALL",
            NetFilter::ListenOnly => "LISTEN ONLY",
            NetFilter::OutgoingOnly => "OUTGOING ONLY",
            NetFilter::UdpOnly => "UDP ONLY",
        }
    }
}

pub fn rows(log: &InteractionLog, filter: NetFilter, sort: NetSort, query: &str) -> Vec<NetEntry> {
    let q = query.to_lowercase();
    let mut out: Vec<NetEntry> = log
        .entries()
        .into_iter()
        .filter(|e| match filter {
            NetFilter::All => true,
            NetFilter::ListenOnly => e.listening,
            NetFilter::OutgoingOnly => !e.listening,
            NetFilter::UdpOnly => e.proto == "UDP",
        })
        .filter(|e| {
            q.is_empty()
                || e.app.to_lowercase().contains(&q)
                || e.endpoint.to_lowercase().contains(&q)
                || e.proto.to_lowercase().contains(&q)
        })
        .collect();
    match sort {
        NetSort::Count => out.sort_by(|a, b| {
            b.count
                .cmp(&a.count)
                .then(b.now.cmp(&a.now))
                .then(a.app.cmp(&b.app))
        }),
        NetSort::Recent => out.sort_by(|a, b| b.last.cmp(&a.last).then(b.count.cmp(&a.count))),
        NetSort::App => out.sort_by(|a, b| {
            a.app
                .to_lowercase()
                .cmp(&b.app.to_lowercase())
                .then(b.count.cmp(&a.count))
        }),
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn(local_port: u16, remote: &str, remote_port: u16, state: &str, pid: u32) -> Conn {
        Conn {
            proto: "TCP",
            local: "192.168.1.5".into(),
            local_port,
            remote: remote.into(),
            remote_port,
            state: state.into(),
            pids: vec![pid],
        }
    }

    #[test]
    fn interactions_logged_once_and_counted() {
        let names: HashMap<u32, String> = [(10, "chrome.exe".into()), (20, "node.exe".into())]
            .into_iter()
            .collect();
        let mut log = InteractionLog::default();
        let snap1 = vec![
            conn(51001, "142.250.0.1", 443, "ESTABLISHED", 10),
            conn(8080, "0.0.0.0", 0, "LISTEN", 20),
        ];
        log.observe(&snap1, &names, "10:00:00");
        // Same snapshot again: no new interactions.
        log.observe(&snap1, &names, "10:00:02");
        // Chrome opens a second connection to the same endpoint, the
        // first closes; node keeps listening.
        let snap2 = vec![
            conn(51002, "142.250.0.1", 443, "ESTABLISHED", 10),
            conn(8080, "0.0.0.0", 0, "LISTEN", 20),
        ];
        log.observe(&snap2, &names, "10:00:04");
        let rows = rows(&log, NetFilter::All, NetSort::Count, "");
        assert_eq!(rows.len(), 2, "one line per app+endpoint");
        assert_eq!(rows[0].app, "chrome.exe");
        assert_eq!(rows[0].count, 2, "two interactions, one log line");
        assert_eq!(rows[0].now, 1);
        assert_eq!(rows[0].first, "10:00:00");
        assert_eq!(rows[0].last, "10:00:04");
        assert_eq!(rows[1].count, 1);
        assert!(rows[1].listening);
        // Connection closes: entry stays as the log, now = 0.
        log.observe(&snap2[1..], &names, "10:00:06");
        let rows = super::rows(&log, NetFilter::All, NetSort::Count, "");
        assert_eq!(rows[0].count, 2);
        assert_eq!(rows[0].now, 0);
        assert_eq!(
            super::rows(&log, NetFilter::ListenOnly, NetSort::Count, "").len(),
            1
        );
        let out = super::rows(&log, NetFilter::OutgoingOnly, NetSort::Count, "");
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].app, "chrome.exe");
    }

    #[test]
    fn lsof_field_output_parses() {
        let text = "p635\ncrapportd\nf6\nPTCP\nn*:59217\nTST=LISTEN\nTQR=0\n\
                    p5012\ncGoogle Chrome\nf30\nPTCP\nn192.168.1.5:51001->142.250.66.14:443\nTST=ESTABLISHED\n\
                    f31\nPUDP\nn*:5353\nf32\nPUDP\nn*:*\n";
        let conns = parse_lsof(text);
        assert_eq!(conns.len(), 3);
        assert_eq!(conns[0].endpoint(), "LISTEN :59217");
        assert_eq!(conns[0].pids, vec![635]);
        assert_eq!(conns[1].endpoint(), "→ 142.250.66.14:443");
        assert_eq!(conns[2].proto, "UDP");
    }
}

/// Parse `lsof -nP -iTCP -iUDP -FpcPnT` field output.
pub fn parse_lsof(text: &str) -> Vec<Conn> {
    fn split_addr(s: &str) -> (String, u16) {
        if let Some(rest) = s.strip_prefix('[') {
            if let Some((addr, port)) = rest.split_once("]:") {
                return (addr.to_string(), port.parse().unwrap_or(0));
            }
        }
        match s.rsplit_once(':') {
            Some((addr, port)) => (addr.to_string(), port.parse().unwrap_or(0)),
            None => (s.to_string(), 0),
        }
    }
    let mut out = Vec::new();
    let (mut pid, mut proto, mut name) = (0u32, "TCP", String::new());
    let mut pending: Option<Conn> = None;
    let flush = |pending: &mut Option<Conn>, out: &mut Vec<Conn>| {
        if let Some(c) = pending.take() {
            if c.local_port != 0 {
                out.push(c);
            }
        }
    };
    for line in text.lines() {
        let Some((tag, value)) = line.split_at_checked(1) else {
            continue;
        };
        match tag {
            "p" => {
                flush(&mut pending, &mut out);
                pid = value.parse().unwrap_or(0);
            }
            "c" => name = value.to_string(),
            "P" => proto = if value == "UDP" { "UDP" } else { "TCP" },
            "n" => {
                flush(&mut pending, &mut out);
                let (local_part, remote_part) = match value.split_once("->") {
                    Some((l, r)) => (l, Some(r)),
                    None => (value, None),
                };
                let (local, local_port) = split_addr(local_part);
                let (remote, remote_port) = remote_part.map(split_addr).unwrap_or_default();
                pending = Some(Conn {
                    proto,
                    local,
                    local_port,
                    remote,
                    remote_port,
                    state: if proto == "UDP" {
                        "OPEN".into()
                    } else if remote_port == 0 {
                        "LISTEN".into()
                    } else {
                        "ESTABLISHED".into()
                    },
                    pids: vec![pid],
                });
                let _ = &name;
            }
            "T" => {
                if let Some(state) = value.strip_prefix("ST=") {
                    if let Some(c) = pending.as_mut() {
                        c.state = state.to_string();
                    }
                }
            }
            _ => {}
        }
    }
    flush(&mut pending, &mut out);
    out
}
