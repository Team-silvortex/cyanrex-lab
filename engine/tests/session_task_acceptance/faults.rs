use super::*;

impl Fixture {
    pub(super) async fn inject(&self, deferred: bool, body: &str) {
        self.sql("CREATE SEQUENCE accept_fault_hits").await;
        self.sql(&format!(
            "CREATE FUNCTION {}.accept_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
              {body}
              PERFORM nextval('{}.accept_fault_hits');
              RETURN NEW;
          END $$",
            self.namespace, self.namespace
        ))
        .await;
        let trigger = if deferred {
            format!(
                "CREATE CONSTRAINT TRIGGER accept_fault AFTER INSERT ON {ACCEPTANCES}
                     DEFERRABLE INITIALLY DEFERRED"
            )
        } else {
            format!("CREATE TRIGGER accept_fault BEFORE INSERT ON {ACCEPTANCES}")
        };
        self.sql(&format!(
            "{trigger} FOR EACH ROW EXECUTE FUNCTION {}.accept_fault()",
            self.namespace
        ))
        .await;
    }

    pub(super) async fn remove_accept_fault(&self) {
        self.sql(&format!("DROP TRIGGER accept_fault ON {ACCEPTANCES}"))
            .await;
        // This sequence survives rollback. The callback must actually have run.
        let hit: bool = query("SELECT is_called FROM accept_fault_hits")
            .fetch_one(&self.ledger)
            .await
            .unwrap()
            .get(0);
        assert!(hit, "acceptance did not reach the intended fault");
    }
}

enum Fault {
    Binding,
    Other,
    Opinion,
    Membership,
}

async fn assert_rollback(fault: Fault) {
    let f = Fixture::ready().await;
    let other = f.approved(&f.create(vec![]).await.task).await;
    f.accept(&other).await.unwrap().unwrap();
    let task = f.create(vec![f.artifact(b"Minutes").await]).await;
    let current = f.approved(&task.task).await;
    let body = match fault {
        Fault::Binding => {
            "NEW.binding:=set_byte(NEW.binding,0,get_byte(NEW.binding,0) # 1);".to_owned()
        }
        Fault::Other => format!(
            "DELETE FROM {}.{ACCEPTANCES} WHERE review_id='{}';
            IF NOT FOUND THEN RAISE EXCEPTION 'acceptance absent'; END IF;",
            f.namespace, other.review.review_id
        ),
        Fault::Opinion => format!(
            "UPDATE {}.collaboration_delegated_reviews
            SET comment=convert_to('Changed','UTF8') WHERE review_id=NEW.review_id;
            IF NOT FOUND THEN RAISE EXCEPTION 'opinion absent'; END IF;",
            f.namespace
        ),
        Fault::Membership => format!(
            "UPDATE {}.collaboration_memberships SET status='suspended'
             WHERE principal_id='{}' AND status='active';
             IF NOT FOUND THEN RAISE EXCEPTION 'membership absent'; END IF;",
            f.auth.base.schema,
            f.reviewer.principal().principal_id
        ),
    };
    f.inject(!matches!(fault, Fault::Binding), &body).await;
    let outcome = f.accept(&current).await;
    f.remove_accept_fault().await;
    assert!(outcome.is_err());
    assert_eq!(f.accepted_count().await, 1);
    f.check(&f.inspect(&other).await.unwrap().unwrap(), &other);
    assert!(f.inspect(&current).await.unwrap().is_none());
    let opinion = f
        .auth
        .source
        .read_session_delegated_review(
            &f.auth.learner_token,
            &f.issue_workspace,
            current.delegation_id,
            rev(1),
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(opinion.review().reference, current.review);
    assert_eq!(
        f.auth
            .current(f.reviewer.principal().principal_id)
            .await
            .policy
            .membership
            .status,
        MembershipStatus::Active
    );
    f.unchanged(&task, 2).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_immediate_binding_change() {
    assert_rollback(Fault::Binding).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_deferred_other_acceptance() {
    assert_rollback(Fault::Other).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_deferred_opinion_change() {
    assert_rollback(Fault::Opinion).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_deferred_reviewer_membership() {
    assert_rollback(Fault::Membership).await;
}
