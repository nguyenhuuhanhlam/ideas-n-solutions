//! A fake snapshot for `--demo`, screenshots and tests: one of each
//! interesting case (full speed, slow link, problem code, free port…).

use plugged_core::board::{Board, LaneSource, Placement, Slot, SlotKind};
use plugged_core::health::{DriveHealth, HealthStatus};
use plugged_core::model::{Driver, Limit, Port, PortKind};
use plugged_core::netlink::NetLink;
use plugged_core::{Bus, Device, Kind, Snapshot, Speed};

fn dev(id: &str, name: &str, kind: Kind, bus: Bus) -> Device {
    Device::new(id, name, kind, bus)
}

fn port(
    id: &str,
    name: &str,
    kind: PortKind,
    bus: Bus,
    capable: Option<Speed>,
    spec: &str,
) -> Port {
    Port {
        id: id.into(),
        name: name.into(),
        kind,
        bus,
        capable,
        user_visible: true,
        on_usb2_hub: false,
        spec: spec.into(),
    }
}

pub fn snapshot() -> Snapshot {
    let mut devices = Vec::new();

    let mut board_dev = dev(
        "board",
        "MSI MAG B850 TOMAHAWK WIFI",
        Kind::Motherboard,
        Bus::System,
    );
    board_dev.bus_label = "Motherboard".into();
    board_dev.extra = vec![
        ("Maker".into(), "Micro-Star International".into()),
        ("BIOS".into(), "1.A2 · 2026-09-18".into()),
    ];
    devices.push(board_dev);

    let mut cpu = dev("cpu", "AMD Ryzen 7 9800X3D", Kind::Processor, Bus::System);
    cpu.bus_label = "CPU · AM5".into();
    cpu.extra = vec![
        ("Cores".into(), "8 cores / 16 threads".into()),
        ("Base clock".into(), "4.7 GHz".into()),
    ];
    devices.push(cpu);

    for (i, slot) in ["DIMM_A2", "DIMM_B2"].iter().enumerate() {
        let mut ram = dev(
            &format!("ram{i}"),
            "Kingston Fury Beast 16 GB DDR5",
            Kind::Memory,
            Bus::Memory,
        );
        ram.bus_label = "DDR5 · UDIMM".into();
        // One stick left at base speed: the XMP/EXPO note case.
        ram.running = Some(Speed::Ram {
            mts: if i == 0 { 6000 } else { 4800 },
        });
        ram.capable = Some(Speed::Ram { mts: 6000 });
        ram.extra = vec![
            ("Size".into(), "16 GB".into()),
            ("Slot".into(), (*slot).into()),
            ("Part number".into(), "KF560C30BBE-16".into()),
        ];
        devices.push(ram);
    }

    let mut gpu = dev(
        "gpu",
        "NVIDIA GeForce RTX 5070 Ti",
        Kind::Graphics,
        Bus::Pcie,
    );
    gpu.bus_label = "PCIe 5.0 x16".into();
    gpu.running = Some(Speed::Pcie {
        generation: 1,
        width: 16,
    });
    gpu.capable = Some(Speed::Pcie {
        generation: 5,
        width: 16,
    });
    gpu.idles_down = true;
    gpu.vendor_id = Some(0x10de);
    gpu.product_id = Some(0x2c05);
    gpu.slot = Some("PCIE1".into());
    gpu.lanes_from = Some(LaneSource::Cpu);
    gpu.placement = Some(Placement::Board);
    devices.push(gpu);

    let mut nvme = dev(
        "nvme0",
        "Samsung SSD 990 PRO 2TB",
        Kind::Storage,
        Bus::Storage,
    );
    nvme.bus_label = "NVMe · PCIe 4.0 x4".into();
    nvme.running = Some(Speed::Pcie {
        generation: 4,
        width: 4,
    });
    nvme.capable = Some(Speed::Pcie {
        generation: 4,
        width: 4,
    });
    nvme.slot = Some("M2_1".into());
    nvme.lanes_from = Some(LaneSource::Cpu);
    nvme.health = Some(DriveHealth {
        status: HealthStatus::Healthy,
        media: Some("SSD".into()),
        temperature_c: Some(41),
        wear_pct: Some(3),
        power_on_hours: Some(2_140),
        note: None,
    });
    devices.push(nvme);

    let mut nvme2 = dev("nvme1", "WD Black SN850X 1TB", Kind::Storage, Bus::Storage);
    nvme2.bus_label = "NVMe · PCIe 3.0 x2".into();
    nvme2.running = Some(Speed::Pcie {
        generation: 3,
        width: 2,
    });
    nvme2.capable = Some(Speed::Pcie {
        generation: 4,
        width: 4,
    });
    nvme2.slot = Some("M2_3".into());
    nvme2.lanes_from = Some(LaneSource::Chipset);
    devices.push(nvme2);

    let mut ssd = dev(
        "usb-ssd",
        "SanDisk Extreme Portable SSD",
        Kind::Storage,
        Bus::Usb,
    );
    ssd.bus_label = "USB 3.2 Gen 1 · UASP".into();
    ssd.port = Some("usb-a-1".into());
    ssd.running = Some(Speed::USB_5G);
    ssd.capable = Some(Speed::USB_10G);
    ssd.limit = Some(Limit::Port);
    ssd.removable = true;
    ssd.eject = Some("demo-eject".into());
    ssd.power_ma = Some(896);
    devices.push(ssd);

    let mut mouse = dev(
        "mouse",
        "Logitech G Pro X Superlight 2",
        Kind::Mouse,
        Bus::Usb,
    );
    mouse.bus_label = "USB 2.0".into();
    mouse.port = Some("usb-a-2".into());
    mouse.running = Some(Speed::USB_FULL);
    mouse.capable = Some(Speed::USB_FULL);
    mouse.polling_hz = Some(1000);
    mouse.battery = Some(64);
    devices.push(mouse);

    let mut kb = dev("kb", "Keychron Q1 Pro", Kind::Keyboard, Bus::Usb);
    kb.bus_label = "USB 2.0".into();
    kb.port = Some("usb-c-1".into());
    kb.running = Some(Speed::USB_FULL);
    kb.capable = Some(Speed::USB_FULL);
    devices.push(kb);

    let mut buds = dev("buds", "Sony WF-1000XM5", Kind::Earbuds, Bus::Bluetooth);
    buds.bus_label = "Bluetooth 5.3 · LDAC".into();
    buds.battery = Some(72);
    devices.push(buds);

    let mut mon = dev("mon", "LG UltraGear 27GP950", Kind::Monitor, Bus::Display);
    mon.bus_label = "DisplayPort 1.4".into();
    mon.running = Some(Speed::Refresh { hz: 60 });
    mon.capable = Some(Speed::Refresh { hz: 144 });
    mon.extra = vec![("Resolution".into(), "3840 × 2160".into())];
    devices.push(mon);

    let mut eth = dev(
        "eth",
        "Realtek Gaming 2.5GbE Family Controller",
        Kind::Network,
        Bus::Network,
    );
    eth.bus_label = "PCIe 3.0 x1".into();
    eth.running = Some(Speed::Pcie {
        generation: 3,
        width: 1,
    });
    eth.capable = Some(Speed::Pcie {
        generation: 3,
        width: 1,
    });
    eth.lanes_from = Some(LaneSource::Chipset);
    eth.link = Some(NetLink {
        interface: "Ethernet".into(),
        wireless: false,
        up: true,
        mbps: Some(100),
        tx_mbps: None,
        full_duplex: Some(true),
        rx_packets: 1_204_553,
        tx_packets: 884_102,
        rx_errors: 0,
        tx_errors: 0,
        signal: None,
        rssi_dbm: None,
        channel: None,
        band: None,
        standard: None,
    });
    devices.push(eth);

    let mut snd = dev("snd", "Realtek USB Audio", Kind::SoundCard, Bus::Audio);
    snd.bus_label = "USB 2.0".into();
    snd.problem = 10;
    snd.problem_part = Some("serial port".into());
    snd.driver = Some(Driver {
        service: Some("USBAudio2".into()),
        inf: Some("oem42.inf".into()),
        version: Some("6.3.9600.1".into()),
        date: Some("2025-11-02".into()),
        provider: Some("Realtek".into()),
    });
    devices.push(snd);

    let ports = vec![
        port(
            "usb-a-1",
            "USB-A · back panel 1",
            PortKind::UsbA,
            Bus::Usb,
            Some(Speed::USB_5G),
            "USB 3.2 Gen 1 · 900 mA",
        ),
        port(
            "usb-a-2",
            "USB-A · back panel 2",
            PortKind::UsbA,
            Bus::Usb,
            Some(Speed::USB_5G),
            "USB 3.2 Gen 1 · 900 mA",
        ),
        port(
            "usb-c-1",
            "USB-C · back panel",
            PortKind::UsbC,
            Bus::Usb,
            Some(Speed::USB_20G),
            "USB 3.2 Gen 2x2 · 3 A",
        ),
        port(
            "usb-c-2",
            "USB-C · front panel",
            PortKind::UsbC,
            Bus::Usb,
            Some(Speed::USB_10G),
            "USB 3.2 Gen 2 · 3 A",
        ),
        port(
            "usb-a-3",
            "USB-A · front panel",
            PortKind::UsbA,
            Bus::Usb,
            Some(Speed::USB_5G),
            "USB 3.2 Gen 1",
        ),
    ];

    Snapshot {
        devices,
        ports,
        memory_slots: Some(4),
        notes: vec!["Demo data — run without --demo to read this computer.".into()],
        board: Some(Board {
            maker: "Micro-Star International".into(),
            model: "MAG B850 TOMAHAWK WIFI".into(),
            version: "1.0".into(),
            cpu: "AMD Ryzen 7 9800X3D".into(),
            chipset: Some("B850".into()),
            chipset_link: Some(Speed::Pcie {
                generation: 4,
                width: 4,
            }),
            slots: vec![
                Slot {
                    name: "PCIE1".into(),
                    kind: SlotKind::Pcie,
                    width: 16,
                    in_use: true,
                    root: None,
                    lanes_from: Some(LaneSource::Cpu),
                },
                Slot {
                    name: "PCIE2".into(),
                    kind: SlotKind::Pcie,
                    width: 4,
                    in_use: false,
                    root: None,
                    lanes_from: Some(LaneSource::Chipset),
                },
                Slot {
                    name: "M2_1".into(),
                    kind: SlotKind::M2,
                    width: 4,
                    in_use: true,
                    root: None,
                    lanes_from: Some(LaneSource::Cpu),
                },
                Slot {
                    name: "M2_3".into(),
                    kind: SlotKind::M2,
                    width: 4,
                    in_use: true,
                    root: None,
                    lanes_from: Some(LaneSource::Chipset),
                },
            ],
            headers: vec!["USB 3.2 Gen 2 front".into(), "Front Audio".into()],
            portable: false,
        }),
    }
}

