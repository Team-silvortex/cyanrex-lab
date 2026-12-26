//! Disposable administrator only. The actual host receives two distinct non-owning roles.
use crate::{
    fixture::{Fixture, Prepared},
    origins, query, schema, storage_helpers, Row, Uuid,
};
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionBindCommand, SessionPolicyCommand,
        },
        collaboration_identity_store::{CollaborationIdentityStore, LegacyAccessPolicy},
    },
};
use serde_json::{json, Value};
use std::{fs::OpenOptions, io::Write, os::unix::fs::OpenOptionsExt, path::PathBuf};

const LEDGER: &str = "minutes_reviews";
const TABLES: [&str; 8] = [
    "collaboration_review_delegation_schema",
    "collaboration_review_delegations",
    "collaboration_review_delegation_changes",
    "collaboration_delegated_reviews",
    "collaboration_task_acceptances",
    "collaboration_review_thread_reads",
    "collaboration_review_thread_messages",
    "collaboration_review_thread_receipts",
];

async fn members(
    p: &crate::content_fixture::Prepared<'_>,
    source: &DurableAuthSource,
) -> [PrincipalRef; 3] {
    let f = p.f;
    let workspace = f.config().scope();
    let registry = CollaborationIdentityStore::new(f.owner().clone());
    let third = source
        .bind_session_account(
            &p.tokens[0],
            &SessionBindCommand {
                command_id: Uuid::new_v4().try_into().unwrap(),
                workspace,
                target: DurableAccountRef {
                    authority_id: workspace.authority_id,
                    username: "index-owner-2".parse().unwrap(),
                    account_id: Uuid::from_u128(8302).try_into().unwrap(),
                },
            },
        )
        .await
        .unwrap()
        .entry
        .after
        .principal
        .reference;
    for member in [p.owners[1], third] {
        let principal_id = member.principal_id;
        let current = registry
            .legacy_access(workspace, principal_id)
            .await
            .unwrap();
        source
            .apply_session_policy_command(
                &p.tokens[0],
                &SessionPolicyCommand {
                    command_id: Uuid::new_v4().try_into().unwrap(),
                    expected_revision: current.map(|item| item.revision),
                    desired: LegacyAccessPolicy {
                        membership: Membership {
                            workspace,
                            principal_id,
                            status: MembershipStatus::Active,
                            role_refs: vec![],
                        },
                        deployment_granted: false,
                    },
                },
            )
            .await
            .unwrap();
    }
    // All three test users have synthetic password/TOTP enrollment. Log in independently
    // through the actual UI. Never transfer the original fixture sessions to the browser.
    f.sql(&format!(
        "UPDATE {0}.users u SET password_salt=t.password_salt, password_hash=t.password_hash,
        totp_secret=t.totp_secret FROM {0}.users t WHERE t.username='index-owner-0'
        AND u.username IN ('index-owner-1', 'index-owner-2')",
        f.source
    ))
    .await;
    f.sql(&format!(
        "GRANT DELETE ON {}.sessions TO {}",
        f.source, f.role
    ))
    .await;
    [p.owners[0], p.owners[1], third]
}

async fn privileges(f: &Fixture, role: &str) {
    f.base_sql(&format!(
        "ALTER ROLE {role} LOGIN PASSWORD '{}'",
        storage_helpers::PASSWORD
    ))
    .await;
    f.sql(&format!(
        "GRANT CONNECT ON DATABASE {} TO {role}",
        f.database
    ))
    .await;
    f.sql(&format!(
        "GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO {role}"
    ))
    .await;
    for namespace in [&f.source, &f.task, &f.artifacts, LEDGER] {
        f.sql(&format!("GRANT USAGE ON SCHEMA {namespace} TO {role}"))
            .await;
    }
    for (name, column) in [
        ("collaboration_auth_source_schema", "singleton"),
        ("collaboration_identity_schema", "singleton"),
        ("collaboration_access_schema", "singleton"),
        ("collaboration_authorities", "authority_id"),
        ("collaboration_workspaces", "workspace_id"),
        ("collaboration_legacy_workspaces", "authority_id"),
        ("collaboration_principals", "principal_id"),
        ("collaboration_legacy_identities", "account_id"),
        ("collaboration_memberships", "principal_id"),
        ("collaboration_deployment_grants", "principal_id"),
        ("collaboration_policy_audit", "sequence"),
        ("collaboration_identity_audit", "sequence"),
    ] {
        f.sql(&format!(
            "GRANT SELECT, UPDATE({column}) ON {}.{name} TO {role}",
            f.source
        ))
        .await;
    }
    for grants in [
        "SELECT(username,account_id),UPDATE(username) ON users",
        "SELECT(token,username,account_id,expires_at),UPDATE(token) ON sessions",
    ] {
        let names = grants.replace(" ON ", &format!(" ON {}.", f.source));
        f.sql(&format!("GRANT {names} TO {role}")).await;
    }
    for (ns, table, column) in [
        (&f.task, "collaboration_task_schema", "singleton"),
        (&f.task, "collaboration_tasks", "task_id"),
        (&f.task, "collaboration_task_outbox", "event_id"),
        (&f.artifacts, "collaboration_artifact_schema", "singleton"),
        (&f.artifacts, "collaboration_artifacts", "artifact_id"),
    ] {
        f.sql(&format!(
            "GRANT SELECT, UPDATE({column}) ON {ns}.{table} TO {role}"
        ))
        .await;
    }
    for table in [
        "collaboration_artifact_revisions",
        "collaboration_artifact_outbox",
    ] {
        f.sql(&format!(
            "GRANT SELECT ON {}.{table} TO {role}",
            f.artifacts
        ))
        .await;
    }
    f.sql(&format!("GRANT USAGE ON SCHEMA {LEDGER} TO {}", f.role))
        .await;
    for (index, table) in TABLES.iter().enumerate() {
        if index < 5 {
            f.sql(&format!("GRANT SELECT ON {LEDGER}.{table} TO {}", f.role))
                .await;
        }
        let rights = match index {
            0 => "SELECT, UPDATE",
            1..=4 => "SELECT, INSERT, UPDATE",
            _ => "SELECT, INSERT",
        };
        f.sql(&format!("GRANT {rights} ON {LEDGER}.{table} TO {role}"))
            .await;
    }
}

