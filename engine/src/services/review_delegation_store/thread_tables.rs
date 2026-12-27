//! Physical pins for the optional tables in the retained Session ledger. Only
//! these fixed names may be locked. The host supplies the previously recorded OIDs.
use super::*;
use ReviewDelegationStoreError::UnsupportedSchema;

#[derive(Clone, Copy)]
pub(super) enum ThreadTable {
    Files,
    Reads,
    Messages,
    Receipts,
}

impl ThreadTable {
    fn name(self) -> &'static str {
        match self {
            Self::Files => "collaboration_review_thread_files",
            Self::Reads => "collaboration_review_thread_reads",
            Self::Messages => "collaboration_review_thread_messages",
            Self::Receipts => "collaboration_review_thread_receipts",
        }
    }

    fn columns(self) -> &'static [&'static str] {
        match self {
            Self::Files => &[
                "installation_id:uuid",
                "delegation_id:uuid",
                "sequence:int4",
                "snapshot_id:uuid",
                "upload_id:uuid",
                "file_id:uuid",
                "version_id:uuid",
                "document:bytea",
                "binding:bytea",
            ],
            Self::Reads => &[
                "installation_id:uuid",
                "delegation_id:uuid",
                "actor_id:uuid",
                "actor_account_id:uuid",
            ],
            Self::Messages => &[
                "installation_id:uuid",
                "delegation_id:uuid",
                "sequence:int4",
                "message_id:uuid",
                "sender_id:uuid",
                "sender_account_id:uuid",
                "sent_at:int8",
                "body:bytea",
                "binding:bytea",
            ],
            Self::Receipts => &[
                "installation_id:uuid",
                "delegation_id:uuid",
                "actor_id:uuid",
                "actor_account_id:uuid",
                "through_sequence:int4",
            ],
        }
    }

    fn primary(self) -> &'static [i16] {
        match self {
            Self::Reads => &[1, 2, 3, 4],
            Self::Messages | Self::Files => &[1, 2, 3],
            Self::Receipts => &[1, 2, 3, 4, 5],
        }
    }
}

impl ReviewDelegationStore {
    pub(super) async fn lock_thread_table(
        &self,
        tx: &mut Tx<'_>,
        table: ThreadTable,
        table_oid: u32,
        writing: bool,
    ) -> Result<()> {
        let pins = self.pins.ok_or(UnsupportedSchema)?;
        if table_oid == 0 || pins.relation_oids.contains(&table_oid) {
            return Err(UnsupportedSchema);
        }
        let namespace = namespace::NamespacePin::capture(self, tx).await?;
        if namespace.oid != i64::from(pins.namespace_oid) {
            return Err(UnsupportedSchema);
        }
        let mode = if writing {
            "ROW EXCLUSIVE"
        } else {
            "ACCESS SHARE"
        };
        let lock = format!("LOCK TABLE ONLY {} IN {mode} MODE", table.name());
        sqlx::query(&lock).execute(&mut **tx).await?;
        namespace.verify(self, tx).await?;
        let table = sqlx::query(
            "SELECT c.oid
             FROM pg_catalog.pg_class c
             JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
             WHERE c.oid::bigint=$1 AND n.oid::bigint=$2 AND n.nspowner::bigint=$3
               AND c.relowner=n.nspowner AND c.relname=$4
               AND pg_catalog.to_regclass(c.relname)=c.oid
               AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition
               AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i
                               WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid)
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_rewrite r WHERE r.ev_class=c.oid)
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(n.nspacl) p WHERE p.grantee=0)
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) p WHERE p.grantee=0)
               AND c.relnatts=pg_catalog.cardinality($5::text[])
               AND ARRAY(SELECT a.attname::text || ':' || t.typname::text
                         FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
                         WHERE a.attrelid=c.oid AND a.attnum>0 AND a.attnotnull
                           AND NOT a.attisdropped AND NOT a.atthasdef AND a.atttypmod=-1
                           AND a.attgenerated='' AND a.attidentity=''
                           AND t.typnamespace='pg_catalog'::regnamespace
                           AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(a.attacl) p
                                           WHERE p.grantee=0)
                         ORDER BY a.attnum)=$5
               AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k
                               WHERE k.conrelid=c.oid AND k.contype NOT IN ('p','u','n'))
               AND (SELECT count(*) FROM pg_catalog.pg_index i
                    WHERE i.indrelid=c.oid)=CASE WHEN $7::boolean THEN 2 ELSE 1 END
               AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k
                           JOIN pg_catalog.pg_index i ON i.indexrelid=k.conindid
                           WHERE k.conrelid=c.oid AND k.contype='p' AND k.convalidated
                             AND NOT k.condeferrable AND k.conkey=$6::smallint[]
                             AND i.indisprimary AND i.indisvalid AND i.indisready)
               AND (NOT $7 OR EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k
                           JOIN pg_catalog.pg_index i ON i.indexrelid=k.conindid
                           WHERE k.conrelid=c.oid AND k.contype='u' AND k.convalidated
                             AND NOT k.condeferrable AND k.conkey=ARRAY[1,2,4]::smallint[]
                             AND i.indisunique AND i.indisvalid AND i.indisready))",
        )
        .bind(i64::from(table_oid))
        .bind(i64::from(pins.namespace_oid))
        .bind(i64::from(pins.namespace_owner))
        .bind(table.name())
        .bind(table.columns())
        .bind(table.primary())
        .bind(matches!(table, ThreadTable::Messages | ThreadTable::Files))
        .fetch_optional(&mut **tx)
        .await?;
        table.map(|_| ()).ok_or(UnsupportedSchema)
    }
}
