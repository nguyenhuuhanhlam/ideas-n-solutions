//! LAN scan: find the PCs and other devices on the local network.
//!
//! Discovery is deliberately plain and read-only: ping every address
//! in the local subnet(s), read the ARP table the OS filled in, and
//! probe a short list of well-known TCP ports (SMB, RDP, SSH, web,
//! printer). A host counts as found when it answers ping, sits in
//! the ARP table, or has one of those ports open — Windows PCs that
//! ignore ping still show up through SMB/RDP. Nothing is sent beyond
//! one ICMP echo and bare TCP connects that close immediately.

use std::collections::HashMap;
use std::io::Read;
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// TCP ports worth probing, with the service each one implies.
pub const PROBE_PORTS: &[(u16, &str)] = &[
    (445, "SMB"),
    (3389, "RDP"),
    (22, "SSH"),
    (80, "HTTP"),
    (443, "HTTPS"),
    (9100, "PRINT"),
    (631, "IPP"),
    (5900, "VNC"),
    (8080, "HTTP-ALT"),
    (139, "NETBIOS"),
];

#[derive(Clone, Debug)]
pub struct LanHost {
    pub ip: Ipv4Addr,
    pub hostname: String,
    pub mac: String,
    pub vendor: String,
    pub ping_ms: Option<f32>,
    pub ports: Vec<u16>,
    pub is_self: bool,
    pub is_gateway: bool,
}

impl Default for LanHost {
    fn default() -> Self {
        LanHost {
            ip: Ipv4Addr::UNSPECIFIED,
            hostname: String::new(),
            mac: String::new(),
            vendor: String::new(),
            ping_ms: None,
            ports: Vec::new(),
            is_self: false,
            is_gateway: false,
        }
    }
}

impl LanHost {
    pub fn has(&self, port: u16) -> bool {
        self.ports.contains(&port)
    }
    /// What this host most likely is, from its open ports.
    pub fn kind(&self) -> &'static str {
        if self.is_self {
            "THIS PC"
        } else if self.is_gateway {
            "ROUTER"
        } else if self.has(9100) || self.has(631) {
            "PRINTER"
        } else if self.has(3389) {
            "WINDOWS PC"
        } else if self.has(445) && self.has(22) {
            "NAS / SERVER"
        } else if self.has(445) {
            "PC / NAS"
        } else if self.has(22) {
            "LINUX / SSH"
        } else if self.has(80) || self.has(443) || self.has(8080) {
            "WEB DEVICE"
        } else {
            "DEVICE"
        }
    }
    pub fn services(&self) -> String {
        self.ports
            .iter()
            .map(|p| {
                PROBE_PORTS
                    .iter()
                    .find(|(n, _)| n == p)
                    .map(|(_, name)| *name)
                    .unwrap_or("?")
            })
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// One local subnet to scan: network address + this PC's address.
#[derive(Clone, Debug)]
pub struct Subnet {
    pub network: Ipv4Addr,
    pub prefix: u8,
    pub me: Ipv4Addr,
    pub gateway: Option<Ipv4Addr>,
}

impl Subnet {
    pub fn label(&self) -> String {
        format!("{}/{}", self.network, self.prefix)
    }
    /// Host addresses to probe. Subnets wider than /24 are scanned
    /// as the /24 around this PC, so a scan stays bounded.
    pub fn hosts(&self) -> Vec<Ipv4Addr> {
        let base = if self.prefix >= 24 {
            u32::from(self.network)
        } else {
            u32::from(self.me) & 0xffff_ff00
        };
        let count = if self.prefix >= 24 {
            1u32 << (32 - self.prefix.min(30))
        } else {
            256
        };
        (1..count.saturating_sub(1))
            .map(|i| Ipv4Addr::from(base + i))
            .collect()
    }
}

fn run(cmd: &str, args: &[&str], timeout: Duration) -> String {
    let mut child = match Command::new(cmd)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .stdin(Stdio::null())
        .spawn()
    {
        Ok(c) => c,
        Err(_) => return String::new(),
    };
    // Read on a side thread: after a kill, the pipe can stay open
    // (conhost) and a direct read would block past the timeout.
    let (tx, rx) = mpsc::channel::<String>();
    if let Some(mut so) = child.stdout.take() {
        std::thread::spawn(move || {
            let mut out = String::new();
            let _ = so.read_to_string(&mut out);
            let _ = tx.send(out);
        });
    }
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if start.elapsed() > timeout {
                    let _ = child.kill();
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(_) => break,
        }
    }
    rx.recv_timeout(Duration::from_millis(300))
        .unwrap_or_default()
}

