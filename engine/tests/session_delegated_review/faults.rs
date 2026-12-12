use super::*;

impl Fixture {
    pub(super) async fn inject(&self, deferred: bool, body: &str) {
        self.sql("CREATE SEQUENCE review_fault_hits").await;
        self.sql(&format!(
            "CREATE FUNCTION {}.review_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
              {body}
              PERFORM nextval('{}.review_fault_hits');
              RETURN NEW;
          END $$",
            self.namespace, self.namespace
        ))
        .await;
        let trigger = if deferred {
            format!(
                "CREATE CONSTRAINT TRIGGER review_fault AFTER UPDATE ON {REVIEWS}
                     DEFERRABLE INITIALLY DEFERRED"
            )
        } else {
            format!("CREATE TRIGGER review_fault BEFORE UPDATE ON {REVIEWS}")
        };
        self.sql(&format!(
            "{trigger} FOR EACH ROW EXECUTE FUNCTION {}.review_fault()",
            self.namespace
        ))
        .await;
    }

    pub(super) async fn remove_review_fault(&self) {
        self.sql(&format!("DROP TRIGGER review_fault ON {REVIEWS}"))
            .await;
        // Prove that the injected work actually happened, independently of transaction rollback.
        let hit: bool = query("SELECT is_called FROM review_fault_hits")
            .fetch_one(&self.ledger)
            .await
            .unwrap()
            .get(0);
        assert!(hit, "the review write must reach and complete the fault");
    }
}

enum Fault {
    Comment,
    Other,
    Membership,
    Manifest,
}

async fn assert_rollback(fault: Fault) {
    let f = Fixture::ready().await;
    let task = f.create(vec![f.artifact(b"Minutes").await]).await;
    let other = f.invite(&task.task).await;
    let expected = f.submit(other).await.unwrap().unwrap();
    let key = f.invite(&task.task).await;
    let body = match fault {
        Fault::Comment => "NEW.comment := convert_to('Substituted','UTF8');".to_owned(),
        Fault::Other => format!(
            "DELETE FROM {}.{REVIEWS} WHERE delegation_id='{other}';
             IF NOT FOUND THEN RAISE EXCEPTION 'opinion absent'; END IF;",
            f.namespace
        ),
        Fault::Membership => format!(
            "UPDATE {}.collaboration_memberships SET status='suspended'
            WHERE principal_id='{}' AND status='active';
            IF NOT FOUND THEN RAISE EXCEPTION 'membership absent'; END IF;",
            f.auth.base.schema,
            f.owner.principal().principal_id
        ),
        Fault::Manifest => ["collaboration_tasks", "collaboration_task_outbox"]
            .map(|table| {
                format!(
            "UPDATE {}.{table} SET manifest=replace(manifest,'future.language','other.language')
             WHERE task_id='{}' AND manifest LIKE '%future.language%';
             IF NOT FOUND THEN RAISE EXCEPTION 'manifest absent'; END IF;",
            f.task_schema, task.task.reference.task_id
        )
            })
            .join("\n"),
    };
    f.inject(!matches!(fault, Fault::Comment), &body).await;
    let outcome = f.submit(key).await;
    f.remove_review_fault().await;
    assert!(outcome.is_err());
    assert_eq!(f.totals().await, (2, 1));
    assert_eq!(f.counts().await, (2, 2));
    assert!(f.opinion(key).await.unwrap().is_none());
    assert!(f.opinion(other).await.unwrap().unwrap().review() == expected.review());
    assert_eq!(
        f.auth
            .current(f.owner.principal().principal_id)
            .await
            .policy
            .membership
            .status,
        MembershipStatus::Active
    );
    f.unchanged(&task, 1).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_immediate_comment_substitution() {
    assert_rollback(Fault::Comment).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_deferred_other_opinion() {
    assert_rollback(Fault::Other).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_deferred_owner_membership() {
    assert_rollback(Fault::Membership).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_deferred_same_revision_manifest() {
    assert_rollback(Fault::Manifest).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_exact_invitation_delta_on_issue() {
    for invited in [true, false] {
        let f = Fixture::ready().await;
        let task = f.create(vec![]).await;
        let key = id();
        // A deferred change must neither cancel a requested invitation nor add one to a share.
        let command = if invited {
            format!(
                "DELETE FROM {}.{REVIEWS} WHERE delegation_id=NEW.delegation_id;",
                f.namespace
            )
        } else {
            format!(
                "INSERT INTO {}.{REVIEWS}(delegation_id,binding)
                     VALUES(NEW.delegation_id,decode(repeat('00',32),'hex'));",
                f.namespace
            )
        };
        f.deferred(&format!(
            "{command} IF NOT FOUND THEN RAISE EXCEPTION 'missed'; END IF;"
        ))
        .await;
        let outcome = if invited {
            f.auth
                .source
                .issue_session_review_invitation(
                    &f.auth.learner_token,
                    &f.issue_workspace,
                    key,
                    f.intent(&task.task),
                )
                .await
        } else {
            f.issue(key, f.intent(&task.task)).await
        };
        assert!(f.remove_fault().await);
        assert!(outcome.is_err());
        assert_eq!(f.totals().await, (0, 0));
        assert_eq!(f.counts().await, (0, 0));
        f.cleanup().await;
    }
}
