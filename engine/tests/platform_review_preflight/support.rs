use super::{
    fixture::{snapshot, within, Fixture, Prepared},
    origins, storage_helpers, *,
};
use axum::{
    body::{to_bytes, Body},
    http::{HeaderValue, Request, StatusCode as S},
    Router,
};
use cyanrex_engine::{
    platform_host::{PlatformReviewBinding, PlatformReviewLedgerExpectation, PlatformReviewRoster},
    platform_http::{
        build_platform_review_preflight_router, build_platform_review_router, ReviewHttpState,
    },
    services::{
        auth_service::durable_source::{DurableAuthSource, SessionReviewDelegationIssueWorkspace},
        task_store::TaskContentSnapshot,
    },
};
use serde_json::{json, Value};
use tower::ServiceExt;

pub(super) const LEDGER: &str = "review_private";

async fn install_optional(f: &Fixture, ddl: &str) {
    schema::path(f, LEDGER).await;
    for statement in ddl.split(';').map(str::trim).filter(|s| !s.is_empty()) {
        f.sql(statement).await;
    }
    schema::path(f, &f.source).await;
}

async fn table_oid(f: &Fixture, table: &str) -> u32 {
    let row = query("SELECT to_regclass($1)::oid::bigint")
        .bind(format!("{LEDGER}.{table}"))
        .fetch_one(f.owner())
        .await
        .unwrap();
    row.get::<i64, _>(0).try_into().unwrap()
}

pub(super) async fn provision_reads(f: &Fixture) -> u32 {
    let ddl = include_str!("../../migrations/0026_collaboration_review_thread_reads.sql");
    install_optional(f, ddl).await;
    table_oid(f, "collaboration_review_thread_reads").await
}

pub(super) async fn provision_messages(f: &Fixture) -> (u32, u32) {
    let ddl = include_str!("../../migrations/0027_collaboration_review_thread_messages.sql");
    install_optional(f, ddl).await;
    (
        table_oid(f, "collaboration_review_thread_messages").await,
        table_oid(f, "collaboration_review_thread_receipts").await,
    )
}

pub(super) const TABLES: [&str; 5] = [
    "collaboration_review_delegation_schema",
    "collaboration_review_delegations",
    "collaboration_review_delegation_changes",
    "collaboration_delegated_reviews",
    "collaboration_task_acceptances",
];

pub(super) fn policy() -> VersionedName {
    VersionedName {
        name: "sample.review".parse().unwrap(),
        version: 1.try_into().unwrap(),
    }
}

#[derive(Clone)]
pub(super) struct Ledger {
    namespace: u32,
    owner: u32,
    tables: [u32; 5],
    owners: [u32; 5],
    installation: Uuid,
    limit: u32,
    binding: [u8; 64],
}

