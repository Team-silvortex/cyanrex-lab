//! Fixed fields, network byte order, one TLS close per direction. The two
//! counts determine the exact required row count, with no peer-chosen limit.
use super::{Delivery, Interrupted, Message, Result, UtcTimestamp, Uuid, MAX_THREAD_MESSAGES};
use crate::services::review_delegation_store::{
    valid_thread_text, MessagePage, MAX_TEXT_BYTES, MESSAGE_PAGE_SIZE,
};
use tokio::io::{AsyncRead, AsyncReadExt};
use zeroize::Zeroizing;

const ROW_HEADER: usize = 4 + 16 + 1 + 8 + 4 + 2;
const CAP: usize = 8 + MESSAGE_PAGE_SIZE as usize * (ROW_HEADER + MAX_TEXT_BYTES);

fn count(after: u32, total: u32) -> Result<usize> {
    if after > total || total > MAX_THREAD_MESSAGES {
        return Err(Interrupted);
    }
    Ok((total - after).min(MESSAGE_PAGE_SIZE) as usize)
}

pub(super) fn encode(after: u32, page: MessagePage) -> Result<Zeroizing<Vec<u8>>> {
    if count(after, page.total)? != page.messages.len() {
        return Err(Interrupted);
    }
    let mut buffer = Zeroizing::new(Vec::with_capacity(CAP));
    buffer.extend(after.to_be_bytes());
    buffer.extend(page.total.to_be_bytes());
    for (i, row) in page.messages.into_iter().enumerate() {
        if row.sequence != after + i as u32 + 1
            || row.message_id.is_nil()
            || !valid_thread_text(&row.text)
        {
            return Err(Interrupted);
        }
        buffer.extend(row.sequence.to_be_bytes());
        buffer.extend(row.message_id.as_bytes());
        buffer.push(u8::from(row.own));
        buffer.extend(row.sent_at.unix_seconds().to_be_bytes());
        buffer.extend(row.sent_at.subsec_nanoseconds().to_be_bytes());
        buffer.extend((row.text.len() as u16).to_be_bytes());
        buffer.extend_from_slice(row.text.as_bytes());
    }
    Ok(buffer)
}

pub(super) async fn end(reader: &mut (impl AsyncRead + Unpin)) -> Result<()> {
    match reader.read(&mut [0u8; 1]).await {
        Ok(0) => Ok(()),
        _ => Err(Interrupted),
    }
}

pub(super) async fn read(
    reader: &mut (impl AsyncRead + Unpin),
    seen: &[Uuid],
    previous_total: u32,
) -> Result<Delivery> {
    let after = reader.read_u32().await.map_err(|_| Interrupted)?;
    let total = reader.read_u32().await.map_err(|_| Interrupted)?;
    if after as usize != seen.len() || total < previous_total {
        return Err(Interrupted);
    }
    let n = count(after, total)?;
    let mut messages = Vec::with_capacity(n);
    for i in 0..n {
        let sequence = reader.read_u32().await.map_err(|_| Interrupted)?;
        let message_id = Uuid::from_u128(reader.read_u128().await.map_err(|_| Interrupted)?);
        if sequence != after + i as u32 + 1
            || message_id.is_nil()
            || seen.contains(&message_id)
            || messages
                .iter()
                .any(|row: &Message| row.message_id == message_id)
        {
            return Err(Interrupted);
        }
        let own = match reader.read_u8().await {
            Ok(0) => false,
            Ok(1) => true,
            _ => return Err(Interrupted),
        };
        let seconds = reader.read_i64().await.map_err(|_| Interrupted)?;
        let nanos = reader.read_u32().await.map_err(|_| Interrupted)?;
        let sent_at = UtcTimestamp::from_unix_parts(seconds, nanos).ok_or(Interrupted)?;
        let size = reader.read_u16().await.map_err(|_| Interrupted)? as usize;
        if !(1..=MAX_TEXT_BYTES).contains(&size) {
            return Err(Interrupted);
        }
        let mut bytes = vec![0; size];
        reader
            .read_exact(&mut bytes)
            .await
            .map_err(|_| Interrupted)?;
        let text = String::from_utf8(bytes).map_err(|_| Interrupted)?;
        if !valid_thread_text(&text) {
            return Err(Interrupted);
        }
        messages.push(Message {
            sequence,
            message_id,
            own,
            sent_at,
            text,
        });
    }
    end(reader).await?;
    Ok(Delivery { messages, total })
}

#[cfg(test)]
#[path = "wire_tests.rs"]
mod tests;
