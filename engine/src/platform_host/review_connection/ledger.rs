//! Operator-declared fourth schema. Keep the Source search path untouched while locking
//! and checking the five schema-3 relations, before any ledger marker can be read.
use crate::{
    platform_host::PlatformStorageConnectionError,
    services::{
        auth_service::durable_source::valid_platform_namespace,
        review_delegation_store::MAX_REVIEW_DELEGATIONS,
    },
    sqlx_compat::{query, Postgres, Row},
};
use sqlx_core::transaction::Transaction;
use uuid::Uuid;

pub(super) const TABLES: [&str; 5] = [
    "collaboration_review_delegation_schema",
    "collaboration_review_delegations",
    "collaboration_review_delegation_changes",
    "collaboration_delegated_reviews",
    "collaboration_task_acceptances",
];

/// A complete prior declaration, with no credentials or baseline discovery.
pub struct PlatformReviewLedgerExpectation {
    pub(super) namespace: String,
    pub(super) namespace_oid: u32,
    pub(super) namespace_owner: u32,
    pub(super) relation_oids: [u32; 5],
    pub(super) relation_owner_oids: [u32; 5],
    pub(super) installation_id: Uuid,
    pub(super) max_delegations: u32,
    pub(super) binding: [u8; 64],
}

impl PlatformReviewLedgerExpectation {
    /// Both relation arrays use schema, heads, changes, delegated reviews, acceptances order.
    /// Supply the original issuance workspace binding, including both Source and work hashes.
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        namespace: &str,
        namespace_oid: u32,
        namespace_owner: u32,
        relation_oids: [u32; 5],
        relation_owner_oids: [u32; 5],
        installation_id: Uuid,
        max_delegations: u32,
        binding: [u8; 64],
    ) -> Result<Self, PlatformStorageConnectionError> {
        if !valid_platform_namespace(namespace)
            || namespace_oid == 0
            || namespace_owner == 0
            || relation_oids.contains(&0)
            || relation_owner_oids.contains(&0)
            || relation_oids
                .iter()
                .enumerate()
                .any(|(i, oid)| relation_oids[..i].contains(oid))
            || installation_id.get_version() != Some(uuid::Version::Random)
            || installation_id.get_variant() != uuid::Variant::RFC4122
            || !(1..=MAX_REVIEW_DELEGATIONS).contains(&max_delegations)
            || binding[..32] == [0; 32]
            || binding[32..] == [0; 32]
        {
            return Err(PlatformStorageConnectionError::InvalidConfig);
        }
        Ok(Self {
            namespace: namespace.to_owned(),
            namespace_oid,
            namespace_owner,
            relation_oids,
            relation_owner_oids,
            installation_id,
            max_delegations,
            binding,
        })
    }

    /// Caller owns the transaction, original platform database checks and final commit.
    /// Locks remain held after this check. Do not upgrade to a writer on this path.
    pub(super) async fn verify(
        &self,
        tx: &mut Transaction<'_, Postgres>,
    ) -> Result<(), PlatformStorageConnectionError> {
        use PlatformStorageConnectionError::Unavailable;
        // Only a previously validated restricted identifier and fixed names become SQL.
        let tables = TABLES
            .iter()
            .map(|name| format!("ONLY \"{}\".\"{}\"", self.namespace, name))
            .collect::<Vec<_>>()
            .join(", ");
        query(&format!("LOCK TABLE {tables} IN ACCESS SHARE MODE"))
            .execute(&mut **tx)
            .await
            .map_err(|_| Unavailable)?;

        // The runtime role has no memberships. Inspect both its own and PUBLIC grants at
        // table and column level, including grant options and version-specific privileges.
        let rows = query(
            "SELECT t.slot, c.oid::bigint AS relation_oid, c.relowner::bigint AS owner_oid
             FROM pg_catalog.unnest($2::text[]) WITH ORDINALITY AS t(name, slot)
             JOIN pg_catalog.pg_namespace n ON n.nspname = $1
             JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname::text = t.name
             JOIN pg_catalog.pg_roles r ON r.rolname = current_user
             JOIN pg_catalog.pg_database d ON d.datname = pg_catalog.current_database()
             WHERE current_user = session_user AND r.rolcanlogin
                AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
                AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member = r.oid)
                AND r.oid <> d.datdba AND d.datallowconn
                AND pg_catalog.has_database_privilege(d.oid, 'CONNECT')
                AND NOT pg_catalog.has_database_privilege(d.oid, 'CREATE, TEMP')
                AND pg_catalog.pg_my_temp_schema() = 0
                AND n.oid::bigint = $3 AND n.nspowner::bigint = $4 AND n.nspowner <> r.oid
                AND pg_catalog.to_regnamespace(pg_catalog.quote_ident(n.nspname)) = n.oid
                AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
                AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(n.nspacl) p
                    WHERE p.grantee = 0::oid)
                AND NOT pg_catalog.has_schema_privilege(n.oid, 'CREATE, USAGE WITH GRANT OPTION')
                AND pg_catalog.to_regclass(pg_catalog.format('%I.%I', n.nspname, c.relname)) = c.oid
                AND c.relkind = 'r' AND c.relpersistence = 'p' AND NOT c.relrowsecurity
                AND NOT c.relforcerowsecurity AND NOT c.relispartition AND NOT c.relhassubclass
                AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i
                    WHERE i.inhrelid = c.oid OR i.inhparent = c.oid)
                AND c.relowner <> r.oid AND pg_catalog.has_table_privilege(c.oid, 'SELECT')
                AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) p
                    WHERE p.grantee = 0::oid OR (p.grantee = r.oid
                    AND (p.privilege_type <> 'SELECT' OR p.is_grantable)))
                AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                    CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) p
                    WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                    AND (p.grantee = 0::oid OR (p.grantee = r.oid
                    AND (p.privilege_type <> 'SELECT' OR p.is_grantable))))
                AND EXISTS (SELECT 1 FROM pg_catalog.pg_locks l WHERE l.locktype = 'relation'
                    AND l.pid = pg_catalog.pg_backend_pid() AND l.database = d.oid
                    AND l.relation = c.oid AND l.mode = 'AccessShareLock' AND l.granted)
             ORDER BY t.slot LIMIT 6",
        )
        .bind(&self.namespace)
        .bind(&TABLES[..])
        .bind(i64::from(self.namespace_oid))
        .bind(i64::from(self.namespace_owner))
        .fetch_all(&mut **tx).await.map_err(|_| Unavailable)?;
        if rows.len() != TABLES.len() {
            return Err(Unavailable);
        }
        for (i, row) in rows.iter().enumerate() {
            if row.try_get::<i64, _>("slot").map_err(|_| Unavailable)? != i as i64 + 1
                || row
                    .try_get::<i64, _>("relation_oid")
                    .map_err(|_| Unavailable)?
                    != i64::from(self.relation_oids[i])
                || row
                    .try_get::<i64, _>("owner_oid")
                    .map_err(|_| Unavailable)?
                    != i64::from(self.relation_owner_oids[i])
            {
                return Err(Unavailable);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Clone, Copy)]
    struct Declaration<'a> {
        namespace: &'a str,
        namespace_oid: u32,
        namespace_owner: u32,
        relations: [u32; 5],
        owners: [u32; 5],
        installation: Uuid,
        quota: u32,
        binding: [u8; 64],
    }

    impl Declaration<'_> {
        fn build(self) -> Result<PlatformReviewLedgerExpectation, PlatformStorageConnectionError> {
            PlatformReviewLedgerExpectation::new(
                self.namespace,
                self.namespace_oid,
                self.namespace_owner,
                self.relations,
                self.owners,
                self.installation,
                self.quota,
                self.binding,
            )
        }

        fn rejected(self) {
            assert!(matches!(
                self.build(),
                Err(PlatformStorageConnectionError::InvalidConfig)
            ));
        }
    }

    fn declaration() -> Declaration<'static> {
        Declaration {
            namespace: "private_reviews",
            // Independent catalogs can reuse numbers. Ownership may be shared.
            namespace_oid: 5,
            namespace_owner: 7,
            relations: [5, 4, 3, 2, 1],
            owners: [7; 5],
            installation: Uuid::new_v4(),
            quota: 1,
            binding: [42; 64],
        }
    }

    #[test]
    fn requires_one_private_name_and_all_five_distinct_table_identities() {
        let original = declaration();
        let ledger = original.build().unwrap();
        assert_eq!(ledger.relation_oids, original.relations);
        assert_eq!(ledger.relation_owner_oids, original.owners);
        for namespace in [
            "",
            "public",
            "information_schema",
            "pg_catalog",
            "_private",
            "private.reviews",
            "private,other",
            "private\"reviews",
            "Private",
            &"a".repeat(64),
        ] {
            Declaration {
                namespace,
                ..original
            }
            .rejected();
        }
        Declaration {
            namespace_oid: 0,
            ..original
        }
        .rejected();
        Declaration {
            namespace_owner: 0,
            ..original
        }
        .rejected();
        for i in 0..5 {
            let mut missing = original;
            missing.relations[i] = 0;
            missing.rejected();
            let mut missing = original;
            missing.owners[i] = 0;
            missing.rejected();
            for j in 0..i {
                let mut duplicate = original;
                duplicate.relations[i] = duplicate.relations[j];
                duplicate.rejected();
            }
        }
    }

    #[test]
    fn requires_a_v4_installation_bounded_quota_and_both_bindings() {
        let original = declaration();
        assert!(Declaration {
            quota: MAX_REVIEW_DELEGATIONS,
            namespace: &"a".repeat(63),
            ..original
        }
        .build()
        .is_ok());
        for quota in [0, MAX_REVIEW_DELEGATIONS + 1] {
            Declaration { quota, ..original }.rejected();
        }
        for installation in [
            Uuid::nil(),
            Uuid::from_u128(0x11111111_2222_5111_8000_000000000001),
            Uuid::from_u128(0x11111111_2222_4111_0000_000000000001),
        ] {
            Declaration {
                installation,
                ..original
            }
            .rejected();
        }
        for half in [0..32, 32..64] {
            let mut missing = original;
            missing.binding[half].fill(0);
            missing.rejected();
        }
    }
}
