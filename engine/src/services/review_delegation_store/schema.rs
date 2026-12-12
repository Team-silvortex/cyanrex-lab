use super::*;
use namespace::NamespacePin;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct SchemaPin {
    pub(super) namespace: NamespacePin,
    pub(super) relations: shape::Relations,
    marker: Marker,
}

#[derive(Clone, PartialEq, Eq)]
struct Marker {
    version: i32,
    scope: WorkspaceRef,
    installation_id: Uuid,
    max_delegations: u32,
    sql_origin_payload: Option<Vec<u8>>,
    session_binding: Option<[u8; 64]>,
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
        let mode = if writer {
            "SHARE ROW EXCLUSIVE"
        } else {
            "ACCESS SHARE"
        };
        let reviews = if self.session_binding.is_some() {
            ", collaboration_delegated_reviews, collaboration_task_acceptances"
        } else {
            ""
        };
        sqlx::query(&format!(
            "LOCK TABLE collaboration_review_delegation_schema, collaboration_review_delegations,
                collaboration_review_delegation_changes{reviews} IN {mode} MODE"
        ))
        .execute(&mut **tx)
        .await?;
        namespace.verify(self, tx).await?;
        let version = self.schema_version();
        let relations = shape::checked_relations(tx, version, self.pins).await?;
        let marker = Marker {
            version,
            scope: self.scope,
            installation_id: self.installation_id,
            max_delegations: self.max_delegations,
            sql_origin_payload: self
                .sql_origins
                .as_ref()
                .map(ReviewDelegationSqlOrigins::canonical),
            session_binding: self.session_binding,
        };
        marker.verify(tx, namespace.oid, relations, writer).await?;
        namespace.verify(self, tx).await?;
        Ok(SchemaPin {
            namespace,
            relations,
            marker,
        })
    }
}

impl Marker {
    /// The caller already holds the relation locks and has checked the selected schema.
    async fn verify(
        &self,
        tx: &mut Tx<'_>,
        namespace_oid: i64,
        relations: shape::Relations,
        writer: bool,
    ) -> Result<()> {
        let bound = self.sql_origin_payload.is_some();
        let origin_column = if bound {
            ",CASE WHEN octet_length(sql_origin_payload)<=4096 THEN sql_origin_payload END AS sql_origin_payload"
        } else {
            ""
        };
        let binding_column = if self.session_binding.is_some() {
            ",reviews_oid,acceptances_oid,CASE WHEN octet_length(session_binding)=64 THEN session_binding END AS session_binding"
        } else {
            ""
        };
        let lock = if writer { " FOR UPDATE" } else { "" };
        let query = format!(
            "SELECT singleton,version,authority_id,workspace_id,installation_id,namespace_oid,
            schema_oid,delegations_oid,changes_oid,max_delegations{origin_column}{binding_column}
            FROM collaboration_review_delegation_schema LIMIT 2{lock}"
        );
        let rows = sqlx::query(&query).fetch_all(&mut **tx).await?;
        if rows.len() != 1 {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        let row = &rows[0];
        if !row.try_get::<bool, _>("singleton")?
            || row.try_get::<i32, _>("version")? != self.version
        {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        if bound
            && row.try_get::<Option<Vec<u8>>, _>("sql_origin_payload")? != self.sql_origin_payload
        {
            return Err(ReviewDelegationStoreError::SqlOriginMismatch);
        }
        if let Some(binding) = &self.session_binding {
            if row
                .try_get::<Option<Vec<u8>>, _>("session_binding")?
                .as_deref()
                != Some(binding.as_slice())
            {
                return Err(ReviewDelegationStoreError::SqlOriginMismatch);
            }
        }
        if row.try_get::<Uuid, _>("authority_id")? != self.scope.authority_id.as_uuid()
            || row.try_get::<Uuid, _>("workspace_id")? != self.scope.workspace_id.as_uuid()
        {
            return Err(ReviewDelegationStoreError::ScopeMismatch);
        }
        if row.try_get::<Uuid, _>("installation_id")? != self.installation_id {
            return Err(ReviewDelegationStoreError::IncarnationMismatch);
        }
        if row.try_get::<i64, _>("namespace_oid")? != namespace_oid
            || row.try_get::<i64, _>("schema_oid")? != relations.schema
            || row.try_get::<i64, _>("delegations_oid")? != relations.delegations
            || row.try_get::<i64, _>("changes_oid")? != relations.changes
            || (self.session_binding.is_some()
                && (Some(row.try_get::<i64, _>("reviews_oid")?) != relations.reviews
                    || Some(row.try_get::<i64, _>("acceptances_oid")?) != relations.acceptances))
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
        Ok(())
    }
}

/// The retained host locks and checks all five qualified tables in Source before selecting
/// the ledger namespace. Verify the selected identities again before reading any marker row.
#[cfg(unix)]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn verify_session_marker(
    tx: &mut Transaction<'_, Postgres>,
    namespace_oid: u32,
    relation_oids: [u32; 5],
    scope: WorkspaceRef,
    installation_id: Uuid,
    max_delegations: u32,
    origins: &ReviewDelegationSqlOrigins,
    session_binding: [u8; 64],
) -> Result<()> {
    origins.verify_database(tx).await?;
    let namespace_oid = i64::from(namespace_oid);
    verify_selected_namespace(tx, namespace_oid).await?;
    let relations = shape::relations(tx, 3).await?;
    let [schema, delegations, changes, reviews, acceptances] = relation_oids.map(i64::from);
    let expected = shape::Relations {
        schema,
        delegations,
        changes,
        reviews: Some(reviews),
        acceptances: Some(acceptances),
    };
    if relations != expected {
        return Err(ReviewDelegationStoreError::UnsupportedSchema);
    }
    let marker = Marker {
        version: 3,
        scope,
        installation_id,
        max_delegations,
        sql_origin_payload: Some(origins.canonical()),
        session_binding: Some(session_binding),
    };
    marker.verify(tx, namespace_oid, relations, false).await?;
    verify_selected_namespace(tx, namespace_oid).await
}

#[cfg(unix)]
async fn verify_selected_namespace(tx: &mut Tx<'_>, oid: i64) -> Result<()> {
    let row = sqlx::query(
        "SELECT n.oid::bigint AS oid, n.nspname::text AS name,
            pg_catalog.current_setting('search_path') AS search_path
         FROM pg_catalog.pg_namespace n WHERE n.nspname = pg_catalog.current_schema()
            AND pg_catalog.pg_my_temp_schema() = 0",
    )
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(ReviewDelegationStoreError::UnsupportedSchema)?;
    let name: String = row.try_get("name")?;
    let path: String = row.try_get("search_path")?;
    if row.try_get::<i64, _>("oid")? != oid
        || !namespace::valid_name(&name)
        || (path != name && path != format!("\"{name}\""))
    {
        return Err(ReviewDelegationStoreError::UnsupportedSchema);
    }
    Ok(())
}