/// Demo leftovers: one of each care level in each group.
pub fn leftovers() -> plugged_core::Leftovers {
    use plugged_core::leftovers::{Care, DriverPackage, Ghost, Paired};
    plugged_core::Leftovers {
        ghosts: vec![
            Ghost {
                instance_id: r"USB\VID_0781&PID_5581\4C530001".into(),
                name: "SanDisk Ultra USB 3.0".into(),
                class: "DiskDrive".into(),
                last_seen: Some("2026-11-02".into()),
                care: Care::Safe,
            },
            Ghost {
                instance_id: r"USB\VID_046D&PID_C539\5&2F3A".into(),
                name: "Logitech USB Receiver".into(),
                class: "HIDClass".into(),
                last_seen: Some("2026-12-20".into()),
                care: Care::Safe,
            },
            Ghost {
                instance_id: r"PCI\VEN_10EC&DEV_8168\4&1B2C".into(),
                name: "Realtek PCIe GbE Family Controller".into(),
                class: "Net".into(),
                last_seen: Some("2026-08-14".into()),
                care: Care::Careful,
            },
            Ghost {
                instance_id: r"ACPI\PNP0A08\0".into(),
                name: "PCI Express Root Complex".into(),
                class: "System".into(),
                last_seen: None,
                care: Care::Leave,
            },
        ],
        paired: vec![
            Paired {
                instance_id: r"BTHENUM\DEV_98B6EAB1B599\7&1A".into(),
                name: "WF-1000XM4".into(),
                address: "98:b6:ea:b1:b5:99".into(),
                kind: Some("Headphones".into()),
                last_connected: Some("2026-10-05".into()),
                care: Care::Safe,
            },
            Paired {
                instance_id: r"BTHLE\DEV_D4E5F6071829\7&2B".into(),
                name: "MX Keys".into(),
                address: "d4:e5:f6:07:18:29".into(),
                kind: Some("Keyboard".into()),
                last_connected: Some("2026-12-27".into()),
                care: Care::Careful,
            },
        ],
        packages: vec![
            DriverPackage {
                inf: "oem12.inf".into(),
                provider: Some("SanDisk".into()),
                class: Some("DiskDrive".into()),
                version: Some("10.0.26100.1".into()),
                date: Some("2025-06-21".into()),
                in_use: 0,
                ghosts: 0,
            },
            DriverPackage {
                inf: "oem27.inf".into(),
                provider: Some("Realtek".into()),
                class: Some("Net".into()),
                version: Some("1168.15.717.2024".into()),
                date: Some("2024-07-17".into()),
                in_use: 0,
                ghosts: 1,
            },
            DriverPackage {
                inf: "oem41.inf".into(),
                provider: Some("Intel".into()),
                class: Some("Display".into()),
                version: Some("32.0.101.6129".into()),
                date: Some("2025-09-30".into()),
                in_use: 1,
                ghosts: 0,
            },
        ],
        notes: vec!["Demo data — run without --demo to read this computer.".into()],
    }
}