/// Local IPv4 subnets from the OS network listing. Private ranges
/// only; loopback and link-local are skipped, Tailscale's CGNAT
/// range is not a LAN so it is skipped too.
pub fn local_subnets() -> Vec<Subnet> {
    let text = if cfg!(windows) {
        run("ipconfig", &[], Duration::from_secs(5))
    } else if cfg!(target_os = "macos") {
        run("ifconfig", &[], Duration::from_secs(5))
    } else {
        run("ip", &["-o", "-4", "addr", "show"], Duration::from_secs(5))
    };
    let mut subnets = parse_subnets(&text);
    // Windows ipconfig may list only an IPv6 gateway; the IPv4
    // default route still names the router.
    if cfg!(windows) && subnets.iter().any(|s| s.gateway.is_none()) {
        let routes = run("route", &["print", "-4"], Duration::from_secs(5));
        for line in routes.lines() {
            let parts: Vec<&str> = line.split_whitespace().collect();
            // 0.0.0.0  0.0.0.0  192.168.1.1  192.168.1.22  25
            if parts.len() >= 4 && parts[0] == "0.0.0.0" && parts[1] == "0.0.0.0" {
                if let Ok(gw) = parts[2].parse::<Ipv4Addr>() {
                    for s in &mut subnets {
                        let mask = u32::MAX << (32 - s.prefix);
                        if u32::from(gw) & mask == u32::from(s.network) {
                            s.gateway = Some(gw);
                        }
                    }
                }
            }
        }
    }
    subnets
}

fn is_lan(ip: Ipv4Addr) -> bool {
    ip.is_private() && !ip.is_loopback() && !ip.is_link_local()
}

pub fn parse_subnets(text: &str) -> Vec<Subnet> {
    let mut out: Vec<Subnet> = Vec::new();
    let mut gateways: Vec<Ipv4Addr> = Vec::new();
    for line in text.lines() {
        let lower = line.to_lowercase();
        if lower.contains("default gateway") {
            if let Some(ip) = find_ipv4(line) {
                gateways.push(ip);
            }
            continue;
        }
        // Windows:  IPv4 Address. . . : 192.168.1.50
        //           Subnet Mask . . : 255.255.255.0   (next line)
        // macOS:    inet 192.168.1.50 netmask 0xffffff00
        // Linux:    inet 192.168.1.50/24 brd ...
        if lower.contains("ipv4") || lower.trim_start().starts_with("inet ") {
            if let Some(ip) = find_ipv4(line) {
                if is_lan(ip) {
                    let prefix = if let Some((_, p)) = line.rsplit_once('/') {
                        p.trim()
                            .split_whitespace()
                            .next()
                            .and_then(|p| p.parse().ok())
                            .unwrap_or(24)
                    } else if let Some(hex) = line.split("0x").nth(1) {
                        let mask = u32::from_str_radix(
                            hex.trim().split_whitespace().next().unwrap_or(""),
                            16,
                        )
                        .unwrap_or(0xffff_ff00);
                        mask.count_ones() as u8
                    } else {
                        24
                    };
                    let prefix = prefix.clamp(16, 30);
                    let mask = u32::MAX << (32 - prefix);
                    let network = Ipv4Addr::from(u32::from(ip) & mask);
                    if !out.iter().any(|s: &Subnet| s.network == network) {
                        out.push(Subnet {
                            network,
                            prefix,
                            me: ip,
                            gateway: None,
                        });
                    }
                }
            }
            continue;
        }
        if lower.contains("subnet mask") {
            if let (Some(mask_ip), Some(s)) = (find_ipv4(line), out.last_mut()) {
                let prefix = u32::from(mask_ip).count_ones() as u8;
                if (16..=30).contains(&prefix) {
                    s.prefix = prefix;
                    let mask = u32::MAX << (32 - prefix);
                    s.network = Ipv4Addr::from(u32::from(s.me) & mask);
                }
            }
        }
    }
    for s in &mut out {
        let mask = u32::MAX << (32 - s.prefix);
        s.gateway = gateways
            .iter()
            .copied()
            .find(|g| u32::from(*g) & mask == u32::from(s.network));
    }
    out
}

fn find_ipv4(line: &str) -> Option<Ipv4Addr> {
    for token in line.split(|c: char| !(c.is_ascii_digit() || c == '.')) {
        if token.matches('.').count() == 3 {
            if let Ok(ip) = token.parse::<Ipv4Addr>() {
                return Some(ip);
            }
        }
    }
    None
}

