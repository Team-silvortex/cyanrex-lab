//! Two-party, append-only text on an existing authorized Session grant. The
//! caller holds the ledger writer fence for both sends and acknowledgements.
use super::{records::invalid, thread_tables::ThreadTable, *};
use sha2::{Digest, Sha256};
use ReviewDelegationStoreError::{Conflict, InvalidInput, QuotaExceeded, UnsupportedSchema};

pub(crate) const MAX_THREAD_MESSAGES: u32 = 100;
pub(crate) const PAGE_SIZE: u32 = 20;
pub(crate) const MAX_BYTES: usize = 2000;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct ThreadMessageTables {
    pub messages: u32,
    pub receipts: u32,
}

#[derive(PartialEq, Eq)]
pub(crate) struct ThreadMessage {
    pub sequence: u32,
    pub message_id: Uuid,
    pub own: bool,
    pub text: String,
    pub sent_at: UtcTimestamp,
    pub unread: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum MessageWindow {
    Latest,
    Before(u32),
    After(u32),
}

#[derive(Default)]
pub(crate) struct MessagePage {
    pub messages: Vec<ThreadMessage>,
    pub total: u32,
    pub read_through: u32,
    pub first_unread: Option<u32>,
}

impl MessagePage {
    // Called in sequence order for every checked row, including off-page rows.
    fn observe(&mut self, sequence: u32, own: bool) -> bool {
        let unread = !own && sequence > self.read_through;
        if unread {
            self.first_unread.get_or_insert(sequence);
        }
        unread
    }
}

// Only Latest needs a lower bound derived from the message query's snapshot.
struct BodySelection {
    after: Option<u32>,
    through: u32,
    cursor: u32,
}

impl BodySelection {
    const ALL: Self = Self {
        after: Some(0),
        through: MAX_THREAD_MESSAGES,
        cursor: 0,
    };
    const NONE: Self = Self {
        through: 0,
        ..Self::ALL
    };

    fn check_cursor(&self, total: u32) -> Result<()> {
        if self.cursor > total {
            return Err(Conflict);
        }
        Ok(())
    }

    fn includes(&self, sequence: u32, total: u32) -> bool {
        let after = self
            .after
            .unwrap_or_else(|| total.saturating_sub(PAGE_SIZE));
        self.cursor <= total && sequence > after && sequence <= self.through
    }
}

impl MessageWindow {
    fn selection(self) -> Result<BodySelection> {
        match self {
            Self::Latest => Ok(BodySelection {
                after: None,
                ..BodySelection::ALL
            }),
            Self::Before(cursor @ 2..=MAX_THREAD_MESSAGES) => Ok(BodySelection {
                after: Some((cursor - 1).saturating_sub(PAGE_SIZE)),
                through: cursor - 1,
                cursor,
            }),
            Self::After(cursor @ 0..=MAX_THREAD_MESSAGES) => Ok(BodySelection {
                after: Some(cursor),
                through: cursor + PAGE_SIZE,
                cursor,
            }),
            _ => Err(InvalidInput),
        }
    }
}

pub(crate) enum ThreadMessageAction<'a> {
    Read,
    Page(MessageWindow),
    Send { message_id: Uuid, text: &'a str },
    Acknowledge { through: u32 },
}

pub(crate) fn valid_thread_text(text: &str) -> bool {
    text.len() <= MAX_BYTES
        && !text.trim().is_empty()
        && text
            .chars()
            .all(|ch| !ch.is_control() || matches!(ch, '\n' | '\t'))
}

// Retries stay idempotent even when the original send filled the final slot.
fn next_sequence(messages: &[ThreadMessage], id: Uuid, text: &str) -> Result<Option<u32>> {
    if id.is_nil() || !valid_thread_text(text) {
        return Err(InvalidInput);
    }
    if let Some(previous) = messages.iter().find(|m| m.message_id == id) {
        return if previous.own && previous.text == text {
            Ok(None)
        } else {
            Err(Conflict)
        };
    }
    if messages.len() >= MAX_THREAD_MESSAGES as usize {
        return Err(QuotaExceeded);
    }
    Ok(Some(messages.len() as u32 + 1))
}

fn acknowledge(messages: &mut [ThreadMessage], through: u32) -> Result<bool> {
    let incoming = messages
        .iter()
        .find(|m| m.sequence == through && !m.own)
        .ok_or(Conflict)?;
    if !incoming.unread {
        return Ok(false);
    }
    for item in &mut messages[..through as usize] {
        item.unread = false;
    }
    Ok(true)
}

struct Conversation<'a> {
    record: &'a StoredReviewDelegation,
    installation: Uuid,
    actor: [Uuid; 2],
    peer: [Uuid; 2],
    grant_digest: [u8; 32],
}

