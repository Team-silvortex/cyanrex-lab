//! A single bounded document note, never a command, remote group selector or URL.
use super::{digest, rules, Error, EventId, Result, Scope};
use data_encoding::HEXLOWER;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

const MAX: usize = 24 * 1024;

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Notice {
    pub round: EventId,
    pub message: EventId,
    pub digest: String,
    pub bytes: u32,
}

impl Notice {
    pub fn new(message: EventId, text: &str) -> Self {
        Self {
            round: super::fresh(),
            message,
            digest: digest(text.as_bytes()),
            bytes: text.len() as u32,
        }
    }
    pub fn valid(&self) -> bool {
        (1..=4096).contains(&self.bytes)
            && self.digest.len() == 64
            && HEXLOWER.decode(self.digest.as_bytes()).is_ok()
    }
    pub fn matches(&self, text: &str) -> bool {
        text.len() == self.bytes as usize
            && !text.trim().is_empty()
            && rules::text_valid(text)
            && self.digest == digest(text.as_bytes())
    }
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Frame {
    Hello {
        scope: Scope,
    },
    Offer {
        note: Notice,
    },
    Lookup {
        note: Notice,
    },
    Allow {
        round: EventId,
    },
    Decline {
        round: EventId,
    },
    Recheck {
        round: EventId,
    },
    Permit {
        round: EventId,
    },
    Text {
        round: EventId,
        text: String,
    },
    Receipt {
        note: Notice,
        operation: Option<EventId>,
    },
}

pub(super) async fn read<R: AsyncRead + Unpin>(r: &mut R) -> Result<Frame> {
    let mut header = [0; 4];
    header[0] = r.read_u8().await.map_err(|_| Error::Unavailable)?;
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        r.read_exact(&mut header[1..])
            .await
            .map_err(|_| Error::Unavailable)?;
        let size = u32::from_be_bytes(header) as usize;
        if !(1..=MAX).contains(&size) {
            return Err(Error::Invalid);
        }
        let mut bytes = vec![0; size];
        r.read_exact(&mut bytes)
            .await
            .map_err(|_| Error::Unavailable)?;
        let frame: Frame = serde_json::from_slice(&bytes).map_err(|_| Error::Invalid)?;
        if serde_json::to_vec(&frame).map_err(|_| Error::Invalid)? != bytes {
            return Err(Error::Invalid);
        }
        Ok(frame)
    })
    .await
    .map_err(|_| Error::Unavailable)?
}

pub(super) async fn write<W: AsyncWrite + Unpin>(w: &mut W, frame: Frame) -> Result<()> {
    let bytes = serde_json::to_vec(&frame).map_err(|_| Error::Invalid)?;
    if bytes.len() > MAX {
        return Err(Error::Invalid);
    }
    w.write_u32(bytes.len() as u32)
        .await
        .map_err(|_| Error::Unavailable)?;
    w.write_all(&bytes).await.map_err(|_| Error::Unavailable)?;
    w.flush().await.map_err(|_| Error::Unavailable)
}
