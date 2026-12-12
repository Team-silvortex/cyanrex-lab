use super::*;
use namespace::NamespacePin;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct SchemaPin {
    pub(super) namespace: NamespacePin,
    pub(super) relations: [i64; 3],
    scope: WorkspaceRef,
    installation_id: Uuid,
    max_delegations: u32,
    sql_origin_payload: Option<Vec<u8>>,
}

impl SchemaPin {
    pub(super) async fn verify(
        &self,
        store: &ReviewDelegationStore,
        tx: &mut Tx<'_>,
        writer: bool,
    ) -> Result<()> {
        self.namespace.verify(store, tx).await?;
        if store.check_schema(tx, writer).await? != *self {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        Ok(())
    }
}

impl ReviewDelegationStore {
    pub(super) async fn require_read_committed(&self, tx: &mut Tx<'_>) -> Result<()> {
        let fresh: bool = sqlx::query(
            "SELECT pg_catalog.current_setting('transaction_isolation') = 'read committed' AS fresh",
        )
        .fetch_one(&mut **tx)
        .await?
        .try_get("fresh")?;
        if !fresh {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        Ok(())
    }

    pub(super) async fn begin(&self, readonly: bool) -> Result<Tx<'_>> {
        let mut tx = prepared_resource_sql::begin(&self.pool, readonly).await?;
        if !readonly {
            // Fresh reads after quota/marker waits, never overriding a configured READ ONLY policy.
            sqlx::query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
                .execute(&mut *tx)
                .await?;
            sqlx::query("SET LOCAL synchronous_commit = 'on'")
                .execute(&mut *tx)
                .await?;
        }
        Ok(tx)
    }

    pub(super) async fn check_schema(&self, tx: &mut Tx<'_>, writer: bool) -> Result<SchemaPin> {
        if let Some(origins) = &self.sql_origins {
            origins.verify_database(tx).await?;
        }
        if writer {
            // A fence does not refresh an already captured RR/serializable snapshot. Borrowed
            // transactions must supply RC; reject rather than change the caller's settings.
            self.require_read_committed(tx).await?;
        }
        let namespace = NamespacePin::capture(self, tx).await?;
        let lock = if writer {
            "LOCK TABLE collaboration_review_delegation_schema, collaboration_review_delegations,
                collaboration_review_delegation_changes IN SHARE ROW EXCLUSIVE MODE"
        } else {
            "LOCK TABLE collaboration_review_delegation_schema, collaboration_review_delegations,
                collaboration_review_delegation_changes IN ACCESS SHARE MODE"
        };
        sqlx::query(lock).execute(&mut **tx).await?;
        namespace.verify(self, tx).await?;
        let bound = self.sql_origins.is_some();
        let relations = shape::relations(tx, bound).await?;
        let origin_column = if bound {
            ",CASE WHEN octet_length(sql_origin_payload)<=4096 THEN sql_origin_payload END AS sql_origin_payload"
        } else {
            ""
        };
        let lock = if writer { " FOR UPDATE" } else { "" };
        let query = format!(
            "SELECT singleton,version,authority_id,workspace_id,installation_id,namespace_oid,
            schema_oid,delegations_oid,changes_oid,max_delegations{origin_column}
            FROM collaboration_review_delegation_schema LIMIT 2{lock}"
        );
        let rows = sqlx::query(&query).fetch_all(&mut **tx).await?;
        if rows.len() != 1 {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        let row = &rows[0];
        if !row.try_get::<bool, _>("singleton")?
            || row.try_get::<i32, _>("version")? != if bound { 2 } else { 1 }
        {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        let sql_origin_payload = self
            .sql_origins
            .as_ref()
            .map(ReviewDelegationSqlOrigins::canonical);
        if bound && row.try_get::<Option<Vec<u8>>, _>("sql_origin_payload")? != sql_origin_payload {
            return Err(ReviewDelegationStoreError::SqlOriginMismatch);
        }
        if row.try_get::<Uuid, _>("authority_id")? != self.scope.authority_id.as_uuid()
            || row.try_get::<Uuid, _>("workspace_id")? != self.scope.workspace_id.as_uuid()
        {
            return Err(ReviewDelegationStoreError::ScopeMismatch);
        }
        if row.try_get::<Uuid, _>("installation_id")? != self.installation_id {
            return Err(ReviewDelegationStoreError::IncarnationMismatch);
        }
        if row.try_get::<i64, _>("namespace_oid")? != namespace.oid
            || row.try_get::<i64, _>("schema_oid")? != relations[0]
            || row.try_get::<i64, _>("delegations_oid")? != relations[1]
            || row.try_get::<i64, _>("changes_oid")? != relations[2]
        {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        let max_delegations = u32::try_from(row.try_get::<i32, _>("max_delegations")?)
            .map_err(|_| ReviewDelegationStoreError::InvalidRecord)?;
        if !(1..=MAX_REVIEW_DELEGATIONS).contains(&max_delegations) {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        if max_delegations != self.max_delegations {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        namespace.verify(self, tx).await?;
        Ok(SchemaPin {
            namespace,
            relations,
            scope: self.scope,
            installation_id: self.installation_id,
            max_delegations,
            sql_origin_payload,
        })
    }
}