pub(super) async fn configure(p: &Prepared<'_>, role: &str) -> Value {
    let core = &p.base.base.base;
    let f = core.f;
    let scope = f.config().scope();
    let source = DurableAuthSource::new(f.owner().clone(), scope.authority_id);
    let people = members(core, &source).await;
    let pins = origins::capture_origins(f.owner(), &f.task, &f.artifacts, 3).await;
    let policy = VersionedName {
        name: "minutes.review".parse().unwrap(),
        version: 1.try_into().unwrap(),
    };
    let artifacts = source
        .open_artifact_workspace(&f.artifacts, scope, core.root.path())
        .unwrap();
    let work = source
        .review_delegation_preflight_workspace(
            scope,
            pins.mapping(true),
            Some(artifacts),
            policy.clone(),
            None,
        )
        .unwrap();
    f.sql(&format!("CREATE SCHEMA {LEDGER}")).await;
    let installation = Uuid::new_v4();
    let ledger = source
        .review_delegation_issue_workspace(installation, LEDGER, 16, work)
        .await
        .unwrap();
    source
        .install_session_review_delegation_ledger(&ledger)
        .await
        .unwrap();
    schema::path(f, LEDGER).await;
    for ddl in [
        include_str!("../../migrations/0026_collaboration_review_thread_reads.sql"),
        include_str!("../../migrations/0027_collaboration_review_thread_messages.sql"),
    ] {
        for statement in ddl.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            f.sql(statement).await;
        }
    }
    schema::path(f, &f.source).await;
    privileges(f, role).await;
    let info = query("SELECT oid::bigint,nspowner::bigint FROM pg_namespace WHERE nspname=$1")
        .bind(LEDGER)
        .fetch_one(f.owner())
        .await
        .unwrap();
    let role_oid: i64 = query("SELECT oid::bigint FROM pg_roles WHERE rolname=$1")
        .bind(role)
        .fetch_one(f.owner())
        .await
        .unwrap()
        .get(0);
    let mut ids = vec![];
    let mut owners = vec![];
    for name in TABLES {
        let row =
            query("SELECT oid::bigint,relowner::bigint FROM pg_class WHERE oid=to_regclass($1)")
                .bind(format!("{LEDGER}.{name}"))
                .fetch_one(f.owner())
                .await
                .unwrap();
        ids.push(row.get::<i64, _>(0));
        owners.push(row.get::<i64, _>(1));
    }
    let member = |i: usize| json!({"principal_id":people[i].principal_id,"account_id":Uuid::from_u128(8300+i as u128)});
    let binding = ledger
        .binding()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    json!({"format_version":1,"workspace_config":p.path,
        "commands":{"role":role,"role_oid":role_oid,"password":storage_helpers::PASSWORD},
        "task":{"relation_oids":pins.task_relations,"relation_owner_oids":pins.task_owners},
        "artifacts":{"relation_oids":pins.artifact_relations,"relation_owner_oids":pins.artifact_owners},
        "ledger":{"namespace":LEDGER,"namespace_oid":info.get::<i64,_>(0),"namespace_owner_oid":info.get::<i64,_>(1),
            "installation_id":installation,"max_delegations":16,"session_binding":binding,
            "relation_oids":ids[..5],"relation_owner_oids":owners[..5],"thread_oids":ids[5..]},
        "owner":member(0), "reviewers":[{"member":member(1),"label":"Yun"},{"member":member(2),"label":"Min"}],
        "policy":policy})
}

pub(super) fn write(p: &Prepared<'_>, value: &Value, name: &str) -> PathBuf {
    let path = p.path.with_file_name(format!("{name}.json"));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(&path)
        .unwrap();
    file.write_all(&serde_json::to_vec(value).unwrap()).unwrap();
    path
}

pub(super) async fn counts(f: &Fixture, expected: [i64; 5]) {
    for (table, count) in [1, 2, 3, 4, 6].into_iter().zip(expected) {
        let filter = if table == 3 {
            " WHERE review_id IS NOT NULL"
        } else {
            ""
        };
        let row = query(&format!(
            "SELECT count(*) FROM {LEDGER}.{}{filter}",
            TABLES[table]
        ))
        .fetch_one(f.owner())
        .await
        .unwrap();
        assert_eq!(row.get::<i64, _>(0), count, "{}", TABLES[table]);
    }
}

// Keep the full persisted decision in PostgreSQL. A withdrawal may remove access,
// but it must not replace or rewrite an already confirmed decision.
pub(super) async fn decisions(f: &Fixture) -> Vec<String> {
    let sql = format!(
        "SELECT task_id, task_revision, to_jsonb(a)::text AS decision
         FROM {LEDGER}.collaboration_task_acceptances a ORDER BY task_revision"
    );
    query(&sql)
        .fetch_all(f.owner())
        .await
        .unwrap()
        .into_iter()
        .enumerate()
        .map(|(i, row)| {
            assert!(row.get::<Uuid, _>("task_id") == crate::fixture::task_id(30).as_uuid());
            assert_eq!(row.get::<i64, _>("task_revision"), i as i64 + 2);
            row.get::<String, _>("decision")
        })
        .collect()
}
