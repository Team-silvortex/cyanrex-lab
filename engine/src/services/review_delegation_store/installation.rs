//! Fresh schema formats only: SQL-bound declarations never adopt an existing R1a ledger.
use super::*;
use namespace::NamespacePin;

impl ReviewDelegationStore {
    /// Explicit empty namespace installation only; no migration, partial repair or adoption.
    pub async fn install_empty_namespace(&self) -> Result<()> {
        self.require_direct()?;
        bounded(async {
            let mut tx = self.begin(false).await?;
            self.install_in_transaction(&mut tx).await?;
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    /// Install only in the caller's already selected, empty ledger namespace. The caller
    /// retains the transaction and confirms its own original pins before committing.
    pub(crate) async fn install_in_transaction(&self, tx: &mut Tx<'_>) -> Result<()> {
        self.require_read_committed(tx).await?;
        let namespace = NamespacePin::capture(self, tx).await?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtext(current_database()),
            hashtext('cyanrex.review-delegations.' || current_schema()))",
        )
        .execute(&mut **tx)
        .await?;
        namespace.verify(self, tx).await?;
        let occupied: bool = sqlx::query("SELECT EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=current_schema()::regnamespace)
            OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=current_schema()::regnamespace)
            OR EXISTS(SELECT 1 FROM pg_type WHERE typnamespace=current_schema()::regnamespace) AS occupied")
            .fetch_one(&mut **tx).await?.try_get("occupied")?;
        if occupied {
            return Err(ReviewDelegationStoreError::NamespaceNotEmpty);
        }
        self.verify_sql_origins(tx).await?;
        namespace.verify(self, tx).await?;
        let ddl = if self.session_binding.is_some() {
            include_str!("../../../migrations/0025_collaboration_session_review_delegations.sql")
        } else if self.sql_origins.is_some() {
            include_str!("../../../migrations/0024_collaboration_review_delegation_sql_origins.sql")
        } else {
            include_str!("../../../migrations/0023_collaboration_review_delegations.sql")
        };
        for statement in ddl
            .split(';')
            .map(str::trim)
            .filter(|statement| !statement.is_empty())
        {
            sqlx::query(statement).execute(&mut **tx).await?;
        }
        namespace.verify(self, tx).await?;
        let relations = shape::relations(tx, self.schema_version()).await?;
        self.insert_schema_marker(tx, &namespace, relations).await?;
        sqlx::query("SET LOCAL synchronous_commit = 'on'")
            .execute(&mut **tx)
            .await?;
        sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
            .execute(&mut **tx)
            .await?;
        namespace.verify(self, tx).await?;
        let installed = self.check_schema(tx, true).await?;
        if installed.namespace != namespace || installed.relations != relations {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        if self.ledger(tx).await?.len() != 0 {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        self.verify_sql_origins(tx).await?;
        installed.verify(self, tx, true).await?;
        sqlx::query("SET LOCAL synchronous_commit = 'on'")
            .execute(&mut **tx)
            .await?;
        Ok(())
    }

    async fn insert_schema_marker(
        &self,
        tx: &mut Tx<'_>,
        namespace: &NamespacePin,
        relations: shape::Relations,
    ) -> Result<()> {
        let (column, value) = if self.session_binding.is_some() {
            (
                ",sql_origin_payload,session_binding,reviews_oid,acceptances_oid",
                ",$10,$11,$12,$13",
            )
        } else if self.sql_origins.is_some() {
            (",sql_origin_payload", ",$10")
        } else {
            ("", "")
        };
        let statement = format!(
            "INSERT INTO collaboration_review_delegation_schema
            (singleton,version,authority_id,workspace_id,installation_id,namespace_oid,schema_oid,
            delegations_oid,changes_oid,max_delegations{column})
            VALUES(TRUE,$1,$2,$3,$4,$5,$6,$7,$8,$9{value})"
        );
        let mut query = sqlx::query(&statement)
            .bind(self.schema_version())
            .bind(self.scope.authority_id.as_uuid())
            .bind(self.scope.workspace_id.as_uuid())
            .bind(self.installation_id)
            .bind(namespace.oid)
            .bind(relations.schema)
            .bind(relations.delegations)
            .bind(relations.changes)
            .bind(self.max_delegations as i32);
        if let Some(origins) = &self.sql_origins {
            query = query.bind(origins.canonical());
        }
        if let Some(binding) = &self.session_binding {
            let (Some(reviews), Some(acceptances)) = (relations.reviews, relations.acceptances)
            else {
                return Err(ReviewDelegationStoreError::UnsupportedSchema);
            };
            query = query
                .bind(binding.as_slice())
                .bind(reviews)
                .bind(acceptances);
        }
        confirmed_one(query.execute(&mut **tx).await?.rows_affected())
    }
}