impl Ledger {
    // Test administrator only. Runtime must use the retained low-privilege connector.
    async fn install(
        p: &Prepared<'_>,
        origins: &origins::OriginData,
    ) -> (Self, SessionReviewDelegationIssueWorkspace) {
        let f = p.f;
        let scope = f.config().scope();
        let source = DurableAuthSource::new(f.owner().clone(), scope.authority_id);
        let artifacts = source
            .open_artifact_workspace(&f.artifacts, scope, p.root.path())
            .unwrap();
        let work = source
            .review_delegation_preflight_workspace(
                scope,
                origins.mapping(true),
                Some(artifacts),
                policy(),
                None,
            )
            .unwrap();
        let installation = Uuid::new_v4();
        let limit = 8;
        f.sql(&format!("CREATE SCHEMA {LEDGER}")).await;
        let workspace = source
            .review_delegation_issue_workspace(installation, LEDGER, limit, work)
            .await
            .unwrap();
        source
            .install_session_review_delegation_ledger(&workspace)
            .await
            .unwrap();
        f.sql(&format!("GRANT USAGE ON SCHEMA {LEDGER} TO {}", f.role))
            .await;
        let row = query(
            "SELECT oid::bigint AS namespace, nspowner::bigint AS owner
             FROM pg_catalog.pg_namespace WHERE nspname=$1",
        )
        .bind(LEDGER)
        .fetch_one(f.owner())
        .await
        .unwrap();
        let mut tables = [0; 5];
        let mut owners = [0; 5];
        for (i, name) in TABLES.iter().enumerate() {
            f.sql(&format!("GRANT SELECT ON {LEDGER}.{name} TO {}", f.role))
                .await;
            let entry = query(
                "SELECT c.oid::bigint AS relation,c.relowner::bigint AS owner
                FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid
                WHERE n.nspname=$1 AND c.relname=$2",
            )
            .bind(LEDGER)
            .bind(name)
            .fetch_one(f.owner())
            .await
            .unwrap();
            tables[i] = entry.get::<i64, _>("relation").try_into().unwrap();
            owners[i] = entry.get::<i64, _>("owner").try_into().unwrap();
        }
        let ledger = Self {
            namespace: row.get::<i64, _>("namespace").try_into().unwrap(),
            owner: row.get::<i64, _>("owner").try_into().unwrap(),
            tables,
            owners,
            installation,
            limit,
            binding: workspace.binding(),
        };
        (ledger, workspace)
    }

    pub(super) fn physical_mismatches(&self) -> Vec<Self> {
        let mut cases = Vec::new();
        for i in 0..5 {
            let mut changed = self.clone();
            changed.tables[i] = u32::MAX;
            cases.push(changed);
            let mut changed = self.clone();
            changed.owners[i] = u32::MAX;
            cases.push(changed);
        }
        let mut changed = self.clone();
        changed.namespace = u32::MAX;
        cases.push(changed);
        let mut changed = self.clone();
        changed.owner = u32::MAX;
        cases.push(changed);
        cases
    }

    pub(super) fn contract_mismatches(&self) -> Vec<Self> {
        let mut cases = Vec::new();
        let mut changed = self.clone();
        changed.installation = Uuid::new_v4();
        cases.push(changed);
        let mut changed = self.clone();
        changed.limit -= 1;
        cases.push(changed);
        for i in [0, 32] {
            let mut changed = self.clone();
            changed.binding[i] ^= 1;
            cases.push(changed);
        }
        cases
    }

    pub(super) fn mismatches(&self) -> Vec<Self> {
        let mut cases = self.physical_mismatches();
        cases.extend(self.contract_mismatches());
        cases
    }

    pub(super) fn expectation(&self) -> PlatformReviewLedgerExpectation {
        PlatformReviewLedgerExpectation::new(
            LEDGER,
            self.namespace,
            self.owner,
            self.tables,
            self.owners,
            self.installation,
            self.limit,
            self.binding,
        )
        .unwrap()
    }
}

// Use the manager only for fixture setup. The owner and reviewer below have neither
// teaching roles nor deployment rights.
pub(super) async fn ordinary_members(h: &Harness<'_>) -> [ReviewParticipantRef; 2] {
    use cyanrex_engine::services::{
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionBindCommand, SessionPolicyCommand,
        },
        collaboration_identity_store::{CollaborationIdentityStore, LegacyAccessPolicy},
    };
    let scope = h.f.config().scope();
    let source = DurableAuthSource::new(h.f.owner().clone(), scope.authority_id);
    let registry = CollaborationIdentityStore::new(h.f.owner().clone());
    let target = source
        .bind_session_account(
            &h.tokens[0],
            &SessionBindCommand {
                command_id: Uuid::new_v4().try_into().unwrap(),
                workspace: scope,
                target: DurableAccountRef {
                    authority_id: scope.authority_id,
                    username: "index-owner-2".parse().unwrap(),
                    account_id: Uuid::from_u128(8302).try_into().unwrap(),
                },
            },
        )
        .await
        .unwrap()
        .entry
        .after;
    let pair = [
        h.participants()[1],
        ReviewParticipantRef::new(target.principal.reference, target.account_id),
    ];
    for member in pair {
        let principal_id = member.principal().principal_id;
        let current = registry.legacy_access(scope, principal_id).await.unwrap();
        source
            .apply_session_policy_command(
                &h.tokens[0],
                &SessionPolicyCommand {
                    command_id: Uuid::new_v4().try_into().unwrap(),
                    expected_revision: current.map(|p| p.revision),
                    desired: LegacyAccessPolicy {
                        membership: Membership {
                            workspace: scope,
                            principal_id,
                            role_refs: vec![],
                            status: MembershipStatus::Active,
                        },
                        deployment_granted: false,
                    },
                },
            )
            .await
            .unwrap();
    }
    pair
}

