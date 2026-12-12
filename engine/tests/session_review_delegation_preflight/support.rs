use super::*;

pub struct Fixture {
    pub work: content::Fixture,
    pub owner: ReviewParticipantRef,
    pub reviewer: ReviewParticipantRef,
    pub window: ReviewDelegationValidity,
}
impl std::ops::Deref for Fixture {
    type Target = content::Fixture;
    fn deref(&self) -> &Self::Target {
        &self.work
    }
}
impl Fixture {
    pub async fn ready() -> Self {
        // Shared input fixture already clears the learner's roles. Admit a separate role-free
        // reviewer, without granting the deployment or management rights of our setup account.
        let work = content::Fixture::ready().await;
        let auth = &work.auth;
        let target = auth.bind_target().await;
        let owner =
            ReviewParticipantRef::new(auth.learner.principal.reference, auth.learner.account_id);
        let reviewer = ReviewParticipantRef::new(target.principal.reference, target.account_id);
        auth.source
            .apply_session_policy_command(
                &auth.manager_token,
                &SessionPolicyCommand {
                    command_id: id(),
                    expected_revision: None,
                    desired: LegacyAccessPolicy {
                        membership: Membership {
                            workspace: scope(),
                            principal_id: reviewer.principal().principal_id,
                            role_refs: vec![],
                            status: MembershipStatus::Active,
                        },
                        deployment_granted: false,
                    },
                },
            )
            .await
            .unwrap();
        let now: i64 = query("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint")
            .fetch_one(&auth.base.admin)
            .await
            .unwrap()
            .get(0);
        let window = ReviewDelegationValidity::new(now as u64 - 60, now as u64 + 300).unwrap();
        Self {
            work,
            owner,
            reviewer,
            window,
        }
    }

    pub async fn origins(&self, version: i32) -> origins::OriginData {
        let tasks = match version {
            2 => &self.work.base.task_schema,
            3 => &self.work.task_schema,
            _ => unreachable!(),
        };
        origins::capture_origins(&self.auth.base.admin, tasks, &self.artifact_schema, version).await
    }

    pub async fn workspace_for(
        &self,
        version: i32,
        definitions: Option<&TaskDefinitionCatalog>,
    ) -> Workspace {
        self.auth
            .source
            .review_delegation_preflight_workspace(
                scope(),
                self.origins(version).await.mapping(true),
                Some(self.artifact_workspace.clone()),
                policy(),
                definitions,
            )
            .unwrap()
    }

    pub fn intent(&self, task: &TaskSnapshot) -> TaskReviewDelegationIntent {
        TaskReviewDelegationIntent::new(
            task.reference,
            task.revision,
            self.owner,
            self.reviewer,
            task.input_refs.clone(),
            policy(),
            self.window,
        )
        .unwrap()
    }

    pub async fn check(
        &self,
        workspace: &Workspace,
        intent: &TaskReviewDelegationIntent,
    ) -> Result<(), Error> {
        self.auth
            .source
            .preflight_session_review_delegation(&self.auth.learner_token, workspace, intent)
            .await
    }

    pub async fn artifact(&self, bytes: &[u8]) -> ArtifactRef {
        self.create_artifact(&self.auth.learner_token, bytes)
            .await
            .reference
    }

    pub async fn cleanup(self) {
        self.work.cleanup().await;
    }
}

pub fn catalog(title: &str) -> (TaskDefinitionCatalog, TaskDefinitionRef) {
    let reference = TaskDefinitionRef {
        package: VersionedName {
            name: "sample.document".parse().unwrap(),
            version: 1.try_into().unwrap(),
        },
        name: "sample.document.prepare".parse().unwrap(),
        version: 1.try_into().unwrap(),
    };
    let definition = TaskDefinition {
        schema_version: CoreSchemaVersion,
        reference: reference.clone(),
        title: title.into(),
        summary: "Private documents".into(),
        evidence_schema: None,
        assessment_policy: None,
    };
    (
        TaskDefinitionCatalog::new(reference.package.clone(), vec![definition]).unwrap(),
        reference,
    )
}