/// ARP table as ip -> MAC (aa:bb:cc:dd:ee:ff), from `arp -a`.
pub fn arp_table() -> HashMap<Ipv4Addr, String> {
    parse_arp(&run("arp", &["-a"], Duration::from_secs(5)))
}

pub fn parse_arp(text: &str) -> HashMap<Ipv4Addr, String> {
    let mut out = HashMap::new();
    for line in text.lines() {
        let Some(ip) = find_ipv4(line) else { continue };
        for token in line.split_whitespace() {
            let t = token.trim_matches(|c| c == '(' || c == ')' || c == ',');
            let norm = t.replace('-', ":").to_lowercase();
            let parts: Vec<&str> = norm.split(':').collect();
            if parts.len() == 6
                && parts.iter().all(|p| {
                    !p.is_empty() && p.len() <= 2 && p.chars().all(|c| c.is_ascii_hexdigit())
                })
            {
                let mac = parts
                    .iter()
                    .map(|p| format!("{:0>2}", p))
                    .collect::<Vec<_>>()
                    .join(":");
                if mac != "ff:ff:ff:ff:ff:ff" && !mac.starts_with("01:00:5e") {
                    out.insert(ip, mac);
                }
                break;
            }
        }
    }
    out
}

/// Maker from the MAC prefix — only prefixes that are certain.
pub fn vendor_of(mac: &str) -> &'static str {
    let oui = mac.get(..8).unwrap_or("");
    match oui {
        "00:0c:29" | "00:50:56" => "VMware",
        "08:00:27" => "VirtualBox",
        "b8:27:eb" | "dc:a6:32" | "e4:5f:01" => "Raspberry Pi",
        "00:11:32" => "Synology",
        "00:08:9b" => "QNAP",
        "00:1d:09" => "Dell",
        "00:0d:3a" => "Microsoft",
        "00:17:88" => "Philips Hue",
        "00:04:4b" => "NVIDIA",
        "00:1b:63" | "3c:22:fb" | "f0:18:98" => "Apple",
        "00:26:2d" => "Wistron",
        "00:0a:95" => "Apple",
        _ => {
            // Locally administered bit: randomized / virtual MAC.
            let first = u8::from_str_radix(mac.get(..2).unwrap_or("0"), 16).unwrap_or(0);
            if first & 0x02 != 0 {
                "randomized MAC"
            } else {
                ""
            }
        }
    }
}

fn ping(ip: Ipv4Addr) -> Option<f32> {
    let ip_s = ip.to_string();
    let (args, timeout): (Vec<&str>, Duration) = if cfg!(windows) {
        (
            vec!["-n", "1", "-w", "500", &ip_s],
            Duration::from_millis(900),
        )
    } else if cfg!(target_os = "macos") {
        (
            vec!["-c", "1", "-W", "500", &ip_s],
            Duration::from_millis(900),
        )
    } else {
        (
            vec!["-c", "1", "-W", "1", &ip_s],
            Duration::from_millis(1300),
        )
    };
    let out = run("ping", &args, timeout);
    parse_ping(&out)
}

pub fn parse_ping(out: &str) -> Option<f32> {
    // Windows: time=3ms / time<1ms · Unix: time=3.21 ms
    let lower = out.to_lowercase();
    if lower.contains("unreachable") || lower.contains("timed out") && !lower.contains("time=") {
        // fall through: a reply line decides below
    }
    for marker in ["time=", "time<"] {
        if let Some(pos) = lower.find(marker) {
            let rest = &lower[pos + marker.len()..];
            let num: String = rest
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if let Ok(v) = num.parse::<f32>() {
                return Some(if marker == "time<" { 0.5 } else { v });
            }
        }
    }
    None
}

fn open_ports(ip: Ipv4Addr) -> Vec<u16> {
    PROBE_PORTS
        .iter()
        .map(|(port, _)| *port)
        .filter(|port| {
            TcpStream::connect_timeout(&SocketAddr::from((ip, *port)), Duration::from_millis(300))
                .is_ok()
        })
        .collect()
}