pub(super) struct Harness<'a> {
    p: Prepared<'a>,
    pub(super) origins: origins::OriginData,
    pub(super) ledger: Ledger,
    workspace: SessionReviewDelegationIssueWorkspace,
}
impl<'a> std::ops::Deref for Harness<'a> {
    type Target = Prepared<'a>;
    fn deref(&self) -> &Self::Target {
        &self.p
    }
}

impl<'a> Harness<'a> {
    pub(super) async fn new(f: &'a Fixture) -> Self {
        let p = Prepared::new(f).await;
        let origins = origins::capture_origins(f.owner(), &f.task, &f.artifacts, 3).await;
        let (ledger, workspace) = Ledger::install(&p, &origins).await;
        Self {
            p,
            origins,
            ledger,
            workspace,
        }
    }

    pub(super) fn participants(&self) -> [ReviewParticipantRef; 2] {
        // Exact synthetic account IDs from platform_task_index_connection/schema.rs.
        std::array::from_fn(|i| {
            ReviewParticipantRef::new(
                self.owners[i],
                Uuid::from_u128(8300 + i as u128).try_into().unwrap(),
            )
        })
    }

    pub(super) async fn check_configuration(&self) {
        use cyanrex_engine::platform_host::PlatformStorageConnectionError::InvalidConfig;
        let [owner, reviewer] = self.participants();
        let bind = |origins, other| {
            PlatformReviewBinding::new(self.ledger.expectation(), origins, policy(), owner, other)
        };
        for other in [
            ReviewParticipantRef::new(owner.principal(), reviewer.account_id()),
            ReviewParticipantRef::new(reviewer.principal(), owner.account_id()),
        ] {
            assert!(matches!(
                bind(self.origins.mapping(true), other),
                Err(InvalidConfig)
            ));
        }
        assert!(matches!(
            bind(self.origins.mapping(false), reviewer),
            Err(InvalidConfig)
        ));
        let mut legacy = self.origins.clone();
        legacy.task_version = 2;
        assert!(matches!(
            bind(legacy.mapping(true), reviewer),
            Err(InvalidConfig)
        ));
        let mut overlap = self.origins.clone();
        overlap.task_namespace = LEDGER.into();
        assert!(matches!(
            bind(overlap.mapping(true), reviewer),
            Err(InvalidConfig)
        ));
        let mut other = self.origins.clone();
        other.artifact_namespace = "other_artifacts".into();
        let binding = bind(other.mapping(true), reviewer).unwrap();
        assert!(matches!(
            build_platform_review_preflight_router(self.storage().await, binding),
            Err(InvalidConfig)
        ));
    }

