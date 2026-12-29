//! Running apps (processes) and End task. This is the one view that goes
//! beyond upstream Plugged's read-only rule, at the user's request:
//! ending a task always asks first, system-critical processes and this
//! app itself are protected, and a PID is only killed when its start
//! time still matches the row the user confirmed (no PID-reuse kills).

use std::collections::BTreeMap;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

#[derive(Clone, Debug, PartialEq)]
pub struct ProcRow {
    pub pid: u32,
    pub name: String,
    /// Percent of one CPU core (can exceed 100 on many threads).
    pub cpu: f32,
    pub mem: u64,
    pub status: String,
    pub start_time: u64,
    pub exe: Option<String>,
    pub parent: Option<u32>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ProcSort {
    Cpu,
    Mem,
    Name,
    Pid,
}

impl ProcSort {
    pub fn next(self) -> ProcSort {
        match self {
            ProcSort::Cpu => ProcSort::Mem,
            ProcSort::Mem => ProcSort::Name,
            ProcSort::Name => ProcSort::Pid,
            ProcSort::Pid => ProcSort::Cpu,
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            ProcSort::Cpu => "CPU",
            ProcSort::Mem => "MEMORY",
            ProcSort::Name => "NAME",
            ProcSort::Pid => "PID",
        }
    }
}

/// One display row: either a single process or every process of one app
/// grouped (Chrome × 24), the way Task Manager groups apps.
#[derive(Clone, Debug)]
pub struct AppRow {
    pub name: String,
    pub pids: Vec<u32>,
    pub cpu: f32,
    pub mem: u64,
    pub status: String,
    pub exe: Option<String>,
    pub parent: Option<u32>,
    pub protected: Option<&'static str>,
}

/// Processes that must never be ended from here.
const CRITICAL: &[&str] = &[
    "system",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "fontdrvhost.exe",
    "dwm.exe",
    "spoolsv.exe",
    "memory compression",
    "secure system",
    "system idle process",
    "init",
    "systemd",
    "launchd",
    "kernel_task",
];

pub fn protection(row: &ProcRow) -> Option<&'static str> {
    if row.pid <= 4 {
        return Some("system process");
    }
    if row.pid == std::process::id() {
        return Some("this app");
    }
    let name = row.name.to_lowercase();
    if CRITICAL.contains(&name.as_str()) {
        return Some("Windows/system critical");
    }
    None
}

/// Read every process. `sys` is kept between calls so CPU percentages
/// are measured against the previous read.
pub fn refresh(sys: &mut System) -> Vec<ProcRow> {
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::everything(),
    );
    let mut rows: Vec<ProcRow> = sys
        .processes()
        .values()
        .map(|p| ProcRow {
            pid: p.pid().as_u32(),
            name: p.name().to_string_lossy().into_owned(),
            cpu: p.cpu_usage(),
            mem: p.memory(),
            status: format!("{:?}", p.status()),
            start_time: p.start_time(),
            exe: p.exe().map(|e| e.display().to_string()),
            parent: p.parent().map(|p| p.as_u32()),
        })
        .collect();
    rows.sort_by_key(|r| r.pid);
    rows
}

/// First read with a real CPU measurement (two samples apart).
pub fn refresh_with_cpu(sys: &mut System) -> Vec<ProcRow> {
    let _ = refresh(sys);
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    refresh(sys)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum AppClass {
    User,
    System,
    Background,
}

/// User apps are running, non-system programs; System is protected /
/// Windows-directory processes; Background is the rest (sleeping or
/// stopped non-system processes).
pub fn class_of(row: &ProcRow) -> AppClass {
    let exe = row.exe.as_deref().unwrap_or("").to_lowercase();
    if protection(row).is_some()
        || exe.contains("\\windows\\system32\\")
        || exe.contains("\\windows\\syswow64\\")
    {
        AppClass::System
    } else if row.status == "Run" {
        AppClass::User
    } else {
        AppClass::Background
    }
}

pub fn rows(
    procs: &[ProcRow],
    grouped: bool,
    sort: ProcSort,
    query: &str,
    class: Option<AppClass>,
) -> Vec<AppRow> {
    let procs: Vec<ProcRow> = procs
        .iter()
        .filter(|p| class.is_none_or(|c| class_of(p) == c))
        .cloned()
        .collect();
    let procs = &procs[..];
    let q = query.to_lowercase();
    let hit = |name: &str, pid: u32| {
        q.is_empty() || name.to_lowercase().contains(&q) || pid.to_string().contains(&q)
    };
    let mut out: Vec<AppRow> = if grouped {
        let mut by_name: BTreeMap<String, Vec<&ProcRow>> = BTreeMap::new();
        for p in procs.iter().filter(|p| hit(&p.name, p.pid)) {
            by_name.entry(p.name.clone()).or_default().push(p);
        }
        by_name
            .into_iter()
            .map(|(name, ps)| {
                let first = ps[0];
                AppRow {
                    name,
                    pids: ps.iter().map(|p| p.pid).collect(),
                    cpu: ps.iter().map(|p| p.cpu).sum(),
                    mem: ps.iter().map(|p| p.mem).sum(),
                    status: first.status.clone(),
                    exe: first.exe.clone(),
                    parent: first.parent,
                    protected: ps.iter().find_map(|p| protection(p)),
                }
            })
            .collect()
    } else {
        procs
            .iter()
            .filter(|p| hit(&p.name, p.pid))
            .map(|p| AppRow {
                name: p.name.clone(),
                pids: vec![p.pid],
                cpu: p.cpu,
                mem: p.mem,
                status: p.status.clone(),
                exe: p.exe.clone(),
                parent: p.parent,
                protected: protection(p),
            })
            .collect()
    };
    match sort {
        ProcSort::Cpu => out.sort_by(|a, b| {
            b.cpu
                .partial_cmp(&a.cpu)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(b.mem.cmp(&a.mem))
        }),
        ProcSort::Mem => out.sort_by_key(|r| std::cmp::Reverse(r.mem)),
        ProcSort::Name => out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase())),
        ProcSort::Pid => out.sort_by_key(|r| r.pids.first().copied().unwrap_or(0)),
    }
    out
}