/// NetBIOS name of a Windows host, asked directly over UDP 137
/// (NBSTAT) — nbtstat.exe takes ~4.5 s per host and buffers its
/// output when piped, this answers in milliseconds.
fn netbios_name(ip: Ipv4Addr) -> String {
    use std::net::UdpSocket;
    let Ok(sock) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)) else {
        return String::new();
    };
    let _ = sock.set_read_timeout(Some(Duration::from_millis(600)));
    // NBSTAT query for the wildcard name "*".
    let mut pkt: Vec<u8> = vec![
        0x4d, 0x54, // transaction id
        0x00, 0x00, // flags
        0x00, 0x01, // one question
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 32, // encoded name length
    ];
    let mut raw = [0u8; 16];
    raw[0] = b'*';
    for b in raw {
        pkt.push(b'A' + (b >> 4));
        pkt.push(b'A' + (b & 0x0f));
    }
    pkt.extend_from_slice(&[0, 0x00, 0x21, 0x00, 0x01]); // NBSTAT, IN
    if sock.send_to(&pkt, (ip, 137)).is_err() {
        return String::new();
    }
    let mut buf = [0u8; 1024];
    let Ok((n, _)) = sock.recv_from(&mut buf) else {
        return String::new();
    };
    parse_nbstat(&buf[..n])
}

/// First unique <00> name in an NBSTAT response.
pub fn parse_nbstat(buf: &[u8]) -> String {
    // Header 12, answer name (34: length + 32 encoded + terminator)
    // + type/class/ttl/rdlen (10), then the name count byte at 56.
    // The response carries no question section.
    let mut pos = 56;
    if buf.len() < pos + 1 {
        return String::new();
    }
    let count = buf[pos] as usize;
    pos += 1;
    for _ in 0..count {
        if buf.len() < pos + 18 {
            break;
        }
        let name = String::from_utf8_lossy(&buf[pos..pos + 15])
            .trim()
            .to_string();
        let suffix = buf[pos + 15];
        let flags = u16::from_be_bytes([buf[pos + 16], buf[pos + 17]]);
        if suffix == 0x00 && flags & 0x8000 == 0 && !name.is_empty() {
            return name;
        }
        pos += 18;
    }
    String::new()
}

/// Scan every local subnet. Runs on a worker thread; the whole
/// sweep is a few seconds on a /24.
pub fn scan() -> Vec<LanHost> {
    let subnets = local_subnets();
    scan_subnets(&subnets)
}

