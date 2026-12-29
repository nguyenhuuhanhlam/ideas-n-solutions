# PLUGGED TUI

[Plugged](https://github.com/TriptoAfsin/plugged) rewritten as a phosphor
terminal UI — same style as Terminal Whisper: ratatui, double border,
every glyph green (`#33ff66` body, brighter for emphasis, dimmer for
metadata, reversed video for problems).

See what's plugged into your computer, how it's connected, and whether
it runs at full speed: USB, PCIe, NVMe/SATA, RAM, Bluetooth, displays,
audio, network.

![Devices](screenshots/plugged-tui-devices.png)

![Leftovers](screenshots/plugged-tui-leftovers.png)

![Fleet](screenshots/plugged-tui-fleet.png)

## How it is built

Upstream Plugged is already split into crates, so this is a UI rewrite,
not a reimplementation of the hardware reading:

| Upstream crate | Role here |
|---|---|
| `plugged-probe` | reads devices (Windows CfgMgr32/USB IOCTL/SMBIOS, macOS IOKit, Linux sysfs), watches plug/unplug |
| `plugged-core` | device model, speed comparison, issue rules, reports, find-box syntax |
| `crates/plugged` (GPUI window) | **replaced** by this ratatui TUI |

The two crates are pinned to one upstream commit in `Cargo.toml`.
Licence stays **AGPL-3.0-or-later**, like upstream (see `LICENSE`).

Read-only like upstream: the only action is safe eject (`E`, with
confirmation), through the OS's own eject.

## Run

```sh
cargo run --release            # the TUI, reading this computer
cargo run --release -- --demo  # demo data (screenshots, no hardware)
```

Single-file Windows build (static CRT, like Terminal Whisper):

```powershell
$env:RUSTFLAGS = "-C target-feature=+crt-static"
cargo build --release
# target\release\plugged-tui.exe
```

## Keys

| Key | Action |
|---|---|
| `↑↓` / `j k` | move |
| `Tab` / `Shift+Tab` | view: Devices · Issues · Ports · Printers · Leftovers · Fleet · Apps · Net · LAN · Board · Log |
| `Shift+P` / `Shift+N` / `Shift+R` / `Shift+L` | jump straight to Apps / Net / Printers / LAN |
| `1`–`9` | sub-item of the current view (row under the tabs; each view remembers its own) |
| `b` / `B` | cycle the current view's sub-item |
| `/` | find box — `bus:usb is:slow speed:<5g`, plain words, `-bus:bluetooth` |

Sub-items per view: Devices `ALL USB PCIe NVMe RAM Bluetooth Display
Network System` · Issues `ALL SLOW LINKS PROBLEMS WARNINGS` · Ports
`ALL FREE OCCUPIED USB-C USB-A` · Printers `ALL READY OFFLINE DEFAULT
SHARED` · Leftovers `ALL GHOST DEVICES
BLUETOOTH PAIRED DRIVER PACKAGES` (with counts) · Fleet `ALL MACHINES
PROBLEMS FIRST ONLINE` · Apps `ALL USER APPS SYSTEM BACKGROUND` · Net
`ALL LISTEN OUTGOING UDP` · LAN `ALL WINDOWS PC PRINTERS SSH WEB` · Board `ALL BOTTLENECKS` · Log `ALL EVENTS
ERRORS`. A view with no sub-items would show `---` so the layout never
jumps. Digits type normally in the find box / Fleet folder input.
| `r` / `F5` | rescan (also automatic on plug/unplug) |
| `h` | show hidden / software devices |
| `Enter` | on an issue: open that device; in Printers: rename printer (asks first) |
| `x` | export `plugged-report.md` |
| `E` | safe eject selected removable drive |
| `c` | in Leftovers: copy the remove command; in LAN: copy the host IP |
| `f` / `s` | in Fleet: set shared folder / share this computer's report |
| `K` / `Del` | in Apps: end task (asks first; system processes protected) |
| `t` / `o` | in Apps: grouped/each process, cycle sort CPU/memory/name/PID |
| `Shift+J/K` | scroll detail panel |
| mouse | click a tab / sub-item / row to select; wheel scrolls the list (over the detail panel: scrolls detail); double-click a row runs its primary action (Printers: rename, Issues: open device, Apps: end task — all still ask first where destructive); click `[Y]`/`[N]` in confirmation dialogs |
| `m` | mouse on/off (default on; off restores terminal text selection/copy) |
| `?` | help (click closes) |
| `q` | quit |

## Views

- **Devices** — table with running vs capable speed per device
  (`▲` slow, `!` problem, `●` ok, `○` not connected), detail panel with
  link bar, bottleneck explanation, issue advice, notes, facts, driver,
  drive health, network link, raw properties.
- **Issues** — every slow link / problem / network / health issue with
  one sentence on what to try.
- **Ports** — free ports first, what is plugged in where.
- **Printers** — every printer queue on this computer with its driver,
  port, state. Clicking (or selecting) a printer shows a DRIVER section
  in the detail panel: driver name, v3/v4 model, four-part version
  number, driver date, provider/manufacturer, environment, print
  processor, datatype and the driver/config/data/help file paths
  (Windows `DRIVER_INFO_6`; CUPS shows the PPD path and make/model).
  The plain `plugged-tui printers` command prints the same driver
  version/date/file under each queue. Also shown: state
  (READY / OFFLINE / ERROR), default marker (`*`), shared, location,
  comment and queued jobs. Windows reads the spooler directly
  (EnumPrinters); macOS/Linux read CUPS (`lpstat`). `Enter` renames
  the selected printer after a confirmation showing old → new;
  renaming needs administrator rights on Windows and is not
  supported for CUPS queues.
- **Leftovers** (Windows) — devices Windows remembers that aren't
  connected, paired Bluetooth that isn't connected, and driver
  packages, each marked SAFE / CAREFUL / LEAVE with the `pnputil`
  command to run yourself (`c` copies it). Loaded lazily in the
  background; `r` reloads. Plugged never removes anything.
- **Fleet** — many computers in one view, no server: pick a folder
  every computer can reach (network share, NFS, Syncthing), each
  computer writes `<host>.json` there, the view reads them all worst
  first with age and issues. `f` sets the folder, `s` shares this
  computer's report (rewritten on every scan while on). The folder +
  share switch are saved in upstream Plugged's own `settings.json`,
  so the GPUI app and this TUI share one Fleet setup.
- **Apps** — running apps grouped by program (Chrome × 24) with CPU %
  and memory, refreshed every second; `t` switches to every process,
  `o` cycles the sort. `K`/`Del` ends the selected task after a
  confirmation; system-critical processes and Plugged TUI itself are
  protected, and a PID is only ended when its start time still
  matches the confirmed row. This view goes beyond upstream's
  read-only rule, deliberately and with the confirmation as the gate.
- **Net** — open ports and the apps talking through them, refreshed
  every 2 seconds. Interactions are logged once per app + endpoint:
  when the same app talks to the same endpoint again, the entry's
  count rises (`chrome.exe → 142.250.66.14:443  37×`) instead of a
  new line appearing. Listening ports are marked `LISTEN :8080`;
  `l` shows open ports only, `o` cycles sort by interactions /
  recent / app. Entries stay in the log after the connection closes.
- **LAN** — scan the local network for PCs and devices (`Shift+L`).
  Every address in the local subnet gets one ping, the ARP table is
  read for MAC addresses, and a short list of ports is probed (SMB,
  RDP, SSH, HTTP/HTTPS, printer 9100/631, VNC) — so a Windows PC
  that ignores ping still shows up through SMB/RDP. Each host shows
  IP, NetBIOS hostname, likely kind (WINDOWS PC / PRINTER / NAS /
  ROUTER…), ping time and services; the detail panel adds MAC and
  maker. Sub-items filter Windows PCs / printers / SSH / web hosts,
  `/` finds by IP or name, `Enter`/`c` copies the IP, `r` rescans.
  Read-only: one ICMP echo and bare TCP connects per address.
- **Board** — motherboard, CPU, chipset uplink, slots, PCIe lane sources.
- **Log** — connect / disconnect / dropout / speed-change events this
  session, plus probe notes.

KPI strip on top: devices, full speed, slow links, problems, free ports.

## Plain commands (no TUI)

```sh
plugged-tui list [filter] [--all]
plugged-tui issues
plugged-tui ports
plugged-tui printers [rename <old> <new>]
plugged-tui leftovers [--ids]   # --ids also shows remove commands
plugged-tui fleet [DIR]         # worst first
plugged-tui apps [--each]       # running apps by CPU
plugged-tui net                 # open ports + connections by app
plugged-tui lan                 # scan the local network
plugged-tui report --json --to DIR   # write <host>.json into a Fleet folder
plugged-tui summary
plugged-tui report [--md|--json|--csv]
plugged-tui --frame 132x38 [--view issues] [--demo]   # one frame as text
```

## Not carried over from the GPUI app (yet)

Tray icon, MCP server,
device renaming, command palette, settings/accent colours, board
drawing, notifications. The data for most of these exists in
`plugged-core`; they are UI work if wanted.
