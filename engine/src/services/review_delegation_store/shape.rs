use super::*;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) struct Relations {
    pub schema: i64,
    pub delegations: i64,
    pub changes: i64,
    pub reviews: Option<i64>,
    pub acceptances: Option<i64>,
}

pub(super) async fn relations(tx: &mut Tx<'_>, version: i32) -> Result<Relations> {
    checked_relations(tx, version, None).await
}

/// Compare provisioned OIDs and ownership on the same locked rows as the shape check.
/// The command role is independent of the retained read-only preflight role.
pub(super) async fn checked_relations(
    tx: &mut Tx<'_>,
    version: i32,
    pins: Option<ReviewLedgerPins>,
) -> Result<Relations> {
    let rows = sqlx::query("WITH expected(relation, key, position) AS (VALUES
        ('collaboration_review_delegation_schema', ARRAY['singleton'], 0),
        ('collaboration_review_delegations', ARRAY['delegation_id'], 1),
        ('collaboration_review_delegation_changes', ARRAY['delegation_id','revision'], 2)
        UNION ALL SELECT 'collaboration_delegated_reviews', ARRAY['delegation_id'], 3 WHERE $1 = 3
        UNION ALL SELECT 'collaboration_task_acceptances', ARRAY['task_id','task_revision'], 4 WHERE $1 = 3),
        unique_keys(relation, name) AS (VALUES
            ('collaboration_delegated_reviews','review_id'),
            ('collaboration_task_acceptances','delegation_id'),
            ('collaboration_task_acceptances','review_id')),
        foreign_keys(relation, name, origin) AS (VALUES
            ('collaboration_delegated_reviews','delegation_id','collaboration_review_delegations'),
            ('collaboration_task_acceptances','delegation_id','collaboration_delegated_reviews'),
            ('collaboration_task_acceptances','review_id','collaboration_delegated_reviews')),
        base_columns(relation, name, type_name, required) AS (VALUES
        ('collaboration_review_delegation_schema','singleton','bool',true),
        ('collaboration_review_delegation_schema','version','int4',true),
        ('collaboration_review_delegation_schema','authority_id','uuid',true),
        ('collaboration_review_delegation_schema','workspace_id','uuid',true),
        ('collaboration_review_delegation_schema','installation_id','uuid',true),
        ('collaboration_review_delegation_schema','namespace_oid','int8',true),
        ('collaboration_review_delegation_schema','schema_oid','int8',true),
        ('collaboration_review_delegation_schema','delegations_oid','int8',true),
        ('collaboration_review_delegation_schema','changes_oid','int8',true),
        ('collaboration_review_delegation_schema','max_delegations','int4',true),
        ('collaboration_review_delegations','delegation_id','uuid',true),
        ('collaboration_review_delegations','owner_id','uuid',true),
        ('collaboration_review_delegations','owner_account_id','uuid',true),
        ('collaboration_review_delegations','reviewer_id','uuid',true),
        ('collaboration_review_delegations','reviewer_account_id','uuid',true),
        ('collaboration_review_delegations','task_id','uuid',true),
        ('collaboration_review_delegations','task_revision','int8',true),
        ('collaboration_review_delegations','revision','int8',true),
        ('collaboration_review_delegations','not_before','int8',true),
        ('collaboration_review_delegations','expires_at','int8',true),
        ('collaboration_review_delegations','issued_at','int8',true),
        ('collaboration_review_delegations','revoked_at','int8',false),
        ('collaboration_review_delegations','intent_payload','bytea',true),
        ('collaboration_review_delegation_changes','delegation_id','uuid',true),
        ('collaboration_review_delegation_changes','revision','int8',true),
        ('collaboration_review_delegation_changes','actor_id','uuid',true),
        ('collaboration_review_delegation_changes','actor_account_id','uuid',true),
        ('collaboration_review_delegation_changes','recorded_at','int8',true),
        ('collaboration_review_delegation_changes','intent_payload','bytea',true)),
        columns AS (SELECT * FROM base_columns UNION ALL
            SELECT 'collaboration_review_delegation_schema','sql_origin_payload','bytea',true WHERE $1 >= 2
            UNION ALL
            SELECT * FROM (VALUES
                ('collaboration_review_delegation_schema','session_binding','bytea',true),
                ('collaboration_review_delegation_schema','reviews_oid','int8',true),
                ('collaboration_review_delegation_schema','acceptances_oid','int8',true),
                ('collaboration_delegated_reviews','delegation_id','uuid',true),
                ('collaboration_delegated_reviews','binding','bytea',true),
                ('collaboration_delegated_reviews','review_id','uuid',false),
                ('collaboration_delegated_reviews','recorded_at','int8',false),
                ('collaboration_delegated_reviews','verdict','int4',false),
                ('collaboration_delegated_reviews','comment','bytea',false),
                ('collaboration_task_acceptances','task_id','uuid',true),
                ('collaboration_task_acceptances','task_revision','int8',true),
                ('collaboration_task_acceptances','delegation_id','uuid',true),
                ('collaboration_task_acceptances','review_id','uuid',true),
                ('collaboration_task_acceptances','accepted_at','int8',true),
                ('collaboration_task_acceptances','binding','bytea',true)
            ) session_columns WHERE $1 = 3)
        SELECT c.oid::bigint AS oid,c.relkind::text AS kind,c.relpersistence::text AS persistence,
        c.relowner::bigint AS owner_oid,n.oid::bigint AS namespace_oid,n.nspowner::bigint AS namespace_owner,
        c.relrowsecurity AS rls,c.relispartition AS partition,
        to_regclass(c.relname)::oid=c.oid AS resolved,
        EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid) AS inheritance,
        (NOT c.relforcerowsecurity AND
            EXISTS(SELECT 1 FROM pg_catalog.pg_constraint p
                JOIN pg_catalog.pg_index idx ON idx.indexrelid=p.conindid
                WHERE p.conrelid=c.oid AND p.contype='p' AND p.convalidated
                AND NOT p.condeferrable AND idx.indisvalid AND idx.indisready
                AND e.key=ARRAY(SELECT a.attname::text FROM unnest(p.conkey)
                    WITH ORDINALITY k(n,position) JOIN pg_catalog.pg_attribute a
                    ON a.attrelid=c.oid AND a.attnum=k.n ORDER BY k.position))
            AND NOT EXISTS(SELECT 1 FROM unique_keys k WHERE k.relation=e.relation AND
                NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint u
                    JOIN pg_catalog.pg_index idx ON idx.indexrelid=u.conindid
                    JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attname=k.name
                    WHERE u.conrelid=c.oid AND u.contype='u' AND u.convalidated
                    AND NOT u.condeferrable AND idx.indisvalid AND idx.indisready
                    AND u.conkey=ARRAY[a.attnum]))
            AND NOT EXISTS(SELECT 1 FROM foreign_keys k WHERE k.relation=e.relation AND
                NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint f
                    JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attname=k.name
                    JOIN pg_catalog.pg_attribute b ON b.attrelid=f.confrelid AND b.attname=k.name
                    WHERE f.conrelid=c.oid AND f.contype='f' AND f.convalidated
                    AND f.confrelid=to_regclass(k.origin)
                    AND NOT f.condeferrable AND f.confdeltype='a' AND f.confupdtype='a'
                    AND f.conkey=ARRAY[a.attnum] AND f.confkey=ARRAY[b.attnum]))
            AND (SELECT count(*) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid
                AND a.attnum>0 AND NOT a.attisdropped)=(SELECT count(*) FROM columns x WHERE x.relation=e.relation)
            AND NOT EXISTS(SELECT 1 FROM columns x LEFT JOIN pg_catalog.pg_attribute a
                ON a.attrelid=c.oid AND a.attname=x.name AND a.attnum>0 AND NOT a.attisdropped
                WHERE x.relation=e.relation AND (a.attnum IS NULL OR a.attnotnull<>x.required
                    OR a.atttypid<>x.type_name::regtype OR a.atttypmod<>-1
                    OR a.attgenerated<>'' OR a.attidentity<>''))) AS shape
        FROM expected e JOIN pg_catalog.pg_class c ON c.relname=e.relation
        AND c.relnamespace=current_schema()::regnamespace
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace ORDER BY e.position")
        .bind(version).fetch_all(&mut **tx).await?;
    if !prepared_resource_sql::ordinary_tables(&rows, if version == 3 { 5 } else { 3 })? {
        return Err(ReviewDelegationStoreError::UnsupportedSchema);
    }
    for (i, row) in rows.iter().enumerate() {
        if let Some(pins) = pins {
            if version != 3
                || row.try_get::<i64, _>("namespace_oid")? != i64::from(pins.namespace_oid)
                || row.try_get::<i64, _>("namespace_owner")? != i64::from(pins.namespace_owner)
                || row.try_get::<i64, _>("oid")? != i64::from(pins.relation_oids[i])
                || row.try_get::<i64, _>("owner_oid")? != i64::from(pins.relation_owners[i])
            {
                return Err(ReviewDelegationStoreError::IncarnationMismatch);
            }
        }
        if !row.try_get::<bool, _>("shape")? {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
    }
    Ok(Relations {
        schema: rows[0].try_get("oid")?,
        delegations: rows[1].try_get("oid")?,
        changes: rows[2].try_get("oid")?,
        reviews: rows.get(3).map(|row| row.try_get("oid")).transpose()?,
        acceptances: rows.get(4).map(|row| row.try_get("oid")).transpose()?,
    })
}
