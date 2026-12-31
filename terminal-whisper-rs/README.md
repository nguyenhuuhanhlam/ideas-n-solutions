# TERMINAL WHISPER (Rust)

Ephemeral P2P terminal chat: Rust + [ratatui](https://github.com/ratatui/ratatui)
UI, [iroh](https://github.com/n0-computer/iroh) transport (QUIC hole-punching
with encrypted relay fallback). Session history lives in RAM only; `/end`
destroys it on both machines. All text is phosphor green `#33ff66`, matching
the web CRT Terminal 84.

## Run

```sh
cargo run --release            # start menu: [H] HOST waits for peer,
                               # [J] JOIN opens the invite-code dialog
cargo run --release -- host --name HOST
# share the invite code, peer runs:
cargo run --release -- join tw1.… --name GUEST

cargo run --release -- demo   # offline UI demo, simulated peer
```

Options: `--offline` (direct/LAN only, no relay), `--save-dir DIR`,
`--room NAME`.

## Chat commands

| Command | Action |
|---|---|
| `/send <path>` | offer a file; peer accepts or declines in a popup |
| `/invite` | show + copy the invite code |
| `/end` | end session, destroy history on both machines |
| `/clear` | clear local history |
| `/help` | list commands |
| Ctrl+C | quit (disconnect only) |

## File transfer

- Received files land in **`received-files/` next to the app binary**
  (override with `--save-dir`).
- Nothing flows until the receiver accepts; partial files use a `.part`
  suffix and are renamed only after the hash checks out.
- Speed: BLAKE3 hashing via mmap + rayon (all cores), 256 KiB chunks
  through the OS page cache, large files split across up to 4 parallel
  QUIC streams. No size limit (the web version capped at 100 MB).

## Security notes

- The invite code carries the host endpoint address plus a room secret.
  The guest proves possession of the secret with a keyed BLAKE3 hash of a
  host nonce; the secret never crosses the wire, and knowing the endpoint
  id alone is not enough to join.
- iroh connections are end-to-end encrypted; relay servers only forward
  encrypted packets.
- One guest at a time. If the guest drops, the invite stays valid and
  they can rejoin; history re-syncs from the host.

## Not yet

Summary/decision board/JSON export and key sounds from the web version
are not in this build yet.

Layout: host messages sit on the right, guest messages on the left, on
both machines.

## Build

```sh
cargo build --release
# binary: target/release/terminal-whisper(.exe)
```

On Windows (MSVC toolchain) `.cargo/config.toml` enables static CRT, so
the release exe is a single self-contained file with no VC++
Redistributable dependency.