impl ReviewDelegationStore {
    fn conversation<'a>(
        &self,
        record: &'a StoredReviewDelegation,
        actor: ReviewParticipantRef,
    ) -> Result<Conversation<'a>> {
        self.retained_participants().ok_or(UnsupportedSchema)?;
        let intent = record.intent();
        self.check_intent(intent)?;
        let [installation, _, principal, account] =
            thread_reads::key(self.installation_id, record, actor)?;
        let peer = if actor == intent.owner() {
            intent.reviewer()
        } else {
            intent.owner()
        };
        let encoded = self.encode_intent(record.id(), intent, record.issued_at())?;
        Ok(Conversation {
            record,
            installation,
            actor: [principal, account],
            peer: [
                peer.principal().principal_id.as_uuid(),
                peer.account_id().as_uuid(),
            ],
            grant_digest: Sha256::digest(encoded).into(),
        })
    }

    pub(super) async fn lock_messages(
        &self,
        tx: &mut Tx<'_>,
        tables: ThreadMessageTables,
        writing: bool,
    ) -> Result<()> {
        if tables.messages == tables.receipts {
            return Err(UnsupportedSchema);
        }
        self.lock_thread_table(tx, ThreadTable::Messages, tables.messages, writing)
            .await?;
        self.lock_thread_table(tx, ThreadTable::Receipts, tables.receipts, writing)
            .await
    }

    /// Only fetch body digests for Activity. Never expose the other party's markers.
    pub(crate) async fn thread_text_summary(
        &self,
        tx: &mut Tx<'_>,
        tables: ThreadMessageTables,
        record: &StoredReviewDelegation,
        actor: ReviewParticipantRef,
    ) -> Result<(bool, Option<UtcTimestamp>)> {
        let thread = self.conversation(record, actor)?;
        self.lock_messages(tx, tables, false).await?;
        let (page, latest) = thread.read(tx, BodySelection::NONE).await?;
        Ok((page.first_unread.is_some(), latest))
    }

    /// The Session caller checks current access to the work, both participants
    /// and the validity window again before committing this transaction.
    pub(crate) async fn thread_messages(
        &self,
        tx: &mut Tx<'_>,
        tables: ThreadMessageTables,
        record: &StoredReviewDelegation,
        actor: ReviewParticipantRef,
        action: ThreadMessageAction<'_>,
    ) -> Result<MessagePage> {
        let thread = self.conversation(record, actor)?;
        let (writing, selection) = match action {
            ThreadMessageAction::Page(window) => (false, window.selection()?),
            ThreadMessageAction::Read => (false, BodySelection::ALL),
            _ => (true, BodySelection::ALL),
        };
        self.lock_messages(tx, tables, writing).await?;
        let (mut page, _) = thread.read(tx, selection).await?;
        match action {
            ThreadMessageAction::Read | ThreadMessageAction::Page(_) => return Ok(page),
            ThreadMessageAction::Send { message_id, text } => {
                let Some(sequence) = next_sequence(&page.messages, message_id, text)? else {
                    return Ok(page);
                };
                let sent_at = self.database_now(tx).await?;
                if !thread.valid_time(sent_at) {
                    return Err(Conflict);
                }
                let message = ThreadMessage {
                    sequence,
                    message_id,
                    own: true,
                    text: text.to_owned(),
                    sent_at,
                    unread: false,
                };
                thread.insert(tx, &message).await?;
                page.messages.push(message);
            }
            ThreadMessageAction::Acknowledge { through } => {
                if !acknowledge(&mut page.messages, through)? {
                    return Ok(page);
                }
                thread.mark(tx, through).await?;
            }
        }
        self.lock_messages(tx, tables, true).await?;
        let (observed, _) = thread.read(tx, BodySelection::ALL).await?;
        if observed.messages != page.messages {
            return Err(invalid());
        }
        Ok(observed)
    }
}

