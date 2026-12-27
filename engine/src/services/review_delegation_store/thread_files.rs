//! Single-file references, stored independently of messages, bytes and permissions.
//! All calls borrow the active thread's locked and revalidated Session transaction.
use super::{thread_tables::ThreadTable, *};
use sha2::{Digest, Sha256};
use ReviewDelegationStoreError::{
    Conflict, InvalidInput, InvalidRecord, QuotaExceeded, UnsupportedSchema,
};

const LIMIT: usize = 16;

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct StoredSnapshot {
    pub id: Uuid,
    pub snapshot: ThreadSnapshot,
    pub upload: FileUploadId,
    pub file: FileId,
    pub version: FileVersionId,
}

impl StoredSnapshot {
    fn binding(
        &self,
        installation: Uuid,
        intent: &[u8],
        sequence: i32,
        document: &[u8],
    ) -> [u8; 32] {
        // A consistency check across identities and the canonical snapshot, not an access token.
        let mut h = Sha256::new();
        h.update(b"cyanrex-review-file-v1\0");
        h.update(installation.as_bytes());
        h.update(Sha256::digest(intent));
        h.update(sequence.to_be_bytes());
        for id in [
            self.id,
            self.upload.as_uuid(),
            self.file.as_uuid(),
            self.version.as_uuid(),
        ] {
            h.update(id.as_bytes());
        }
        h.update(document);
        h.finalize().into()
    }
    pub(crate) fn matches(&self, manifest: &FileTransferManifest) -> bool {
        self.file == manifest.file_id()
            && self.version == manifest.version_id()
            && self.snapshot.matches(manifest)
    }
}

impl ReviewDelegationStore {
    pub(crate) async fn thread_files(
        &self,
        tx: &mut Tx<'_>,
        table: u32,
        record: &StoredReviewDelegation,
        actor: ReviewParticipantRef,
        addition: Option<(Uuid, &ThreadSnapshot)>,
    ) -> Result<Vec<StoredSnapshot>> {
        self.retained_participants().ok_or(UnsupportedSchema)?;
        self.check_intent(record.intent())?;
        let [installation, delegation, ..] =
            thread_reads::key(self.installation_id, record, actor)?;
        let encoded = self.encode_intent(record.id(), record.intent(), record.issued_at())?;
        self.lock_thread_table(tx, ThreadTable::Files, table, addition.is_some())
            .await?;
        let mut rows = self.load_files(tx, delegation, &encoded).await?;
        if let Some((id, snapshot)) = addition {
            if id.is_nil() || record.intent().owner() != actor {
                return Err(InvalidInput);
            }
            if rows.iter().any(|r| r.id == id) {
                return Err(Conflict);
            }
            if rows.len() >= LIMIT {
                return Err(QuotaExceeded);
            }
            let seq = rows.len() as i32 + 1;
            let row = StoredSnapshot {
                id,
                snapshot: snapshot.clone(),
                upload: Uuid::new_v4().try_into().map_err(|_| InvalidInput)?,
                file: Uuid::new_v4().try_into().map_err(|_| InvalidInput)?,
                version: Uuid::new_v4().try_into().map_err(|_| InvalidInput)?,
            };
            let doc = serde_json::to_vec(snapshot).map_err(|_| InvalidInput)?;
            let binding = row.binding(installation, &encoded, seq, &doc);
            let n=sqlx::query("INSERT INTO collaboration_review_thread_files
              (installation_id,delegation_id,sequence,snapshot_id,upload_id,file_id,version_id,document,binding)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)")
              .bind(installation).bind(delegation).bind(seq).bind(id).bind(row.upload.as_uuid())
              .bind(row.file.as_uuid()).bind(row.version.as_uuid())
              .bind(doc).bind(&binding[..]).execute(&mut **tx).await?.rows_affected();
            rows.push(row);
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut **tx)
                .await?;
            if n != 1 || self.load_files(tx, delegation, &encoded).await? != rows {
                return Err(InvalidRecord);
            }
            self.lock_thread_table(tx, ThreadTable::Files, table, false)
                .await?;
        }
        Ok(rows)
    }

    async fn load_files(
        &self,
        tx: &mut Tx<'_>,
        delegation: Uuid,
        intent: &[u8],
    ) -> Result<Vec<StoredSnapshot>> {
        let records=sqlx::query("SELECT sequence,snapshot_id,upload_id,file_id,version_id,
            CASE WHEN octet_length(document) BETWEEN 1 AND $3 THEN document END AS document,
            CASE WHEN octet_length(binding)=32 THEN binding END AS binding
            FROM ONLY collaboration_review_thread_files WHERE installation_id=$1 AND delegation_id=$2
            ORDER BY sequence LIMIT $4")
            .bind(self.installation_id).bind(delegation).bind(MAX_THREAD_SNAPSHOT_BYTES as i32)
            .bind(LIMIT as i64+1).fetch_all(&mut **tx).await?;
        if records.len() > LIMIT {
            return Err(InvalidRecord);
        }
        let mut result = Vec::with_capacity(records.len());
        for (index, record) in records.into_iter().enumerate() {
            let doc: &[u8] = record.try_get("document")?;
            let seq: i32 = record.try_get("sequence")?;
            let row = StoredSnapshot {
                id: record.try_get("snapshot_id")?,
                snapshot: ThreadSnapshot::parse(
                    std::str::from_utf8(doc).map_err(|_| InvalidRecord)?,
                )
                .map_err(|_| InvalidRecord)?,
                upload: record
                    .try_get::<Uuid, _>("upload_id")?
                    .try_into()
                    .map_err(|_| InvalidRecord)?,
                file: record
                    .try_get::<Uuid, _>("file_id")?
                    .try_into()
                    .map_err(|_| InvalidRecord)?,
                version: record
                    .try_get::<Uuid, _>("version_id")?
                    .try_into()
                    .map_err(|_| InvalidRecord)?,
            };
            if row.id.is_nil()
                || seq != index as i32 + 1
                || row
                    .binding(self.installation_id, intent, seq, doc)
                    .as_slice()
                    != record.try_get::<&[u8], _>("binding")?
            {
                return Err(InvalidRecord);
            }
            result.push(row);
        }
        Ok(result)
    }
}
