use super::*;

pub const MARKER: &str = origin_fixture::LEDGER_TABLES[0];
pub const HEADS: &str = origin_fixture::LEDGER_TABLES[1];
pub const CHANGES: &str = origin_fixture::LEDGER_TABLES[2];
pub use origin_fixture::{id as delegation, rev};
pub type Result =
    std::result::Result<Option<StoredReviewDelegation>, SessionReviewDelegationMetadataError>;
#[derive(PartialEq, Eq)]
pub struct Snapshot(pub Vec<(String, i64, Vec<String>)>);
impl std::fmt::Debug for Snapshot {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Snapshot(<redacted Source and ledger records>)")
    }
}
pub struct Fixture {
    pub auth: identity_fixture::Fixture,
    pub ledger: origin_fixture::Fixture,
    pub workspace: SessionReviewDelegationMetadataWorkspace,
}
impl Fixture {
    pub async fn ready() -> Self {
        Self::with_schema(true).await
    }
    pub async fn with_schema(bound: bool) -> Self {
        let auth = identity_fixture::Fixture::ready().await;
        let current = auth.current(auth.learner.binding.principal_id).await;
        let mut desired = current.policy;
        desired.membership.role_refs.clear();
        auth.source
            .apply_session_policy_command(
                &auth.manager_token,
                &SessionPolicyCommand {
                    command_id: id(),
                    expected_revision: Some(current.revision),
                    desired,
                },
            )
            .await
            .unwrap();
        let mut ledger = origin_fixture::Fixture::new(3, true).await;
        // R1b fixture supplies physical origins, while the marker scope belongs to this actual Source.
        for (schema, marker) in [
            (&ledger.task_schema, origin_fixture::TASK_TABLES[0]),
            (&ledger.artifact_schema, origin_fixture::ARTIFACT_TABLES[0]),
        ] {
            query(&format!(
                "UPDATE {schema}.{marker} SET authority_id=$1,workspace_id=$2"
            ))
            .bind(scope().authority_id.as_uuid())
            .bind(scope().workspace_id.as_uuid())
            .execute(&ledger.admin)
            .await
            .unwrap();
        }
        ledger.store = if bound {
            ReviewDelegationStore::new_with_sql_origins(
                ledger.pool.clone(),
                scope(),
                ledger.installation,
                &ledger.schema,
                8,
                ledger.origins.mapping(true),
            )
            .unwrap()
        } else {
            ReviewDelegationStore::new(
                ledger.pool.clone(),
                scope(),
                ledger.installation,
                &ledger.schema,
                8,
            )
            .unwrap()
        };
        ledger.store.install_empty_namespace().await.unwrap();
        let workspace = auth
            .source
            .review_delegation_metadata_workspace(
                scope(),
                ledger.installation,
                &ledger.schema,
                8,
                ledger.origins.mapping(true),
            )
            .unwrap();
        Self {
            auth,
            ledger,
            workspace,
        }
    }
    pub fn owner(&self) -> ReviewParticipantRef {
        ReviewParticipantRef::new(
            self.auth.learner.principal.reference,
            self.auth.learner.account_id,
        )
    }
    pub fn reviewer(&self) -> ReviewParticipantRef {
        ReviewParticipantRef::new(
            self.auth.manager.principal.reference,
            self.auth.manager.account_id,
        )
    }
    pub fn intent(&self, seed: u128, owner: ReviewParticipantRef) -> TaskReviewDelegationIntent {
        let reviewer = self.reviewer();
        let reviewer = if owner.principal() == reviewer.principal()
            || owner.account_id() == reviewer.account_id()
        {
            // Deliberately supplied third-party metadata, not a newly authenticated participant.
            ReviewParticipantRef::new(
                PrincipalRef {
                    authority_id: authority(),
                    principal_id: id(),
                },
                self.auth.target.account_id,
            )
        } else {
            reviewer
        };
        TaskReviewDelegationIntent::new(
            TaskRef {
                workspace: scope(),
                task_id: Uuid::from_u128(seed + 400).try_into().unwrap(),
            },
            rev(17),
            owner,
            reviewer,
            vec![],
            VersionedName {
                name: "sample.review".parse().unwrap(),
                version: rev(1),
            },
            ReviewDelegationValidity::new(100, 200).unwrap(),
        )
        .unwrap()
    }
    pub async fn issue(&self, seed: u128) -> StoredReviewDelegation {
        self.ledger
            .store
            .issue(delegation(seed), self.intent(seed, self.owner()))
            .await
            .unwrap()
    }
    pub async fn get_as(&self, token: &str, seed: u128) -> Result {
        self.auth
            .source
            .get_session_review_delegation_metadata(token, &self.workspace, delegation(seed))
            .await
    }
    pub async fn get(&self, seed: u128) -> Result {
        self.get_as(&self.auth.learner_token, seed).await
    }
    pub async fn revoke_as(&self, token: &str, seed: u128, revision: u64) -> Result {
        self.auth
            .source
            .revoke_session_review_delegation_metadata(
                token,
                &self.workspace,
                delegation(seed),
                rev(revision),
            )
            .await
    }
    pub async fn revoke(&self, seed: u128, revision: u64) -> Result {
        self.revoke_as(&self.auth.learner_token, seed, revision)
            .await
    }
    pub async fn snapshot(&self) -> Snapshot {
        let mut result = Vec::new();
        for schema in [
            &self.auth.base.schema,
            &self.ledger.schema,
            &self.ledger.task_schema,
            &self.ledger.artifact_schema,
        ] {
            let tables = query("SELECT relname,oid::bigint AS oid FROM pg_class WHERE relnamespace=to_regnamespace($1) AND relkind='r' ORDER BY relname")
                .bind(schema).fetch_all(&self.ledger.admin).await.unwrap();
            for table in tables {
                let name: String = table.get("relname");
                assert!(name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'));
                let rows = query(&format!("SELECT to_jsonb(t)::text AS row FROM {schema}.{name} t ORDER BY to_jsonb(t)::text"))
                    .fetch_all(&self.ledger.admin).await.unwrap().into_iter().map(|r| r.get("row")).collect();
                result.push((format!("{schema}.{name}"), table.get("oid"), rows));
            }
        }
        Snapshot(result)
    }
    pub async fn cleanup(self) {
        self.ledger.cleanup().await;
        self.auth.cleanup().await;
    }
}
pub fn store_error(error: ReviewDelegationStoreError) -> SessionReviewDelegationMetadataError {
    SessionReviewDelegationMetadataError::Store(error)
}
pub fn session_error(error: SessionCommandError) -> SessionReviewDelegationMetadataError {
    SessionReviewDelegationMetadataError::Session(error)
}