/// End the confirmed processes. Each PID is re-checked against its start
/// time from the confirmed snapshot, so a recycled PID is never killed.
/// Returns (ended, failed-or-gone).
pub fn end_tasks(sys: &mut System, targets: &[(u32, u64)]) -> (usize, usize) {
    let _ = refresh(sys);
    let (mut ended, mut failed) = (0, 0);
    for (pid, start_time) in targets {
        let ok = sys
            .process(Pid::from_u32(*pid))
            .filter(|p| p.start_time() == *start_time)
            .map(|p| p.kill())
            .unwrap_or(false);
        if ok {
            ended += 1;
        } else {
            failed += 1;
        }
    }
    (ended, failed)
}

/// PID -> program name for every process (cheap refresh, no CPU math).
pub fn process_names(sys: &mut System) -> std::collections::HashMap<u32, String> {
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes()
        .values()
        .map(|p| (p.pid().as_u32(), p.name().to_string_lossy().into_owned()))
        .collect()
}

pub fn fmt_mem(bytes: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    let mb = bytes as f64 / MB;
    if mb >= 1024.0 {
        format!("{:.1} GB", mb / 1024.0)
    } else if mb >= 1.0 {
        format!("{mb:.0} MB")
    } else {
        format!("{:.0} KB", bytes as f64 / 1024.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proc(pid: u32, name: &str, cpu: f32, mem: u64) -> ProcRow {
        ProcRow {
            pid,
            name: name.into(),
            cpu,
            mem,
            status: "Run".into(),
            start_time: 1000 + pid as u64,
            exe: None,
            parent: None,
        }
    }

    #[test]
    fn grouping_sorting_and_protection() {
        let procs = vec![
            proc(10, "chrome.exe", 30.0, 500_000_000),
            proc(11, "chrome.exe", 20.0, 300_000_000),
            proc(12, "Code.exe", 5.0, 900_000_000),
            proc(4, "System", 1.0, 10_000_000),
        ];
        let grouped = rows(&procs, true, ProcSort::Cpu, "", None);
        assert_eq!(grouped.len(), 3);
        assert_eq!(grouped[0].name, "chrome.exe");
        assert_eq!(grouped[0].pids.len(), 2);
        assert_eq!(grouped[0].cpu, 50.0);
        let by_mem = rows(&procs, true, ProcSort::Mem, "", None);
        assert_eq!(by_mem[0].name, "Code.exe");
        let filtered = rows(&procs, false, ProcSort::Pid, "chrome", None);
        assert_eq!(filtered.len(), 2);
        assert!(protection(&procs[3]).is_some());
        assert!(protection(&proc(std::process::id(), "plugged-tui.exe", 0.0, 0)).is_some());
        assert!(protection(&procs[0]).is_none());
    }

    #[test]
    fn end_task_kills_only_confirmed_pid() {
        #[cfg(windows)]
        let mut child = std::process::Command::new("ping")
            .args(["-t", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        #[cfg(not(windows))]
        let mut child = std::process::Command::new("sleep")
            .arg("30")
            .spawn()
            .unwrap();
        let pid = child.id();
        let mut sys = System::new();
        let rows = refresh(&mut sys);
        let start = rows.iter().find(|r| r.pid == pid).unwrap().start_time;
        // Wrong start time (recycled PID) must not kill.
        assert_eq!(end_tasks(&mut sys, &[(pid, start + 9999)]), (0, 1));
        assert!(child.try_wait().unwrap().is_none());
        assert_eq!(end_tasks(&mut sys, &[(pid, start)]), (1, 0));
        let _ = child.wait();
    }
}
