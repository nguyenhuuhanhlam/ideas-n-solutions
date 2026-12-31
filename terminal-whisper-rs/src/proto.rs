//! Wire protocol + invite codes for TERMINAL WHISPER (Rust edition).
//!
//! Transport is iroh (QUIC, hole-punching, encrypted relay fallback).
//! On top of one bidirectional stream we exchange length-prefixed JSON
//! frames. The invite code carries the host's `EndpointAddr` plus a
//! room secret; the guest proves possession of the secret with a keyed
//! BLAKE3 hash of a host nonce, so the secret itself never crosses
//! the wire and knowing the endpoint id alone is not enough to join.

use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use iroh::EndpointAddr;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

pub const ALPN: &[u8] = b"terminal-whisper/1";
const MAX_FRAME: usize = 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryMsg {
    pub from_host: bool,
    pub name: String,
    pub text: String,
    pub time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum Frame {
    /// Guest writes this first: a QUIC stream only becomes visible
    /// to the peer once data flows on it.
    Knock,
    Challenge {
        nonce: String,
    },
    Hello {
        name: String,
        proof: String,
    },
    Welcome {
        name: String,
        room: String,
    },
    Reject {
        reason: String,
    },
    History {
        messages: Vec<HistoryMsg>,
    },
    Chat {
        text: String,
    },
    /// Sender offers a file; receiver must accept before any bytes flow.
    FileOffer {
        id: String,
        name: String,
        size: u64,
        /// Hex BLAKE3 of the whole file (mmap + rayon on both sides).
        hash: String,
    },
    FileAccept {
        id: String,
    },
    FileReject {
        id: String,
    },
    /// Header frame on a dedicated data stream, followed by `len`
    /// raw bytes for the file range starting at `offset`.
    FileChunk {
        id: String,
        offset: u64,
        len: u64,
    },
    End,
}

pub async fn write_frame<W: AsyncWrite + Unpin>(w: &mut W, frame: &Frame) -> Result<()> {
    let body = serde_json::to_vec(frame)?;
    if body.len() > MAX_FRAME {
        bail!("frame too large");
    }
    w.write_u32(body.len() as u32).await?;
    w.write_all(&body).await?;
    w.flush().await?;
    Ok(())
}

pub async fn read_frame<R: AsyncRead + Unpin>(r: &mut R) -> Result<Frame> {
    let len = r.read_u32().await.context("read frame header")? as usize;
    if len == 0 || len > MAX_FRAME {
        bail!("invalid frame length {len}");
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf).await.context("read frame body")?;
    Ok(serde_json::from_slice(&buf).context("decode frame")?)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Invite {
    pub v: u32,
    pub room: String,
    pub host: String,
    pub addr: EndpointAddr,
    /// Hex-encoded 32-byte room secret.
    pub secret: String,
}

impl Invite {
    pub fn encode(&self) -> Result<String> {
        let json = serde_json::to_vec(self)?;
        Ok(format!("tw1.{}", URL_SAFE_NO_PAD.encode(json)))
    }

    pub fn decode(code: &str) -> Result<Self> {
        let body = code
            .trim()
            .strip_prefix("tw1.")
            .context("invite code must start with tw1.")?;
        let json = URL_SAFE_NO_PAD
            .decode(body)
            .context("invite code is not valid base64url")?;
        let invite: Invite = serde_json::from_slice(&json).context("invite code payload")?;
        if invite.v != 1 {
            bail!("unsupported invite version {}", invite.v);
        }
        Ok(invite)
    }
}

pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::rng().fill_bytes(&mut buf);
    hex(&buf)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Result<Vec<u8>> {
    if s.len() % 2 != 0 {
        bail!("odd hex length");
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).context("bad hex"))
        .collect()
}

/// Proof that the guest holds the room secret, bound to the host nonce.
pub fn proof(secret_hex: &str, nonce_hex: &str) -> Result<String> {
    let secret = unhex(secret_hex)?;
    let nonce = unhex(nonce_hex)?;
    let key = blake3::hash(&secret);
    Ok(hex(blake3::keyed_hash(key.as_bytes(), &nonce).as_bytes()))
}

pub fn verify_proof(secret_hex: &str, nonce_hex: &str, given: &str) -> bool {
    match proof(secret_hex, nonce_hex) {
        Ok(expected) => {
            // Constant-time-ish compare; lengths are fixed hex digests.
            expected.len() == given.len()
                && expected
                    .bytes()
                    .zip(given.bytes())
                    .fold(0u8, |acc, (a, b)| acc | (a ^ b))
                    == 0
        }
        Err(_) => false,
    }
}

const ROOM_A: &[&str] = &[
    "phosphor", "amber", "static", "velvet", "midnight", "copper", "silent", "electric",
];
const ROOM_B: &[&str] = &[
    "fox", "owl", "signal", "harbor", "circuit", "meadow", "comet", "willow",
];

pub fn random_room() -> String {
    let mut rng = rand::rng();
    let a = ROOM_A[(rng.next_u32() as usize) % ROOM_A.len()];
    let b = ROOM_B[(rng.next_u32() as usize) % ROOM_B.len()];
    format!("{a}-{b}-{:04}", rng.next_u32() % 10000)
}

pub fn sanitize_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(24)
        .collect::<String>()
        .trim()
        .to_string();
    if cleaned.is_empty() {
        "PEER".to_string()
    } else {
        cleaned
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::{EndpointAddr, SecretKey};

    #[test]
    fn invite_roundtrip() {
        let id = SecretKey::generate().public();
        let invite = Invite {
            v: 1,
            room: "phosphor-fox-7319".into(),
            host: "HOST".into(),
            addr: EndpointAddr::new(id),
            secret: random_hex(32),
        };
        let code = invite.encode().unwrap();
        assert!(code.starts_with("tw1."));
        let back = Invite::decode(&code).unwrap();
        assert_eq!(back.room, invite.room);
        assert_eq!(back.addr.id, id);
        assert_eq!(back.secret, invite.secret);
    }

    #[test]
    fn proof_verifies_and_rejects() {
        let secret = random_hex(32);
        let nonce = random_hex(16);
        let p = proof(&secret, &nonce).unwrap();
        assert!(verify_proof(&secret, &nonce, &p));
        assert!(!verify_proof(&secret, &random_hex(16), &p));
        assert!(!verify_proof(&random_hex(32), &nonce, &p));
    }

    #[tokio::test]
    async fn frame_codec_roundtrip() {
        let (mut a, mut b) = tokio::io::duplex(4096);
        write_frame(
            &mut a,
            &Frame::Chat {
                text: "xin chào".into(),
            },
        )
        .await
        .unwrap();
        match read_frame(&mut b).await.unwrap() {
            Frame::Chat { text } => assert_eq!(text, "xin chào"),
            other => panic!("unexpected frame {other:?}"),
        }
    }
}