/// Demo Fleet: four computers, worst first after upstream's sort.
pub fn fleet() -> Vec<plugged_core::fleet::Host> {
    use plugged_core::fleet::Host;
    use plugged_core::issues::{Issue, IssueKind, Severity};
    let now = crate::app::now_unix();
    let issue = |kind, severity, title: &str, advice: &str| Issue {
        device: "demo".into(),
        kind,
        severity,
        title: title.into(),
        advice: advice.into(),
    };
    let mut hosts = vec![
        Host {
            host: "DESKTOP-DEMO".into(),
            generated_at: now - 300,
            plugged: "0.9.8".into(),
            devices: 31,
            issues: vec![
                issue(
                    IssueKind::Problem,
                    Severity::Bad,
                    "Realtek USB Audio reports a problem (code 10)",
                    "Open Device Manager for details.",
                ),
                issue(
                    IssueKind::Speed,
                    Severity::Warn,
                    "WD Black SN850X 1TB runs at PCIe 3.0 x2 instead of PCIe 4.0 x4",
                    "Try the M.2 slot wired to the CPU.",
                ),
            ],
        },
        Host {
            host: "NAS-DEMO".into(),
            generated_at: now - 3 * 86_400,
            plugged: "0.9.7".into(),
            devices: 18,
            issues: vec![issue(
                IssueKind::Network,
                Severity::Warn,
                "Ethernet links at 100 Mbps",
                "Check the cable and the switch port.",
            )],
        },
        Host {
            host: "LAPTOP-DEMO".into(),
            generated_at: now - 7_200,
            plugged: "0.9.8".into(),
            devices: 23,
            issues: vec![],
        },
        Host {
            host: "DEMO".into(),
            generated_at: now - 60,
            plugged: "0.1.0".into(),
            devices: 14,
            issues: vec![issue(
                IssueKind::Speed,
                Severity::Warn,
                "SanDisk Extreme Portable SSD runs at 5 of 10 Gbps",
                "The port or slot is the limit. Try a faster one.",
            )],
        },
    ];
    plugged_core::fleet::sort(&mut hosts);
    hosts
}