    pub(super) fn binding(
        &self,
        pins: &Ledger,
        [owner, reviewer]: [ReviewParticipantRef; 2],
    ) -> PlatformReviewBinding {
        PlatformReviewBinding::new(
            pins.expectation(),
            self.origins.mapping(true),
            policy(),
            owner,
            reviewer,
        )
        .unwrap()
    }
    // Separate pooled Session commands, with no additional grant to the preflight role.
    pub(super) fn commands(
        &self,
        pair: [ReviewParticipantRef; 2],
        origin: &str,
    ) -> ReviewHttpState {
        self.commands_on(self.f.owner().clone(), pair, origin)
    }
    pub(super) fn commands_on(
        &self,
        pool: PgPool,
        [owner, reviewer]: [ReviewParticipantRef; 2],
        origin: &str,
    ) -> ReviewHttpState {
        let source = DurableAuthSource::new(pool, self.f.config().scope().authority_id);
        ReviewHttpState::new(source, self.workspace.clone(), owner, reviewer, origin).unwrap()
    }
    pub(super) fn roster_binding(&self, roster: PlatformReviewRoster) -> PlatformReviewBinding {
        PlatformReviewBinding::with_reviewers(
            self.ledger.expectation(),
            self.origins.mapping(true),
            policy(),
            roster,
        )
        .unwrap()
    }
    pub(super) fn roster_commands(&self, roster: PlatformReviewRoster) -> ReviewHttpState {
        let source =
            DurableAuthSource::new(self.f.owner().clone(), self.f.config().scope().authority_id);
        ReviewHttpState::with_reviewers(
            source,
            self.workspace.clone(),
            roster,
            self.f.config().origin(),
            4,
        )
        .unwrap()
    }
    pub(super) async fn roster_router(&self, roster: PlatformReviewRoster) -> Router {
        build_platform_review_router(
            self.storage().await,
            self.roster_binding(roster.clone()),
            self.roster_commands(roster),
        )
        .unwrap()
    }
    pub(super) async fn bound_router(
        &self,
        pins: &Ledger,
        pair: [ReviewParticipantRef; 2],
    ) -> Router {
        let binding = self.binding(pins, pair);
        build_platform_review_preflight_router(self.storage().await, binding).unwrap()
    }
    pub(super) async fn router(&self) -> Router {
        self.bound_router(&self.ledger, self.participants()).await
    }

    pub(super) async fn intent(&self, task: &TaskContentSnapshot) -> Value {
        let now: i64 = query("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint")
            .fetch_one(self.f.owner())
            .await
            .unwrap()
            .get(0);
        let targets: Vec<_> = task
            .task
            .input_refs
            .iter()
            .map(|p| {
                json!({
                    "artifact_id": p.artifact_id,
                    "revision_id": p.revision_id,
                    "sha256": p.sha256
                })
            })
            .collect();
        json!({
            "schema_version":1,"task_id":task.task.reference.task_id,"task_revision":task.task.revision,
            "policy":policy(),"reviewer_id":self.owners[1].principal_id,"targets":targets,
            "validity":{"not_before":now-60,"expires_at":now+300}
        })
    }

    pub(super) fn request(&self, index: usize, body: &Value) -> Request<Body> {
        let mut cookie =
            HeaderValue::from_str(&format!("cyanrex_platform_session={}", self.tokens[index]))
                .unwrap();
        cookie.set_sensitive(true);
        Request::builder()
            .method("POST")
            .uri("/platform/v1/reviews/preflight")
            .header("content-type", "application/json")
            .header("cookie", cookie)
            .header("x-cyanrex-platform-request", "1")
            .header("origin", self.f.config().origin())
            .body(Body::from(body.to_string()))
            .unwrap()
    }

