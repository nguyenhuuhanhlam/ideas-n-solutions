//! Networking: iroh endpoint lifecycle, handshake, session loop,
//! and file transfer over parallel QUIC streams.
//!
//! The UI talks to this module through two mpsc channels, so the
//! ratatui event loop never blocks on the network.
//!
//! File transfer speed comes from the platform, not from buffering
//! in RAM: BLAKE3 hashes via mmap + rayon (all cores, SIMD), files
//! are read/written through the OS page cache in 256 KiB chunks,
//! and large files are split across up to 4 parallel QUIC streams
//! so one stream's congestion window cannot cap throughput.

use crate::proto::{
    proof, random_hex, read_frame, sanitize_name, verify_proof, write_frame, Frame, HistoryMsg,
    Invite, ALPN,
};
use anyhow::{bail, Context, Result};
use iroh::{endpoint::presets, Endpoint, RelayMode};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::sync::mpsc;

const IO_CHUNK: usize = 256 * 1024;
const MAX_STREAMS: u64 = 4;
/// Files smaller than this go over a single stream.
const STREAM_MIN_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct FileMeta {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub hash: String,
}

#[derive(Debug, Clone)]
pub enum NetEvent {
    InviteReady(String),
    Status(String),
    PeerJoined {
        name: String,
    },
    History(Vec<HistoryMsg>),
    Chat {
        text: String,
    },
    FileOfferSent(FileMeta),
    FileOffer(FileMeta),
    FileProgress {
        id: String,
        name: String,
        done: u64,
        total: u64,
        outgoing: bool,
    },
    FileDone {
        id: String,
        name: String,
        /// Where the file landed (incoming only).
        path: Option<PathBuf>,
        outgoing: bool,
    },
    FileFailed {
        id: String,
        name: String,
        message: String,
    },
    PeerEnded,
    PeerLeft(String),
    Fatal(String),
}

#[derive(Debug, Clone)]
pub enum NetCmd {
    Chat(String),
    History(Vec<HistoryMsg>),
    SendFile(PathBuf),
    FileDecision { id: String, accept: bool },
    End,
}

pub type EventTx = mpsc::UnboundedSender<NetEvent>;
pub type CmdRx = mpsc::UnboundedReceiver<NetCmd>;

#[derive(Debug, Clone)]
pub struct NetOpts {
    /// LAN/direct only: no relay, no waiting to come online.
    pub offline: bool,
    /// Where received files land.
    pub save_dir: PathBuf,
}

impl Default for NetOpts {
    fn default() -> Self {
        Self {
            offline: false,
            save_dir: default_save_dir(),
        }
    }
}

/// Default folder for received files: `received-files/` next to
/// the application binary.
pub fn default_save_dir() -> PathBuf {
    let base = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("received-files")
}

async fn bind_endpoint(opts: &NetOpts) -> Result<Endpoint> {
    let builder = if opts.offline {
        Endpoint::builder(presets::Minimal).relay_mode(RelayMode::Disabled)
    } else {
        Endpoint::builder(presets::N0)
    };
    let endpoint = builder
        .alpns(vec![ALPN.to_vec()])
        .bind()
        .await
        .context("bind iroh endpoint")?;
    if !opts.offline {
        // Wait (bounded) for a relay so the invite is dialable over
        // the internet; direct addresses alone still work on a LAN.
        let _ = tokio::time::timeout(Duration::from_secs(10), endpoint.online()).await;
    }
    // endpoint.addr() fills in asynchronously; an invite minted too
    // early would carry no dialable address at all.
    for _ in 0..50 {
        let addr = endpoint.addr();
        if addr.ip_addrs().next().is_some() || addr.relay_urls().next().is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Ok(endpoint)
}

enum SessionEnd {
    EndedByPeer,
    EndedByMe,
    Left(String),
}

fn hash_file(path: &Path) -> Result<String> {
    let meta = std::fs::metadata(path)?;
    if meta.len() == 0 {
        return Ok(blake3::hash(b"").to_hex().to_string());
    }
    let mut hasher = blake3::Hasher::new();
    hasher
        .update_mmap_rayon(path)
        .with_context(|| format!("hash {}", path.display()))?;
    Ok(hasher.finalize().to_hex().to_string())
}

fn sanitize_file_name(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        "file".to_string()
    } else {
        trimmed
    }
}

