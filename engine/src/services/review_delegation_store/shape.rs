use super::*;

pub(super) async fn relations(tx: &mut Tx<'_>, bound: bool) -> Result<[i64; 3]> {
    let rows = sqlx::query("WITH expected(relation, key, position) AS (VALUES
        ('collaboration_review_delegation_schema', ARRAY['singleton'], 0),
        ('collaboration_review_delegations', ARRAY['delegation_id'], 1),
        ('collaboration_review_delegation_changes', ARRAY['delegation_id','revision'], 2)),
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
            SELECT 'collaboration_review_delegation_schema','sql_origin_payload','bytea',true WHERE $1)
        SELECT c.oid::bigint AS oid,c.relkind::text AS kind,c.relpersistence::text AS persistence,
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
            AND (SELECT count(*) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid
                AND a.attnum>0 AND NOT a.attisdropped)=(SELECT count(*) FROM columns x WHERE x.relation=e.relation)
            AND NOT EXISTS(SELECT 1 FROM columns x LEFT JOIN pg_catalog.pg_attribute a
                ON a.attrelid=c.oid AND a.attname=x.name AND a.attnum>0 AND NOT a.attisdropped
                WHERE x.relation=e.relation AND (a.attnum IS NULL OR a.attnotnull<>x.required
                    OR a.atttypid<>x.type_name::regtype OR a.atttypmod<>-1
                    OR a.attgenerated<>'' OR a.attidentity<>''))) AS shape
        FROM expected e JOIN pg_catalog.pg_class c ON c.relname=e.relation
        AND c.relnamespace=current_schema()::regnamespace ORDER BY e.position")
        .bind(bound).fetch_all(&mut **tx).await?;
    if !prepared_resource_sql::ordinary_tables(&rows, 3)? {
        return Err(ReviewDelegationStoreError::UnsupportedSchema);
    }
    for row in &rows {
        if !row.try_get::<bool, _>("shape")? {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
    }
    Ok([
        rows[0].try_get("oid")?,
        rows[1].try_get("oid")?,
        rows[2].try_get("oid")?,
    ])
}