/// Demo running apps for the Apps view.
pub fn processes() -> Vec<crate::apps::ProcRow> {
    use crate::apps::ProcRow;
    let p = |pid, name: &str, cpu, mem_mb: u64, status: &str| ProcRow {
        pid,
        name: name.into(),
        cpu,
        mem: mem_mb * 1024 * 1024,
        status: status.into(),
        start_time: 1_700_000_000 + pid as u64 * 60,
        exe: Some(format!(r"C:\Program Files\Demo\{name}")),
        parent: Some(900),
    };
    let mut v = vec![
        p(4, "System", 1.2, 12, "Run"),
        p(812, "svchost.exe", 0.4, 48, "Run"),
        p(1204, "explorer.exe", 2.1, 210, "Run"),
        p(3310, "Code.exe", 18.5, 1240, "Run"),
        p(3318, "Code.exe", 6.2, 480, "Run"),
        p(3325, "Code.exe", 1.1, 190, "Sleep"),
        p(5012, "chrome.exe", 24.0, 860, "Run"),
        p(5020, "chrome.exe", 12.4, 640, "Run"),
        p(5031, "chrome.exe", 3.3, 310, "Sleep"),
        p(5044, "chrome.exe", 0.8, 150, "Sleep"),
        p(6100, "WindowsTerminal.exe", 1.6, 180, "Run"),
        p(7200, "plugged-tui.exe", 0.6, 24, "Run"),
        p(8100, "Spotify.exe", 4.4, 420, "Run"),
        p(9200, "notepad.exe", 0.0, 18, "Sleep"),
    ];
    // The demo's own row is protected by name in the real build only via
    // PID; mark it with this process's PID so the badge shows in demo.
    for row in &mut v {
        if row.name == "plugged-tui.exe" {
            row.pid = std::process::id();
        }
    }
    v
}