/// Pick a non-clobbering path inside `dir` for `name`.
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| name.to_string());
    let ext = path
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();
    for n in 1.. {
        let candidate = dir.join(format!("{stem} ({n}){ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    unreachable!()
}

struct Receiving {
    meta: FileMeta,
    part_path: PathBuf,
    final_path: PathBuf,
    received: AtomicU64,
    finished: AtomicBool,
    last_emit: Mutex<Instant>,
}

impl Receiving {
    fn progress(&self, events: &EventTx, force: bool) {
        let done = self.received.load(Ordering::Relaxed);
        let mut last = self.last_emit.lock().unwrap();
        if force || last.elapsed() >= Duration::from_millis(100) {
            *last = Instant::now();
            let _ = events.send(NetEvent::FileProgress {
                id: self.meta.id.clone(),
                name: self.meta.name.clone(),
                done,
                total: self.meta.size,
                outgoing: false,
            });
        }
    }
}

type ReceivingMap = Arc<Mutex<HashMap<String, Arc<Receiving>>>>;

/// Handle one incoming file data stream: header frame, then raw bytes
/// written at their file offset through the page cache.
async fn handle_file_stream(
    mut send: iroh::endpoint::SendStream,
    mut recv: iroh::endpoint::RecvStream,
    receiving: ReceivingMap,
    events: EventTx,
) {
    let (id, offset, len) = match read_frame(&mut recv).await {
        Ok(Frame::FileChunk { id, offset, len }) => (id, offset, len),
        _ => return,
    };
    let entry = receiving.lock().unwrap().get(&id).cloned();
    let Some(entry) = entry else {
        return;
    };
    let result: Result<()> = async {
        let mut file = tokio::fs::OpenOptions::new()
            .write(true)
            .open(&entry.part_path)
            .await?;
        file.seek(std::io::SeekFrom::Start(offset)).await?;
        let mut remaining = len;
        let mut buf = vec![0u8; IO_CHUNK];
        while remaining > 0 {
            let want = remaining.min(IO_CHUNK as u64) as usize;
            recv.read_exact(&mut buf[..want]).await?;
            file.write_all(&buf[..want]).await?;
            remaining -= want as u64;
            entry.received.fetch_add(want as u64, Ordering::Relaxed);
            entry.progress(&events, false);
        }
        file.flush().await?;
        Ok(())
    }
    .await;
    let _ = send.finish();

    if let Err(e) = result {
        let _ = events.send(NetEvent::FileFailed {
            id: entry.meta.id.clone(),
            name: entry.meta.name.clone(),
            message: format!("receive failed: {e:#}"),
        });
        return;
    }
    entry.progress(&events, true);

    if entry.received.load(Ordering::Relaxed) >= entry.meta.size
        && !entry.finished.swap(true, Ordering::SeqCst)
    {
        receiving.lock().unwrap().remove(&entry.meta.id);
        let entry2 = entry.clone();
        let events2 = events.clone();
        tokio::spawn(async move {
            let part = entry2.part_path.clone();
            let hash = tokio::task::spawn_blocking(move || hash_file(&part)).await;
            match hash {
                Ok(Ok(actual)) if actual == entry2.meta.hash => {
                    match tokio::fs::rename(&entry2.part_path, &entry2.final_path).await {
                        Ok(()) => {
                            let _ = events2.send(NetEvent::FileDone {
                                id: entry2.meta.id.clone(),
                                name: entry2.meta.name.clone(),
                                path: Some(entry2.final_path.clone()),
                                outgoing: false,
                            });
                        }
                        Err(e) => {
                            let _ = events2.send(NetEvent::FileFailed {
                                id: entry2.meta.id.clone(),
                                name: entry2.meta.name.clone(),
                                message: format!("save failed: {e}"),
                            });
                        }
                    }
                }
                Ok(Ok(_)) => {
                    let _ = tokio::fs::remove_file(&entry2.part_path).await;
                    let _ = events2.send(NetEvent::FileFailed {
                        id: entry2.meta.id.clone(),
                        name: entry2.meta.name.clone(),
                        message: "hash mismatch — file discarded".into(),
                    });
                }
                _ => {
                    let _ = events2.send(NetEvent::FileFailed {
                        id: entry2.meta.id.clone(),
                        name: entry2.meta.name.clone(),
                        message: "hash check failed".into(),
                    });
                }
            }
        });
    }
}

/// Send an accepted file over parallel streams.
fn spawn_file_sender(
    conn: iroh::endpoint::Connection,
    path: PathBuf,
    meta: FileMeta,
    events: EventTx,
) {
    tokio::spawn(async move {
        let streams = (meta.size / STREAM_MIN_BYTES).clamp(1, MAX_STREAMS);
        let range = meta.size.div_ceil(streams);
        let sent = Arc::new(AtomicU64::new(0));
        let last_emit = Arc::new(Mutex::new(Instant::now()));
        let mut tasks = Vec::new();
        for i in 0..streams {
            let offset = i * range;
            if offset >= meta.size && meta.size > 0 {
                break;
            }
            let len = range.min(meta.size.saturating_sub(offset));
            let conn = conn.clone();
            let path = path.clone();
            let meta = meta.clone();
            let events = events.clone();
            let sent = sent.clone();
            let last_emit = last_emit.clone();
            tasks.push(tokio::spawn(async move {
                let (mut send, _recv) = conn.open_bi().await.context("open file stream")?;
                write_frame(
                    &mut send,
                    &Frame::FileChunk {
                        id: meta.id.clone(),
                        offset,
                        len,
                    },
                )
                .await?;
                let mut file = tokio::fs::File::open(&path).await?;
                file.seek(std::io::SeekFrom::Start(offset)).await?;
                let mut remaining = len;
                let mut buf = vec![0u8; IO_CHUNK];
                while remaining > 0 {
                    let want = remaining.min(IO_CHUNK as u64) as usize;
                    file.read_exact(&mut buf[..want]).await?;
                    send.write_all(&buf[..want]).await?;
                    remaining -= want as u64;
                    let done = sent.fetch_add(want as u64, Ordering::Relaxed) + want as u64;
                    let mut last = last_emit.lock().unwrap();
                    if last.elapsed() >= Duration::from_millis(100) {
                        *last = Instant::now();
                        let _ = events.send(NetEvent::FileProgress {
                            id: meta.id.clone(),
                            name: meta.name.clone(),
                            done,
                            total: meta.size,
                            outgoing: true,
                        });
                    }
                }
                send.finish().context("finish file stream")?;
                // Wait until the receiver has consumed the stream so
                // closing the connection cannot truncate it.
                let _ = send.stopped().await;
                Ok::<(), anyhow::Error>(())
            }));
        }
        let mut failure: Option<String> = None;
        for task in tasks {
            match task.await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => failure = Some(format!("{e:#}")),
                Err(e) => failure = Some(format!("{e}")),
            }
        }
        match failure {
            None => {
                let _ = events.send(NetEvent::FileProgress {
                    id: meta.id.clone(),
                    name: meta.name.clone(),
                    done: meta.size,
                    total: meta.size,
                    outgoing: true,
                });
                let _ = events.send(NetEvent::FileDone {
                    id: meta.id,
                    name: meta.name,
                    path: None,
                    outgoing: true,
                });
            }
            Some(message) => {
                let _ = events.send(NetEvent::FileFailed {
                    id: meta.id,
                    name: meta.name,
                    message,
                });
            }
        }
    });
}

/// Run one established session until either side ends it or the
/// connection drops. A reader task owns the control receive half so
/// a cancelled `select!` branch can never desync the frame stream;
/// a second task accepts file data streams.
#[allow(clippy::too_many_arguments)]
async fn run_session(
    conn: iroh::endpoint::Connection,
    mut send: iroh::endpoint::SendStream,
    mut recv: iroh::endpoint::RecvStream,
    cmd_rx: &mut CmdRx,
    events: &EventTx,
    opts: &NetOpts,
) -> SessionEnd {
    let (frame_tx, mut frame_rx) = mpsc::unbounded_channel::<Result<Frame>>();
    let reader = tokio::spawn(async move {
        loop {
            let frame = read_frame(&mut recv).await;
            let last = frame.is_err();
            if frame_tx.send(frame).is_err() || last {
                break;
            }
        }
    });

    let receiving: ReceivingMap = Arc::new(Mutex::new(HashMap::new()));
    let accept_task = {
        let conn = conn.clone();
        let receiving = receiving.clone();
        let events = events.clone();
        tokio::spawn(async move {
            while let Ok((send, recv)) = conn.accept_bi().await {
                tokio::spawn(handle_file_stream(
                    send,
                    recv,
                    receiving.clone(),
                    events.clone(),
                ));
            }
        })
    };

    // Hashing a file to offer happens off-loop; results come back here.
    let (offer_tx, mut offer_rx) = mpsc::unbounded_channel::<Result<(PathBuf, FileMeta), String>>();
    let mut outgoing: HashMap<String, (PathBuf, FileMeta)> = HashMap::new();
    let mut incoming_offers: HashMap<String, FileMeta> = HashMap::new();

    let end = loop {
        tokio::select! {
            cmd = cmd_rx.recv() => {
                match cmd {
                    Some(NetCmd::Chat(text)) => {
                        if let Err(e) = write_frame(&mut send, &Frame::Chat { text }).await {
                            break SessionEnd::Left(format!("send failed: {e:#}"));
                        }
                    }
                    Some(NetCmd::History(messages)) => {
                        if let Err(e) = write_frame(&mut send, &Frame::History { messages }).await {
                            break SessionEnd::Left(format!("send failed: {e:#}"));
                        }
                    }
                    Some(NetCmd::SendFile(path)) => {
                        let offer_tx = offer_tx.clone();
                        tokio::task::spawn_blocking(move || {
                            let result = (|| -> Result<(PathBuf, FileMeta)> {
                                let meta = std::fs::metadata(&path)
                                    .with_context(|| format!("cannot read {}", path.display()))?;
                                if !meta.is_file() {
                                    bail!("{} is not a file", path.display());
                                }
                                let name = path
                                    .file_name()
                                    .map(|s| s.to_string_lossy().into_owned())
                                    .unwrap_or_else(|| "file".into());
                                let hash = hash_file(&path)?;
                                Ok((path.clone(), FileMeta {
                                    id: random_hex(8),
                                    name,
                                    size: meta.len(),
                                    hash,
                                }))
                            })()
                            .map_err(|e| format!("{e:#}"));
                            let _ = offer_tx.send(result);
                        });
                    }
                    Some(NetCmd::FileDecision { id, accept }) => {
                        if let Some(meta) = incoming_offers.remove(&id) {
                            if accept {
                                match prepare_receiving(&meta, &opts.save_dir).await {
                                    Ok(entry) => {
                                        let empty = meta.size == 0;
                                        receiving.lock().unwrap().insert(id.clone(), entry);
                                        if let Err(e) = write_frame(&mut send, &Frame::FileAccept { id: id.clone() }).await {
                                            break SessionEnd::Left(format!("send failed: {e:#}"));
                                        }
                                        if empty {
                                            // No streams will come; finish now.
                                            let entry = {
                                                receiving.lock().unwrap().remove(&id)
                                            };
                                            if let Some(entry) = entry {
                                                let _ = tokio::fs::rename(&entry.part_path, &entry.final_path).await;
                                                let _ = events.send(NetEvent::FileDone {
                                                    id: meta.id.clone(),
                                                    name: meta.name.clone(),
                                                    path: Some(entry.final_path.clone()),
                                                    outgoing: false,
                                                });
                                            }
                                        }
                                    }
                                    Err(e) => {
                                        let _ = events.send(NetEvent::FileFailed {
                                            id: meta.id.clone(),
                                            name: meta.name.clone(),
                                            message: format!("cannot create save folder: {e:#}"),
                                        });
                                        let _ = write_frame(&mut send, &Frame::FileReject { id }).await;
                                    }
                                }
                            } else {
                                let _ = write_frame(&mut send, &Frame::FileReject { id }).await;
                            }
                        }
                    }
                    Some(NetCmd::End) | None => {
                        let _ = write_frame(&mut send, &Frame::End).await;
                        // Finish + wait for the peer to consume the
                        // stream, otherwise closing the endpoint can
                        // truncate the End frame before it is read.
                        let _ = send.finish();
                        let _ = tokio::time::timeout(
                            Duration::from_secs(2),
                            send.stopped(),
                        )
                        .await;
                        break SessionEnd::EndedByMe;
                    }
                }
            }
            offer = offer_rx.recv() => {
                match offer {
                    Some(Ok((path, meta))) => {
                        let frame = Frame::FileOffer {
                            id: meta.id.clone(),
                            name: meta.name.clone(),
                            size: meta.size,
                            hash: meta.hash.clone(),
                        };
                        outgoing.insert(meta.id.clone(), (path, meta.clone()));
                        match write_frame(&mut send, &frame).await {
                            Ok(()) => {
                                let _ = events.send(NetEvent::FileOfferSent(meta));
                            }
                            Err(e) => break SessionEnd::Left(format!("send failed: {e:#}")),
                        }
                    }
                    Some(Err(message)) => {
                        let _ = events.send(NetEvent::FileFailed {
                            id: String::new(),
                            name: String::new(),
                            message,
                        });
                    }
                    None => {}
                }
            }
            frame = frame_rx.recv() => {
                match frame {
                    Some(Ok(Frame::Chat { text })) => {
                        let _ = events.send(NetEvent::Chat { text });
                    }
                    Some(Ok(Frame::History { messages })) => {
                        let _ = events.send(NetEvent::History(messages));
                    }
                    Some(Ok(Frame::FileOffer { id, name, size, hash })) => {
                        let meta = FileMeta { id, name: sanitize_file_name(&name), size, hash };
                        incoming_offers.insert(meta.id.clone(), meta.clone());
                        let _ = events.send(NetEvent::FileOffer(meta));
                    }
                    Some(Ok(Frame::FileAccept { id })) => {
                        if let Some((path, meta)) = outgoing.remove(&id) {
                            spawn_file_sender(conn.clone(), path, meta, events.clone());
                        }
                    }
                    Some(Ok(Frame::FileReject { id })) => {
                        if let Some((_, meta)) = outgoing.remove(&id) {
                            let _ = events.send(NetEvent::FileFailed {
                                id: meta.id,
                                name: meta.name,
                                message: "peer declined the file".into(),
                            });
                        }
                    }
                    Some(Ok(Frame::End)) => break SessionEnd::EndedByPeer,
                    Some(Ok(_)) => { /* handshake frames after welcome: ignore */ }
                    Some(Err(e)) => break SessionEnd::Left(format!("{e:#}")),
                    None => break SessionEnd::Left("connection closed".into()),
                }
            }
        }
    };
    reader.abort();
    accept_task.abort();
    end
}

async fn prepare_receiving(meta: &FileMeta, save_dir: &Path) -> Result<Arc<Receiving>> {
    tokio::fs::create_dir_all(save_dir)
        .await
        .with_context(|| format!("create {}", save_dir.display()))?;
    let final_path = unique_path(save_dir, &meta.name);
    let part_path = {
        let mut s = final_path.clone().into_os_string();
        s.push(".part");
        PathBuf::from(s)
    };
    let file = tokio::fs::File::create(&part_path).await?;
    file.set_len(meta.size).await?;
    drop(file);
    Ok(Arc::new(Receiving {
        meta: meta.clone(),
        part_path,
        final_path,
        received: AtomicU64::new(0),
        finished: AtomicBool::new(false),
        last_emit: Mutex::new(Instant::now()),
    }))
}

pub fn spawn_host(
    name: String,
    room: String,
    opts: NetOpts,
    events: EventTx,
    mut cmd_rx: CmdRx,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let endpoint = match bind_endpoint(&opts).await {
            Ok(ep) => ep,
            Err(e) => {
                let _ = events.send(NetEvent::Fatal(format!("{e:#}")));
                return;
            }
        };
        let secret = random_hex(32);
        // Add loopback variants so a second instance on the same
        // machine can join even when the LAN address hairpins badly.
        let mut addr = endpoint.addr();
        let ports: Vec<u16> = addr.ip_addrs().map(|a| a.port()).collect();
        for port in ports {
            addr = addr.with_ip_addr(std::net::SocketAddr::from(([127, 0, 0, 1], port)));
            addr = addr.with_ip_addr(std::net::SocketAddr::from((
                std::net::Ipv6Addr::LOCALHOST,
                port,
            )));
        }
        let invite = Invite {
            v: 1,
            room: room.clone(),
            host: name.clone(),
            addr,
            secret: secret.clone(),
        };
        match invite.encode() {
            Ok(code) => {
                let _ = events.send(NetEvent::InviteReady(code));
            }
            Err(e) => {
                let _ = events.send(NetEvent::Fatal(format!("invite: {e:#}")));
                return;
            }
        }
        let _ = events.send(NetEvent::Status("WAITING FOR PEER".into()));

        loop {
            // Wait for a guest, but stay responsive to /end while waiting.
            let incoming = tokio::select! {
                inc = endpoint.accept() => match inc {
                    Some(inc) => inc,
                    None => return,
                },
                cmd = cmd_rx.recv() => {
                    if matches!(cmd, Some(NetCmd::End) | None) {
                        endpoint.close().await;
                        return;
                    }
                    continue;
                }
            };
            let conn = match incoming.await {
                Ok(conn) => conn,
                Err(_) => continue,
            };
            let (mut send, mut recv) = match conn.accept_bi().await {
                Ok(pair) => pair,
                Err(_) => continue,
            };

            // Handshake: knock -> challenge -> proof -> welcome/reject.
            match tokio::time::timeout(Duration::from_secs(15), read_frame(&mut recv)).await {
                Ok(Ok(Frame::Knock)) => {}
                _ => continue,
            }
            let nonce = random_hex(16);
            if write_frame(
                &mut send,
                &Frame::Challenge {
                    nonce: nonce.clone(),
                },
            )
            .await
            .is_err()
            {
                continue;
            }
            let guest_name =
                match tokio::time::timeout(Duration::from_secs(15), read_frame(&mut recv)).await {
                    Ok(Ok(Frame::Hello { name: g, proof: p }))
                        if verify_proof(&secret, &nonce, &p) =>
                    {
                        sanitize_name(&g)
                    }
                    _ => {
                        let _ = write_frame(
                            &mut send,
                            &Frame::Reject {
                                reason: "bad invite secret".into(),
                            },
                        )
                        .await;
                        conn.close(1u32.into(), b"reject");
                        continue;
                    }
                };
            if write_frame(
                &mut send,
                &Frame::Welcome {
                    name: name.clone(),
                    room: room.clone(),
                },
            )
            .await
            .is_err()
            {
                continue;
            }
            let _ = events.send(NetEvent::PeerJoined { name: guest_name });

            match run_session(conn, send, recv, &mut cmd_rx, &events, &opts).await {
                SessionEnd::EndedByPeer => {
                    let _ = events.send(NetEvent::PeerEnded);
                    endpoint.close().await;
                    return;
                }
                SessionEnd::EndedByMe => {
                    endpoint.close().await;
                    return;
                }
                SessionEnd::Left(why) => {
                    let _ = events.send(NetEvent::PeerLeft(why));
                    let _ = events.send(NetEvent::Status("WAITING FOR PEER".into()));
                    // Invite stays valid: the guest can rejoin.
                    continue;
                }
            }
        }
    })
}

