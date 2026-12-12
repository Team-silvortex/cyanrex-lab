use super::*;

pub const HEADS: &str = origins::LEDGER_TABLES[1];
pub const CHANGES: &str = origins::LEDGER_TABLES[2];

pub struct Fixture {
    pub base: support::Fixture,
    pub namespace: String,
    pub installation: Uuid,
    pub ledger: PgPool,
    pub issue_workspace: IssueWorkspace,
}
impl std::ops::Deref for Fixture {
    type Target = support::Fixture;
    fn deref(&self) -> &Self::Target {
        &self.base
    }
}

impl Fixture {
    pub async fn ready() -> Self {
        Self::install(true).await
    }
    pub async fn install(with_artifacts: bool) -> Self {
        Self::configured(with_artifacts.then_some(3), None).await
    }
    pub async fn configured(
        input_schema: Option<i32>,
        catalog: Option<&TaskDefinitionCatalog>,
    ) -> Self {
        let base = support::Fixture::ready().await;
        let namespace = format!("review_issue_{}", Uuid::new_v4().simple());
        query(&format!("CREATE SCHEMA {namespace}"))
            .execute(&base.auth.base.admin)
            .await
            .unwrap();
        let ledger = input_fixture::pool_for(&namespace).await;
        let source = &base.auth.source;
        let preflight = if let Some(version) = input_schema {
            base.workspace_for(version, catalog).await
        } else {
            assert!(catalog.is_none());
            source
                .review_delegation_preflight_workspace(
                    scope(),
                    base.origins(2).await.mapping(false),
                    None,
                    policy(),
                    None,
                )
                .unwrap()
        };
        let installation = Uuid::new_v4();
        let issue_workspace = source
            .review_delegation_issue_workspace(installation, &namespace, 8, preflight)
            .await
            .unwrap();
        source
            .install_session_review_delegation_ledger(&issue_workspace)
            .await
            .unwrap();
        Self {
            base,
            namespace,
            installation,
            ledger,
            issue_workspace,
        }
    }
    pub async fn issue(
        &self,
        key: ReviewDelegationId,
        intent: TaskReviewDelegationIntent,
    ) -> Result<StoredReviewDelegation, IssueError> {
        self.auth
            .source
            .issue_session_review_delegation(
                &self.auth.learner_token,
                &self.issue_workspace,
                key,
                intent,
            )
            .await
    }
    pub async fn get(&self, key: ReviewDelegationId) -> Option<StoredReviewDelegation> {
        self.auth
            .source
            .get_session_review_delegation_metadata(
                &self.auth.learner_token,
                self.issue_workspace.metadata(),
                key,
            )
            .await
            .unwrap()
    }
    pub async fn counts(&self) -> (i64, i64) {
        let row = query(&format!(
            "SELECT (SELECT count(*) FROM {HEADS}), (SELECT count(*) FROM {CHANGES})"
        ))
        .fetch_one(&self.ledger)
        .await
        .unwrap();
        (row.get(0), row.get(1))
    }
    pub async fn sql(&self, statement: &str) {
        query(statement).execute(&self.ledger).await.unwrap();
    }
    pub async fn deferred(&self, body: &str) {
        self.sql("CREATE SEQUENCE issue_fault_hits").await;
        self.sql(&format!(
            "CREATE FUNCTION {}.issue_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
              {body}
              PERFORM nextval('{}.issue_fault_hits');
              RETURN NEW;
          END $$",
            self.namespace, self.namespace
        ))
        .await;
        self.sql(&format!(
            "CREATE CONSTRAINT TRIGGER issue_fault AFTER INSERT ON {CHANGES}
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {}.issue_fault()",
            self.namespace
        ))
        .await;
    }
    pub async fn remove_fault(&self) -> bool {
        self.sql(&format!("DROP TRIGGER issue_fault ON {CHANGES}"))
            .await;
        // Sequence increments survive rollback and are recorded only after the injected work.
        query("SELECT is_called FROM issue_fault_hits")
            .fetch_one(&self.ledger)
            .await
            .unwrap()
            .get(0)
    }
    pub async fn cleanup(self) {
        self.ledger.close().await;
        query(&format!("DROP SCHEMA {} CASCADE", self.namespace))
            .execute(&self.auth.base.admin)
            .await
            .unwrap();
        drop(self.issue_workspace);
        self.base.cleanup().await;
    }
}