/// Demo sockets for the Net view; observed a few times with growing
/// ephemeral ports so interaction counts look lived-in.
pub fn connections(round: u64) -> Vec<crate::net::Conn> {
    use crate::net::Conn;
    let c = |proto, local_port, remote: &str, remote_port, state: &str, pid| Conn {
        proto,
        local: "192.168.1.5".into(),
        local_port,
        remote: remote.into(),
        remote_port,
        state: state.into(),
        pids: vec![pid],
    };
    let base = 51000 + (round as u16) * 7;
    vec![
        c("TCP", base, "142.250.66.14", 443, "ESTABLISHED", 5012),
        c("TCP", base + 1, "142.250.66.14", 443, "ESTABLISHED", 5020),
        c("TCP", base + 2, "151.101.1.69", 443, "ESTABLISHED", 5012),
        c("TCP", 8080, "0.0.0.0", 0, "LISTEN", 6100),
        c("TCP", 22, "0.0.0.0", 0, "LISTEN", 900),
        c("TCP", base + 3, "20.205.243.166", 443, "ESTABLISHED", 3310),
        c("UDP", 5353, "", 0, "OPEN", 1204),
        c("UDP", 51820, "", 0, "OPEN", 7200),
        c("TCP", base + 4, "104.18.32.47", 443, "ESTABLISHED", 8100),
    ]
}