pub fn spawn_join(
    code: String,
    name: String,
    opts: NetOpts,
    events: EventTx,
    mut cmd_rx: CmdRx,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let invite = match Invite::decode(&code) {
            Ok(inv) => inv,
            Err(e) => {
                let _ = events.send(NetEvent::Fatal(format!("{e:#}")));
                return;
            }
        };
        let _ = events.send(NetEvent::Status(format!("CONNECTING TO {} …", invite.room)));
        let endpoint = match bind_endpoint(&opts).await {
            Ok(ep) => ep,
            Err(e) => {
                let _ = events.send(NetEvent::Fatal(format!("{e:#}")));
                return;
            }
        };
        let conn = match tokio::time::timeout(
            Duration::from_secs(30),
            endpoint.connect(invite.addr.clone(), ALPN),
        )
        .await
        {
            Ok(Ok(conn)) => conn,
            Ok(Err(e)) => {
                let _ = events.send(NetEvent::Fatal(format!("connect: {e:#}")));
                return;
            }
            Err(_) => {
                let _ = events.send(NetEvent::Fatal(
                    "connect timed out — is the host still waiting?".into(),
                ));
                return;
            }
        };
        let (mut send, mut recv) = match conn.open_bi().await {
            Ok(pair) => pair,
            Err(e) => {
                let _ = events.send(NetEvent::Fatal(format!("open stream: {e:#}")));
                return;
            }
        };
        if let Err(e) = write_frame(&mut send, &Frame::Knock).await {
            let _ = events.send(NetEvent::Fatal(format!("{e:#}")));
            return;
        }
        let nonce = match read_frame(&mut recv).await {
            Ok(Frame::Challenge { nonce }) => nonce,
            _ => {
                let _ = events.send(NetEvent::Fatal("host sent no challenge".into()));
                return;
            }
        };
        let hello = Frame::Hello {
            name: name.clone(),
            proof: match proof(&invite.secret, &nonce) {
                Ok(p) => p,
                Err(e) => {
                    let _ = events.send(NetEvent::Fatal(format!("{e:#}")));
                    return;
                }
            },
        };
        if let Err(e) = write_frame(&mut send, &hello).await {
            let _ = events.send(NetEvent::Fatal(format!("{e:#}")));
            return;
        }
        match read_frame(&mut recv).await {
            Ok(Frame::Welcome { name: host, .. }) => {
                let _ = events.send(NetEvent::PeerJoined {
                    name: sanitize_name(&host),
                });
            }
            Ok(Frame::Reject { reason }) => {
                let _ = events.send(NetEvent::Fatal(format!("host rejected join: {reason}")));
                return;
            }
            _ => {
                let _ = events.send(NetEvent::Fatal("unexpected host reply".into()));
                return;
            }
        }

        match run_session(conn, send, recv, &mut cmd_rx, &events, &opts).await {
            SessionEnd::EndedByPeer => {
                let _ = events.send(NetEvent::PeerEnded);
            }
            SessionEnd::EndedByMe => {}
            SessionEnd::Left(why) => {
                let _ = events.send(NetEvent::PeerLeft(why));
            }
        }
        endpoint.close().await;
    })
}