impl Conversation<'_> {
    fn valid_time(&self, time: UtcTimestamp) -> bool {
        time >= self.record.issued_at()
            && u64::try_from(time.unix_seconds())
                .is_ok_and(|s| self.record.intent().validity().contains(s))
    }

    // Detect drift, including copying a message to another grant or account.
    // As with the existing review binding, this is a consistency check only.
    fn binding(
        &self,
        sequence: u32,
        id: Uuid,
        sender: [Uuid; 2],
        time: UtcTimestamp,
        digest: &[u8],
    ) -> [u8; 32] {
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.review-thread-message.v1\0");
        hash.update(self.grant_digest);
        hash.update(sequence.to_be_bytes());
        hash.update(id.as_bytes());
        hash.update(sender[0].as_bytes());
        hash.update(sender[1].as_bytes());
        hash.update(time.unix_seconds().to_be_bytes());
        hash.update(digest);
        hash.finalize().into()
    }

    async fn insert(&self, tx: &mut Tx<'_>, message: &ThreadMessage) -> Result<()> {
        let binding = self.binding(
            message.sequence,
            message.message_id,
            self.actor,
            message.sent_at,
            &Sha256::digest(message.text.as_bytes()),
        );
        let result = sqlx::query(
            "INSERT INTO collaboration_review_thread_messages
                (installation_id, delegation_id, sequence, message_id, sender_id,
                 sender_account_id, sent_at, body, binding)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        )
        .bind(self.installation)
        .bind(self.record.id().as_uuid())
        .bind(message.sequence as i32)
        .bind(message.message_id)
        .bind(self.actor[0])
        .bind(self.actor[1])
        .bind(message.sent_at.unix_seconds())
        .bind(message.text.as_bytes())
        .bind(binding.as_slice())
        .execute(&mut **tx)
        .await?;
        confirmed_one(result.rows_affected())
    }

    async fn mark(&self, tx: &mut Tx<'_>, through: u32) -> Result<()> {
        let result = sqlx::query(
            "INSERT INTO collaboration_review_thread_receipts
                (installation_id, delegation_id, actor_id, actor_account_id, through_sequence)
             VALUES ($1,$2,$3,$4,$5)",
        )
        .bind(self.installation)
        .bind(self.record.id().as_uuid())
        .bind(self.actor[0])
        .bind(self.actor[1])
        .bind(through as i32)
        .execute(&mut **tx)
        .await?;
        confirmed_one(result.rows_affected())
    }

    // Read private markers first. Both tables only grow, so every observed
    // marker must point at an incoming message in the following snapshot.
    async fn receipts(&self, tx: &mut Tx<'_>) -> Result<std::collections::BTreeSet<u32>> {
        let rows = sqlx::query(
            "SELECT through_sequence FROM ONLY collaboration_review_thread_receipts
             WHERE installation_id=$1 AND delegation_id=$2 AND actor_id=$3 AND actor_account_id=$4
             ORDER BY through_sequence LIMIT $5",
        )
        .bind(self.installation)
        .bind(self.record.id().as_uuid())
        .bind(self.actor[0])
        .bind(self.actor[1])
        .bind(i64::from(MAX_THREAD_MESSAGES) + 1)
        .fetch_all(&mut **tx)
        .await?;
        let mut receipts = std::collections::BTreeSet::new();
        for row in rows {
            let through: i32 = row.try_get("through_sequence")?;
            if !(1..=MAX_THREAD_MESSAGES as i32).contains(&through)
                || !receipts.insert(through as u32)
            {
                return Err(invalid());
            }
        }
        Ok(receipts)
    }

    async fn read(
        &self,
        tx: &mut Tx<'_>,
        selection: BodySelection,
    ) -> Result<(MessagePage, Option<UtcTimestamp>)> {
        let receipts = self.receipts(tx).await?;
        let through = receipts.last().copied().unwrap_or(0);
        // Validate every binding in one bounded snapshot. Project only the requested
        // bytes and never fetch bodies for a cursor beyond the end of the thread.
        let rows = sqlx::query(
            "SELECT sequence, message_id, sender_id, sender_account_id, sent_at, binding,
                    pg_catalog.sha256(payload) AS digest,
                    CASE WHEN pg_catalog.count(*) OVER () >= $12::integer
                              AND sequence > COALESCE($3::integer, pg_catalog.count(*) OVER () - $10::integer)
                              AND sequence <= $11
                         THEN payload END AS body
             FROM (SELECT sequence, message_id, sender_id, sender_account_id, sent_at,
                          CASE WHEN octet_length(binding)=32 THEN binding END AS binding,
                          CASE WHEN octet_length(body) BETWEEN 1 AND $4
                                    AND ((sender_id=$5 AND sender_account_id=$6)
                                      OR (sender_id=$7 AND sender_account_id=$8))
                               THEN body END AS payload
                   FROM ONLY collaboration_review_thread_messages
                   WHERE installation_id=$1 AND delegation_id=$2
                   ORDER BY sequence LIMIT $9) AS messages
             ORDER BY sequence",
        )
        .bind(self.installation)
        .bind(self.record.id().as_uuid())
        .bind(selection.after.map(|seq| seq as i32))
        .bind(MAX_BYTES as i32)
        .bind(self.actor[0])
        .bind(self.actor[1])
        .bind(self.peer[0])
        .bind(self.peer[1])
        .bind(i64::from(MAX_THREAD_MESSAGES) + 1)
        .bind(PAGE_SIZE as i32)
        .bind(selection.through as i32)
        .bind(selection.cursor as i32)
        .fetch_all(&mut **tx)
        .await?;
        if through as usize > rows.len() || rows.len() > MAX_THREAD_MESSAGES as usize {
            return Err(invalid());
        }
        let mut page = MessagePage {
            total: rows.len() as u32,
            read_through: through,
            ..Default::default()
        };
        let mut latest = None;
        let mut ids = std::collections::HashSet::new();
        for (index, row) in rows.into_iter().enumerate() {
            let sequence = index as u32 + 1;
            let message_id: Uuid = row.try_get("message_id")?;
            let sender = [row.try_get("sender_id")?, row.try_get("sender_account_id")?];
            let own = sender == self.actor;
            let sent_at = records::timestamp(row.try_get("sent_at")?)?;
            let digest = row
                .try_get::<Option<Vec<u8>>, _>("digest")?
                .ok_or_else(invalid)?;
            let binding = row
                .try_get::<Option<Vec<u8>>, _>("binding")?
                .ok_or_else(invalid)?;
            if row.try_get::<i32, _>("sequence")? != sequence as i32
                || message_id.is_nil()
                || !ids.insert(message_id)
                || (!own && sender != self.peer)
                || (own && receipts.contains(&sequence))
                || !self.valid_time(sent_at)
                || self
                    .binding(sequence, message_id, sender, sent_at, &digest)
                    .as_slice()
                    != binding
            {
                return Err(invalid());
            }
            latest = latest.max(Some(sent_at));
            let unread = page.observe(sequence, own);
            let body = row.try_get::<Option<Vec<u8>>, _>("body")?;
            if body.is_some() != selection.includes(sequence, page.total) {
                return Err(invalid());
            }
            if let Some(bytes) = body {
                let text = String::from_utf8(bytes).map_err(|_| invalid())?;
                if !valid_thread_text(&text) {
                    return Err(invalid());
                }
                page.messages.push(ThreadMessage {
                    sequence,
                    message_id,
                    own,
                    text,
                    sent_at,
                    unread,
                });
            }
        }
        selection.check_cursor(page.total)?;
        Ok((page, latest))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(sequence: u32, own: bool) -> ThreadMessage {
        ThreadMessage {
            sequence,
            message_id: Uuid::new_v4(),
            own,
            text: " 你好\n".into(),
            sent_at: records::timestamp(101).unwrap(),
            unread: !own,
        }
    }

    #[test]
    fn pages_are_ascending_exclusive_and_bounded_at_both_ends() {
        use MessageWindow::*;
        let selected = |window: MessageWindow, total| -> Result<Vec<u32>> {
            let selection = window.selection()?;
            selection.check_cursor(total)?;
            Ok((1..=total)
                .filter(|&seq| selection.includes(seq, total))
                .collect())
        };
        assert_eq!(selected(Latest, 0), Ok(vec![]));
        assert_eq!(selected(Latest, 2), Ok(vec![1, 2]));
        assert_eq!(selected(Latest, 100), Ok((81..=100).collect()));
        assert_eq!(selected(Before(2), 100), Ok(vec![1]));
        assert_eq!(selected(Before(81), 100), Ok((61..=80).collect()));
        assert_eq!(selected(Before(100), 100), Ok((80..=99).collect()));
        assert_eq!(selected(After(0), 0), Ok(vec![]));
        assert_eq!(selected(After(0), 100), Ok((1..=20).collect()));
        assert_eq!(selected(After(20), 100), Ok((21..=40).collect()));
        assert_eq!(selected(After(99), 100), Ok(vec![100]));
        assert_eq!(selected(After(100), 100), Ok(vec![]));
        for window in [Before(0), Before(1), Before(101), After(u32::MAX)] {
            assert_eq!(selected(window, 100), Err(InvalidInput));
        }
        for window in [Before(21), After(21)] {
            assert_eq!(selected(window, 20), Err(Conflict));
        }
    }

    #[test]
    fn first_unread_can_precede_the_latest_page_and_skips_own_messages() {
        let mut page = MessagePage {
            read_through: 2,
            total: 100,
            ..Default::default()
        };
        assert!(!page.observe(2, false));
        assert!(!page.observe(3, true));
        assert_eq!(page.first_unread, None);
        assert!(page.observe(4, false));
        assert!(page.observe(5, false));
        assert_eq!(page.first_unread, Some(4));
        assert!(page.messages.is_empty());
    }

    #[test]
    fn text_is_nonblank_bounded_by_bytes_and_preserved_verbatim() {
        assert!(valid_thread_text(" \n\t🙂\n "));
        assert!(valid_thread_text(&"🙂".repeat(500)));
        for bad in ["", " \n\t\u{3000}", "a\r\n", "a\0", "a\x7f", "a\u{85}"] {
            assert!(!valid_thread_text(bad));
        }
        assert!(!valid_thread_text(&format!("{}x", "🙂".repeat(500))));
    }

    #[test]
    fn exactly_one_sequence_per_id_even_at_capacity() {
        let id = Uuid::new_v4();
        assert_eq!(next_sequence(&[], id, "hi"), Ok(Some(1)));
        assert_eq!(next_sequence(&[], Uuid::nil(), "hi"), Err(InvalidInput));
        assert_eq!(next_sequence(&[], id, "  "), Err(InvalidInput));
        let mut messages: Vec<_> = (1..100).map(|i| message(i, i % 2 == 1)).collect();
        assert_eq!(next_sequence(&messages, id, "hi"), Ok(Some(100)));
        messages.push(message(100, false));
        assert_eq!(next_sequence(&messages, id, "hi"), Err(QuotaExceeded));
        let own = &messages[0];
        assert_eq!(
            next_sequence(&messages, own.message_id, &own.text),
            Ok(None)
        );
        assert_eq!(
            next_sequence(&messages, own.message_id, own.text.trim()),
            Err(Conflict)
        );
        let peer = &messages[1];
        assert_eq!(
            next_sequence(&messages, peer.message_id, &peer.text),
            Err(Conflict)
        );
    }

    #[test]
    fn receipts_only_advance_to_an_existing_incoming_message() {
        let mut messages = [message(1, false), message(2, true), message(3, false)];
        for through in [0, 2, 4, u32::MAX] {
            assert_eq!(acknowledge(&mut messages, through), Err(Conflict));
        }
        assert_eq!(acknowledge(&mut messages, 1), Ok(true));
        assert!(!messages[0].unread && !messages[1].unread && messages[2].unread);
        assert_eq!(acknowledge(&mut messages, 1), Ok(false));
        assert_eq!(acknowledge(&mut messages, 3), Ok(true));
        assert_eq!(acknowledge(&mut messages, 1), Ok(false));
        assert!(messages.iter().all(|m| !m.unread));
    }
}