pub fn scan_subnets(subnets: &[Subnet]) -> Vec<LanHost> {
    let mut targets: Vec<(Ipv4Addr, bool, bool)> = Vec::new(); // ip, is_self, is_gateway
    for s in subnets {
        for ip in s.hosts() {
            if !targets.iter().any(|(t, _, _)| *t == ip) {
                targets.push((ip, ip == s.me, Some(ip) == s.gateway));
            }
        }
        if !targets.iter().any(|(t, _, _)| *t == s.me) {
            targets.push((s.me, true, false));
        }
    }
    // Phase 1: ping sweep in parallel.
    let (tx, rx) = mpsc::channel::<LanHost>();
    let chunks: Vec<Vec<(Ipv4Addr, bool, bool)>> = {
        let mut v: Vec<Vec<_>> = vec![Vec::new(); 64];
        for (i, t) in targets.iter().enumerate() {
            v[i % 64].push(*t);
        }
        v
    };
    let mut handles = Vec::new();
    for chunk in chunks {
        if chunk.is_empty() {
            continue;
        }
        let tx = tx.clone();
        handles.push(std::thread::spawn(move || {
            for (ip, is_self, is_gateway) in chunk {
                let ping_ms = if is_self { Some(0.0) } else { ping(ip) };
                let _ = tx.send(LanHost {
                    ip,
                    ping_ms,
                    is_self,
                    is_gateway,
                    ..Default::default()
                });
            }
        }));
    }
    drop(tx);
    let mut probed: Vec<LanHost> = rx.into_iter().collect();
    for h in handles {
        let _ = h.join();
    }
    // Phase 2: ports. Full list for hosts that answered ping or sit
    // in the ARP table; only SMB/RDP for the rest, so a Windows PC
    // that ignores ping still shows up without probing every port
    // of every empty address.
    let arp_early = arp_table();
    let (tx, rx) = mpsc::channel::<LanHost>();
    let mut handles = Vec::new();
    for mut host in probed.drain(..) {
        let candidate = host.ping_ms.is_some() || host.is_self || arp_early.contains_key(&host.ip);
        let tx = tx.clone();
        handles.push(std::thread::spawn(move || {
            host.ports = if candidate {
                open_ports(host.ip)
            } else {
                [445u16, 3389]
                    .into_iter()
                    .filter(|port| {
                        TcpStream::connect_timeout(
                            &SocketAddr::from((host.ip, *port)),
                            Duration::from_millis(300),
                        )
                        .is_ok()
                    })
                    .collect()
            };
            if host.ping_ms.is_some() || !host.ports.is_empty() || host.is_self {
                let _ = tx.send(host);
            }
        }));
    }
    drop(tx);
    let mut hosts: Vec<LanHost> = rx.into_iter().collect();
    for h in handles {
        let _ = h.join();
    }
    // ARP fills in MACs — and hosts that answered ARP but neither
    // ping nor any probed port.
    let arp = arp_table();
    for (ip, mac) in &arp {
        if subnets.iter().any(|s| s.hosts().contains(ip)) && !hosts.iter().any(|h| h.ip == *ip) {
            hosts.push(LanHost {
                ip: *ip,
                mac: mac.clone(),
                is_gateway: subnets.iter().any(|s| s.gateway == Some(*ip)),
                ..Default::default()
            });
        }
    }
    for h in &mut hosts {
        if h.mac.is_empty() {
            if let Some(mac) = arp.get(&h.ip) {
                h.mac = mac.clone();
            }
        }
        h.vendor = vendor_of(&h.mac).to_string();
    }
    // Hostnames for the hosts that look like Windows PCs.
    let (tx, rx) = mpsc::channel::<(Ipv4Addr, String)>();
    let mut handles = Vec::new();
    for h in hosts.iter().filter(|h| h.has(445) || h.has(139)) {
        let tx = tx.clone();
        let ip = h.ip;
        handles.push(std::thread::spawn(move || {
            let name = netbios_name(ip);
            if !name.is_empty() {
                let _ = tx.send((ip, name));
            }
        }));
    }
    drop(tx);
    for (ip, name) in rx {
        if let Some(h) = hosts.iter_mut().find(|h| h.ip == ip) {
            h.hostname = name;
        }
    }
    for h in handles {
        let _ = h.join();
    }
    hosts.sort_by_key(|h| h.ip);
    hosts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_ipconfig_and_arp() {
        let text = "Ethernet adapter Ethernet:\n   IPv4 Address. . . . . . . . . . . : 192.168.1.50\n   Subnet Mask . . . . . . . . . . . : 255.255.255.0\n   Default Gateway . . . . . . . . . : 192.168.1.1\n";
        let subs = parse_subnets(text);
        assert_eq!(subs.len(), 1);
        assert_eq!(subs[0].label(), "192.168.1.0/24");
        assert_eq!(subs[0].gateway, Some(Ipv4Addr::new(192, 168, 1, 1)));
        assert_eq!(subs[0].hosts().len(), 254);

        let arp = parse_arp(
            "  192.168.1.1           aa-bb-cc-dd-ee-ff     dynamic\n  192.168.1.249         00-11-32-0a-0b-0c     dynamic\n",
        );
        assert_eq!(arp[&Ipv4Addr::new(192, 168, 1, 1)], "aa:bb:cc:dd:ee:ff");
        assert_eq!(vendor_of("00:11:32:0a:0b:0c"), "Synology");
    }

    #[test]
    fn parses_ping_and_nbstat_and_kind() {
        assert_eq!(
            parse_ping("Reply from 192.168.1.1: bytes=32 time=3ms TTL=64"),
            Some(3.0)
        );
        assert_eq!(
            parse_ping("Reply from 192.168.1.1: bytes=32 time<1ms TTL=64"),
            Some(0.5)
        );
        assert_eq!(parse_ping("Request timed out."), None);
        // NBSTAT response: header+question+answer header, 2 names.
        let mut buf = vec![0u8; 56];
        buf.push(2);
        let mut entry = |name: &str, suffix: u8, flags: u16| {
            let mut raw = [b' '; 15];
            raw[..name.len()].copy_from_slice(name.as_bytes());
            buf.extend_from_slice(&raw);
            buf.push(suffix);
            buf.extend_from_slice(&flags.to_be_bytes());
        };
        entry("WORKGROUP", 0x00, 0x8400);
        entry("DESKTOP-IUA61P0", 0x00, 0x0400);
        assert_eq!(parse_nbstat(&buf), "DESKTOP-IUA61P0");
        let pc = LanHost {
            ip: Ipv4Addr::new(192, 168, 1, 60),
            ports: vec![445, 3389],
            ..Default::default()
        };
        assert_eq!(pc.kind(), "WINDOWS PC");
        assert_eq!(pc.services(), "SMB RDP");
    }
}