/// Offline demo peer: echoes messages back so the UI can be reviewed
/// on a single machine without any network.
pub fn spawn_demo(events: EventTx, mut cmd_rx: CmdRx) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let _ = events.send(NetEvent::Status("DEMO — NO NETWORK".into()));
        tokio::time::sleep(Duration::from_millis(600)).await;
        let _ = events.send(NetEvent::PeerJoined {
            name: "GUEST".into(),
        });
        let _ = events.send(NetEvent::Chat {
            text: "xin chào — đây là peer giả lập để xem UI. Gõ gì đó, mình lặp lại.".into(),
        });
        while let Some(cmd) = cmd_rx.recv().await {
            match cmd {
                NetCmd::Chat(text) => {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    let _ = events.send(NetEvent::Chat {
                        text: format!("nghe rõ: {text}"),
                    });
                }
                NetCmd::SendFile(path) => {
                    let _ = events.send(NetEvent::FileFailed {
                        id: String::new(),
                        name: path
                            .file_name()
                            .map(|s| s.to_string_lossy().into_owned())
                            .unwrap_or_default(),
                        message: "demo mode has no peer to receive files".into(),
                    });
                }
                NetCmd::History(_) | NetCmd::FileDecision { .. } => {}
                NetCmd::End => {
                    let _ = events.send(NetEvent::PeerEnded);
                    return;
                }
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proto::random_room;

    fn test_opts(save_dir: PathBuf) -> NetOpts {
        NetOpts {
            offline: true,
            save_dir,
        }
    }

    async fn next_invite(ev: &mut mpsc::UnboundedReceiver<NetEvent>) -> String {
        loop {
            match tokio::time::timeout(Duration::from_secs(15), ev.recv()).await {
                Ok(Some(NetEvent::InviteReady(code))) => return code,
                Ok(Some(_)) => continue,
                other => panic!("no invite: {other:?}"),
            }
        }
    }

    /// Two endpoints on this machine, direct addresses only:
    /// host publishes an invite, guest joins, chat flows both ways,
    /// a 9 MiB file crosses over parallel streams into the guest's
    /// received-files folder byte-identical, and /end from the
    /// guest ends the host session too.
    /// Needs real UDP (direct) or relay reachability. The Muse VM
    /// blocks both, so this is ignored there; run on a real machine:
    /// `cargo test -- --ignored`
    #[tokio::test]
    #[ignore = "needs UDP/relay reachability; run on a real machine"]
    async fn host_guest_chat_and_file_over_iroh() {
        let tmp = std::env::temp_dir().join(format!("tw-test-{}", random_hex(6)));
        let host_dir = tmp.join("host").join("received-files");
        let guest_dir = tmp.join("guest").join("received-files");
        std::fs::create_dir_all(&host_dir).unwrap();
        std::fs::create_dir_all(&guest_dir).unwrap();

        let (host_ev_tx, mut host_ev) = mpsc::unbounded_channel();
        let (host_cmd_tx, host_cmd_rx) = mpsc::unbounded_channel();
        let host = spawn_host(
            "HOST".into(),
            random_room(),
            test_opts(host_dir),
            host_ev_tx,
            host_cmd_rx,
        );
        let code = next_invite(&mut host_ev).await;

        let (guest_ev_tx, mut guest_ev) = mpsc::unbounded_channel();
        let (guest_cmd_tx, guest_cmd_rx) = mpsc::unbounded_channel();
        let guest = spawn_join(
            code,
            "GUEST".into(),
            test_opts(guest_dir.clone()),
            guest_ev_tx,
            guest_cmd_rx,
        );

        let mut host_joined = false;
        let mut guest_joined = false;
        for _ in 0..40 {
            if host_joined && guest_joined {
                break;
            }
            tokio::select! {
                ev = host_ev.recv() => {
                    if let Some(NetEvent::PeerJoined { name }) = ev {
                        assert_eq!(name, "GUEST");
                        host_joined = true;
                    }
                }
                ev = guest_ev.recv() => {
                    if let Some(NetEvent::PeerJoined { name }) = ev {
                        assert_eq!(name, "HOST");
                        guest_joined = true;
                    }
                }
                _ = tokio::time::sleep(Duration::from_secs(15)) => panic!("join timed out"),
            }
        }
        assert!(host_joined && guest_joined);

        guest_cmd_tx.send(NetCmd::Chat("chào host".into())).unwrap();
        host_cmd_tx.send(NetCmd::Chat("chào guest".into())).unwrap();

        let mut host_got = false;
        let mut guest_got = false;
        for _ in 0..40 {
            if host_got && guest_got {
                break;
            }
            tokio::select! {
                ev = host_ev.recv() => {
                    if let Some(NetEvent::Chat { text }) = ev {
                        assert_eq!(text, "chào host");
                        host_got = true;
                    }
                }
                ev = guest_ev.recv() => {
                    if let Some(NetEvent::Chat { text }) = ev {
                        assert_eq!(text, "chào guest");
                        guest_got = true;
                    }
                }
                _ = tokio::time::sleep(Duration::from_secs(15)) => panic!("chat timed out"),
            }
        }
        assert!(host_got && guest_got);

        // 9 MiB patterned file host -> guest (2 parallel streams).
        let src = tmp.join("payload.bin");
        let data: Vec<u8> = (0..9 * 1024 * 1024u32)
            .map(|i| (i.wrapping_mul(2654435761) >> 24) as u8)
            .collect();
        std::fs::write(&src, &data).unwrap();
        host_cmd_tx.send(NetCmd::SendFile(src)).unwrap();

        let saved = tokio::time::timeout(Duration::from_secs(30), async {
            loop {
                match guest_ev.recv().await {
                    Some(NetEvent::FileOffer(meta)) => {
                        assert_eq!(meta.name, "payload.bin");
                        assert_eq!(meta.size, data.len() as u64);
                        guest_cmd_tx
                            .send(NetCmd::FileDecision {
                                id: meta.id,
                                accept: true,
                            })
                            .unwrap();
                    }
                    Some(NetEvent::FileDone { path, .. }) => break path.unwrap(),
                    Some(NetEvent::FileFailed { message, .. }) => {
                        panic!("file failed: {message}")
                    }
                    Some(_) => continue,
                    None => panic!("guest events closed"),
                }
            }
        })
        .await
        .expect("file transfer timed out");
        assert_eq!(saved, guest_dir.join("payload.bin"));
        assert_eq!(std::fs::read(&saved).unwrap(), data);

        guest_cmd_tx.send(NetCmd::End).unwrap();
        let ended = tokio::time::timeout(Duration::from_secs(15), async {
            loop {
                if let Some(NetEvent::PeerEnded) = host_ev.recv().await {
                    break;
                }
            }
        })
        .await;
        assert!(ended.is_ok(), "host did not observe peer end");
        host.await.unwrap();
        guest.await.unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
