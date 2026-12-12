//! Fresh schema formats only: SQL-bound declarations never adopt an existing R1a ledger.
use super::*;
use namespace::NamespacePin;

impl ReviewDelegationStore {
    /// Explicit empty namespace installation only; no migration, partial repair or adoption.
    pub async fn install_empty_namespace(&self) -> Result<()> {
        bounded(async {
            let mut tx = self.begin(false).await?;
            let namespace = NamespacePin::capture(self, &mut tx).await?;
            sqlx::query("SELECT pg_advisory_xact_lock(hashtext(current_database()),
                hashtext('cyanrex.review-delegations.' || current_schema()))").execute(&mut *tx).await?;
            namespace.verify(self, &mut tx).await?;
            let occupied: bool = sqlx::query("SELECT EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=current_schema()::regnamespace)
                OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=current_schema()::regnamespace)
                OR EXISTS(SELECT 1 FROM pg_type WHERE typnamespace=current_schema()::regnamespace) AS occupied")
                .fetch_one(&mut *tx).await?.try_get("occupied")?;
            if occupied { return Err(ReviewDelegationStoreError::NamespaceNotEmpty); }
            self.verify_sql_origins(&mut tx).await?;
            namespace.verify(self, &mut tx).await?;
            let ddl = if self.sql_origins.is_some() {
                include_str!("../../../migrations/0024_collaboration_review_delegation_sql_origins.sql")
            } else {
                include_str!("../../../migrations/0023_collaboration_review_delegations.sql")
            };
            for statement in ddl.split(';').map(str::trim).filter(|statement| !statement.is_empty()) {
                sqlx::query(statement).execute(&mut *tx).await?;
            }
            namespace.verify(self, &mut tx).await?;
            let relations = shape::relations(&mut tx, self.sql_origins.is_some()).await?;
            self.insert_schema_marker(&mut tx, &namespace, relations).await?;
            sqlx::query("SET LOCAL synchronous_commit = 'on'").execute(&mut *tx).await?;
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE").execute(&mut *tx).await?;
            namespace.verify(self, &mut tx).await?;
            let installed = self.check_schema(&mut tx, true).await?;
            if installed.namespace != namespace || installed.relations != relations {
                return Err(ReviewDelegationStoreError::UnsupportedSchema);
            }
            if self.ledger(&mut tx).await?.len() != 0 {
                return Err(ReviewDelegationStoreError::InvalidRecord);
            }
            self.verify_sql_origins(&mut tx).await?;
            installed.verify(self, &mut tx, true).await?;
            sqlx::query("SET LOCAL synchronous_commit = 'on'").execute(&mut *tx).await?;
            tx.commit().await?;
            Ok(())
        }).await
    }

    async fn insert_schema_marker(
        &self,
        tx: &mut Tx<'_>,
        namespace: &NamespacePin,
        relations: [i64; 3],
    ) -> Result<()> {
        let (version, column, value) = if self.sql_origins.is_some() {
            (2, ",sql_origin_payload", ",$10")
        } else {
            (1, "", "")
        };
        let statement = format!(
            "INSERT INTO collaboration_review_delegation_schema
            (singleton,version,authority_id,workspace_id,installation_id,namespace_oid,schema_oid,
            delegations_oid,changes_oid,max_delegations{column})
            VALUES(TRUE,$1,$2,$3,$4,$5,$6,$7,$8,$9{value})"
        );
        let mut query = sqlx::query(&statement)
            .bind(version)
            .bind(self.scope.authority_id.as_uuid())
            .bind(self.scope.workspace_id.as_uuid())
            .bind(self.installation_id)
            .bind(namespace.oid)
            .bind(relations[0])
            .bind(relations[1])
            .bind(relations[2])
            .bind(self.max_delegations as i32);
        if let Some(origins) = &self.sql_origins {
            query = query.bind(origins.canonical());
        }
        confirmed_one(query.execute(&mut **tx).await?.rows_affected())
    }
}