    // Only the fixture administrator can edit the marker. A second toggle restores it.
    pub(super) async fn toggle_binding(&self) {
        let marker = TABLES[0];
        self.f
            .sql(&format!(
                "UPDATE {LEDGER}.{marker} SET session_binding =
             set_byte(session_binding, 0, get_byte(session_binding, 0) # 1)"
            ))
            .await;
    }

    // The read-only preflight path must leave the entire ledger empty.
    pub(super) async fn ledger_snapshot(&self) -> Vec<String> {
        self.check_ledger([1, 0, 0, 0, 0]).await
    }

    // Assert exact row counts and the read-only role's original grants even after a write.
    pub(super) async fn check_ledger(&self, expected: [i64; 5]) -> Vec<String> {
        let mut snapshot = Vec::new();
        for (i, name) in TABLES.iter().enumerate() {
            let row = query(&format!(
                "SELECT count(*) AS total, md5(coalesce(string_agg(to_jsonb(t)::text,''),'')) AS digest
                 FROM {LEDGER}.{name} t"
            ))
            .fetch_one(self.f.owner())
            .await
            .unwrap();
            assert_eq!(row.get::<i64, _>("total"), expected[i], "{name}");
            snapshot.push(row.get("digest"));
        }
        let row = query(
            "SELECT bool_or(
            pg_catalog.has_table_privilege($1::name,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
            OR pg_catalog.has_any_column_privilege($1::name,c.oid,'INSERT,UPDATE')) AS writable,
            md5(string_agg(concat_ws(':', n.oid, n.nspowner, n.nspacl, c.oid, c.relowner, c.relacl),
                '|' ORDER BY c.oid)) AS acl
            FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid
            WHERE n.nspname=$2 AND c.relkind='r'",
        )
        .bind(&self.f.role)
        .bind(LEDGER)
        .fetch_one(self.f.owner())
        .await
        .unwrap();
        assert!(!row.get::<bool, _>("writable"));
        snapshot.push(row.get("acl"));
        snapshot
    }

    async fn send(&self, app: &Router, req: Request<Body>, expected: S) -> Value {
        let rows = snapshot(self.f).await;
        let catalog = self.f.snapshot().await;
        let ledger = self.ledger_snapshot().await;
        let files = self.files();
        let result = self.exchange(app, req, expected).await;
        assert!(rows == snapshot(self.f).await);
        assert!(catalog == self.f.snapshot().await);
        assert!(ledger == self.ledger_snapshot().await);
        assert!(files == self.files());
        result
    }

    pub(super) async fn exchange(&self, app: &Router, req: Request<Body>, expected: S) -> Value {
        let response = within(app.clone().oneshot(req)).await.unwrap();
        assert_eq!(response.status(), expected);
        let headers = response.headers();
        assert_eq!(headers["cache-control"], "no-store");
        assert_eq!(headers["pragma"], "no-cache");
        assert_eq!(headers["x-content-type-options"], "nosniff");
        assert_eq!(headers["content-type"], "application/json");
        for name in [
            "set-cookie",
            "retry-after",
            "location",
            "access-control-allow-origin",
        ] {
            assert!(!headers.contains_key(name));
        }
        if expected == S::METHOD_NOT_ALLOWED {
            assert_eq!(headers["allow"], "POST");
        }
        let bytes = to_bytes(response.into_body(), 4096).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    pub(super) async fn rejected(&self, app: &Router, req: Request<Body>, status: S, code: &str) {
        let body = self.send(app, req, status).await;
        assert!(
            body == json!({"schema_version":1,"error":{"code":code,"outcome":"not_attempted"}})
        );
    }

    pub(super) async fn post(&self, app: &Router, index: usize, body: &Value, status: S) {
        let result = self.send(app, self.request(index, body), status).await;
        if status == S::OK {
            assert!(
                result
                    == json!({"schema_version":1,"eligible":true,
                "task_id":body["task_id"],"task_revision":body["task_revision"],
                "reviewer_id":body["reviewer_id"],"policy":body["policy"]})
            );
        } else {
            let code = match status {
                S::NOT_FOUND => "not_found",
                S::UNAUTHORIZED => "invalid_session",
                S::SERVICE_UNAVAILABLE => "service_unavailable",
                _ => panic!("unexpected status"),
            };
            assert!(
                result == json!({"schema_version":1,"error":{"code":code,"outcome":"unconfirmed"}})
            );
        }
    }
    pub(super) async fn finish(self) {
        assert!(storage_helpers::no_connections(self.f).await);
        assert!(self.p.finish());
    }
}