pub fn process_names() -> std::collections::HashMap<u32, String> {
    [
        (5012, "chrome.exe"),
        (5020, "chrome.exe"),
        (6100, "node.exe"),
        (900, "sshd.exe"),
        (3310, "Code.exe"),
        (1204, "explorer.exe"),
        (7200, "plugged-tui.exe"),
        (8100, "Spotify.exe"),
    ]
    .into_iter()
    .map(|(p, n)| (p, n.to_string()))
    .collect()
}

pub fn printers() -> Vec<crate::printers::Printer> {
    use crate::printers::{Printer, PrinterState};
    let base = |name: &str, driver: &str, port: &str, state: PrinterState| Printer {
        name: name.into(),
        driver: driver.into(),
        driver_version: None,
        port: port.into(),
        state,
        status_detail: String::new(),
        is_default: false,
        shared: false,
        share_name: String::new(),
        location: String::new(),
        comment: String::new(),
        jobs: 0,
        print_processor: "winprint".into(),
        datatype: "RAW".into(),
        driver_info: Default::default(),
    };
    let mut office = base(
        "RICOH MP C6503 PCL 6",
        "RICOH MP C6503 PCL 6",
        "192.168.1.249",
        PrinterState::Ready,
    );
    office.driver_version = Some("v3".into());
    office.is_default = true;
    office.shared = true;
    office.share_name = "RICOH-C6503".into();
    office.location = "Office, floor 2".into();
    office.comment = "PCL6 Driver (For Windows)".into();
    office.driver_info = crate::printers::DriverInfo {
        model: "v3".into(),
        version_number: "3.3.0.0".into(),
        date: "2023-08-21".into(),
        manufacturer: "Ricoh".into(),
        environment: "Windows x64".into(),
        config_file: r"C:\Windows\system32\spool\DRIVERS\x64\3\rica6Uui.dll".into(),
        data_file: r"C:\Windows\system32\spool\DRIVERS\x64\3\rica6Ucd.psz".into(),
        help_file: r"C:\Windows\system32\spool\DRIVERS\x64\3\rica6Uch.chm".into(),
        ..Default::default()
    };
    let mut pdf = base(
        "Microsoft Print to PDF",
        "Microsoft Print To PDF",
        "PORTPROMPT:",
        PrinterState::Ready,
    );
    pdf.driver_version = Some("v4".into());
    let mut plotter = base(
        "HP DesignJet HPGL2",
        "HP DesignJet HPGL2",
        "192.168.1.220_2",
        PrinterState::Offline,
    );
    plotter.driver_version = Some("v3".into());
    plotter.status_detail = "offline".into();
    vec![office, pdf, plotter]
}

/// Demo LAN: a router, this PC, two Windows PCs, a NAS, a printer.
pub fn lan_hosts() -> Vec<crate::lan::LanHost> {
    use crate::lan::LanHost;
    use std::net::Ipv4Addr;
    let h = |last: u8, name: &str, mac: &str, ping: f32, ports: &[u16]| LanHost {
        ip: Ipv4Addr::new(192, 168, 1, last),
        hostname: name.into(),
        mac: mac.into(),
        vendor: crate::lan::vendor_of(mac).to_string(),
        ping_ms: Some(ping),
        ports: ports.to_vec(),
        is_self: last == 50,
        is_gateway: last == 1,
    };
    vec![
        h(1, "", "aa:bb:cc:00:00:01", 1.0, &[80, 443]),
        h(50, "DESKTOP-DEMO", "00:1d:09:11:22:33", 0.0, &[445, 3389]),
        h(60, "NHHL-X1", "8c:8c:aa:44:55:66", 3.0, &[445, 3389]),
        h(61, "KE-TOAN-01", "d4:3d:7e:77:88:99", 2.0, &[445]),
        h(100, "NAS-DEMO", "00:11:32:0a:0b:0c", 1.0, &[22, 80, 445]),
        h(220, "", "3c:2a:f4:12:34:56", 4.0, &[80, 631, 9100]),
        h(249, "", "00:26:73:65:43:21", 2.0, &[80, 9100]),
    ]
}
