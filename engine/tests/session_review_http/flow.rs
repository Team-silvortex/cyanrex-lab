use super::*;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_manual_approval() {
    let f = Fixture::install(false).await;
    let (owner, reviewer) = (&f.auth.learner_token, &f.auth.target_token);
    let task = f
        .auth
        .source
        .create_session_manual_task(owner, &f.task_workspace, id(), "Meeting minutes")
        .await
        .unwrap();
    let app = f.router();
    let key = f.invite(&app, &task).await;
    let opened = f.post(&app, reviewer, "open", &grant(key), S::OK).await;
    assert!(opened["task_id"] == json!(task.reference.task_id));
    assert!(opened["task_revision"] == json!(task.revision));
    assert!(opened["title"] == task.title);
    assert!(opened["owner_id"] == json!(f.owner.principal().principal_id));
    assert!(opened["review_state"] == "invited" && opened["policy"] == json!(policy()));
    assert!(opened.get("definition") == Some(&Value::Null));
    assert!(opened.get("manifest") == Some(&Value::Null));
    assert!(opened["inputs"] == json!([]));

    f.post(&app, owner, "opinion", &grant(key), S::NOT_FOUND)
        .await;
    let body = submit(key);
    let submitted = f.post(&app, reviewer, "submit", &body, S::OK).await;
    let reopened = f.post(&app, reviewer, "open", &grant(key), S::OK).await;
    assert!(reopened["review_state"] == "submitted" && reopened["policy"] == json!(policy()));
    for name in ["review_id", "comment", "verdict", "accepted_at"] {
        assert!(reopened.get(name).is_none());
    }
    f.post(&app, reviewer, "submit", &body, S::CONFLICT).await;
    let opinion = f.post(&app, owner, "opinion", &grant(key), S::OK).await;
    assert!(submitted == opinion);
    assert!(opinion["reviewer_id"] == json!(f.reviewer.principal().principal_id));
    assert!(opinion["verdict"] == "approved" && opinion["comment"] == body["comment"]);
    assert!(
        opinion["task_id"] == json!(task.reference.task_id)
            && opinion["task_revision"] == json!(task.revision)
    );
    assert!(opinion["policy"] == json!(policy()) && opinion["review_revision"] == 1);
    let selectors = decision(&opinion);
    assert_eq!(f.approvals().await, 0);
    f.post(&app, owner, "acceptance", &selectors, S::NOT_FOUND)
        .await;
    let request = confirm(selectors.clone());
    let accepted = f.post(&app, owner, "accept", &request, S::OK).await;
    assert!(decision(&accepted) == selectors && !accepted["accepted_at"].is_null());
    f.post(&app, owner, "accept", &request, S::CONFLICT).await;
    let inspected = f.post(&app, owner, "acceptance", &selectors, S::OK).await;
    assert!(accepted == inspected);
    assert_eq!(f.approvals().await, 1);
    assert_eq!(f.counts().await, (1, 1));
    assert!(
        f.work
            .base
            .tasks
            .get(task.reference, task.owner)
            .await
            .unwrap()
            == Some(task)
    );
    drop(app);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_ordered_inputs() {
    let f = Fixture::ready().await;
    let (owner, reviewer) = (&f.auth.learner_token, &f.auth.target_token);
    let agenda = f.artifact(b"Agenda").await;
    let minutes = f.artifact(b"Minutes").await;
    let mut pins = [(agenda, "QWdlbmRh"), (minutes, "TWludXRlcw==")];
    pins.sort_by_key(|(pin, _)| std::cmp::Reverse(pin.artifact_id.as_uuid()));
    let task = f
        .create(pins.iter().map(|(p, _)| p.clone()).collect())
        .await;
    let app = f.router();
    let key = f.invite(&app, &task.task).await;
    f.auth
        .source
        .revise_session_artifact(
            owner,
            &f.artifact_workspace,
            &pins[0].0,
            id(),
            input_fixture::draft(b"Unshared replacement"),
        )
        .await
        .unwrap();
    let opened = f.post(&app, reviewer, "open", &grant(key), S::OK).await;
    assert!(opened.get("definition") == Some(&Value::Null));
    assert!(opened["manifest"] == json!(task.manifest));
    let inputs = opened["inputs"].as_array().unwrap();
    assert_eq!(inputs.len(), 2);
    for (input, (reference, encoded)) in inputs.iter().zip(pins) {
        let mut expected = pin(&reference);
        expected["bytes_base64"] = json!(encoded);
        assert!(input == &expected);
    }
    f.unchanged(&task, 1).await;
    drop(app);
    f.cleanup().await;
    assert_catalog_open().await;
    assert_binary_open().await;
}

async fn assert_binary_open() {
    let f = Fixture::configured(Some(2), None).await;
    let owner = &f.auth.learner_token;
    let draft = ArtifactDraft::new(
        "sample.data".parse().unwrap(),
        "Binary",
        "application/octet-stream",
        vec![0, 255, 3],
    )
    .unwrap();
    let revision = f
        .auth
        .source
        .create_session_artifact(owner, &f.artifact_workspace, id(), id(), draft)
        .await
        .unwrap();
    let task = f
        .work
        .base
        .create(owner, vec![revision.reference.clone()])
        .await;
    let app = f.router();
    let key = f.invite(&app, &task).await;
    let opened = f
        .post(&app, &f.auth.target_token, "open", &grant(key), S::OK)
        .await;
    let mut expected = pin(&revision.reference);
    expected["bytes_base64"] = json!("AP8D");
    assert!(opened["inputs"] == json!([expected]));
    assert!(opened.get("manifest") == Some(&Value::Null));
    drop(app);
    f.cleanup().await;
}

async fn assert_catalog_open() {
    // An attachment-free catalog Task can carry the instructions entirely in its definition.
    let (catalog, reference) = support::catalog("Meeting notes");
    let expected = catalog.get(&reference).unwrap().clone();
    let mut other = expected.clone();
    other.reference.version = 2.try_into().unwrap();
    other.summary = "Unshared alternative instructions".into();
    let catalog =
        TaskDefinitionCatalog::new(reference.package.clone(), vec![other, expected.clone()])
            .unwrap();
    let f = Fixture::configured(Some(3), Some(&catalog)).await;
    let tasks = SessionCatalogTaskContentWorkspace::from_definitions(
        &f.task_schema,
        scope(),
        f.artifact_workspace.clone(),
        &catalog,
    )
    .unwrap();
    let task = f
        .auth
        .source
        .create_session_catalog_content_task(
            &f.auth.learner_token,
            &tasks,
            id(),
            &reference,
            content::manifest("Planning", vec![]),
        )
        .await
        .unwrap();
    let app = f.router();
    let key = f.invite(&app, &task.task).await;
    let opened = f
        .post(&app, &f.auth.target_token, "open", &grant(key), S::OK)
        .await;
    assert!(opened["title"] == "Planning" && opened["inputs"] == json!([]));
    assert!(opened["definition"] == json!(expected));
    assert!(!opened
        .to_string()
        .contains("Unshared alternative instructions"));
    drop((app, tasks));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_read_only_revocation() {
    let f = Fixture::ready().await;
    let (owner, reviewer) = (&f.auth.learner_token, &f.auth.target_token);
    let task = f.create(vec![f.artifact(b"Shared notes").await]).await;
    let app = f.router();
    let key = id();
    let request = f.invitation(&task.task, key);
    f.post(&app, owner, "share", &request, S::CREATED).await;
    let opened = f.post(&app, reviewer, "open", &grant(key), S::OK).await;
    assert!(opened["review_state"] == "read_only" && opened.get("policy") == Some(&Value::Null));
    f.post(&app, reviewer, "submit", &submit(key), S::NOT_FOUND)
        .await;
    f.post(&app, owner, "opinion", &grant(key), S::NOT_FOUND)
        .await;
    f.post(&app, reviewer, "revoke", &confirm(grant(key)), S::NOT_FOUND)
        .await;
    f.refused(
        &app,
        command("revoke", owner, &grant(key)),
        S::BAD_REQUEST,
        "invalid_request",
    )
    .await;
    assert_eq!(f.counts().await, (1, 1));
    f.post(&app, owner, "revoke", &confirm(grant(key)), S::OK)
        .await;
    for revision in [1, 2] {
        let mut query = grant(key);
        query["delegation_revision"] = json!(revision);
        f.post(&app, reviewer, "open", &query, S::NOT_FOUND).await;
    }
    assert_eq!(f.counts().await, (1, 2));
    assert_eq!(
        f.get(key).await.unwrap().state(),
        ReviewDelegationState::Revoked
    );
    drop(app);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_participants() {
    let f = Fixture::ready().await;
    let (owner, reviewer, manager) = (
        &f.auth.learner_token,
        &f.auth.target_token,
        &f.auth.manager_token,
    );
    let task = f.create(vec![]).await;
    let app = f.router();
    let other_owner = f.route(
        ReviewParticipantRef::new(f.owner.principal(), id()),
        f.reviewer,
    );
    let other_reviewer = f.route(
        f.owner,
        ReviewParticipantRef::new(f.reviewer.principal(), id()),
    );
    for token in [reviewer, manager] {
        f.post(
            &app,
            token,
            "invite",
            &f.invitation(&task.task, id()),
            S::NOT_FOUND,
        )
        .await;
    }
    assert_eq!(f.counts().await, (0, 0));
    let key = f.invite(&app, &task.task).await;
    for token in [owner, manager] {
        f.post(&app, token, "open", &grant(key), S::NOT_FOUND).await;
        f.post(&app, token, "submit", &submit(key), S::NOT_FOUND)
            .await;
    }
    for route in [&other_owner, &other_reviewer] {
        f.post(route, reviewer, "open", &grant(key), S::NOT_FOUND)
            .await;
        f.post(route, reviewer, "submit", &submit(key), S::NOT_FOUND)
            .await;
        f.post(route, owner, "revoke", &confirm(grant(key)), S::NOT_FOUND)
            .await;
    }
    f.post(&app, reviewer, "open", &grant(key), S::OK).await;
    let opinion = f.post(&app, reviewer, "submit", &submit(key), S::OK).await;
    let selectors = decision(&opinion);
    let request = confirm(selectors.clone());
    let others = [
        (&app, reviewer),
        (&app, manager),
        (&other_owner, owner),
        (&other_reviewer, owner),
    ];
    for (route, token) in others {
        f.post(route, token, "opinion", &grant(key), S::NOT_FOUND)
            .await;
        f.post(route, token, "accept", &request, S::NOT_FOUND).await;
    }
    assert_eq!(f.approvals().await, 0);
    f.post(&app, owner, "accept", &request, S::OK).await;
    for (route, token) in others {
        f.post(route, token, "acceptance", &selectors, S::NOT_FOUND)
            .await;
    }
    // A second live pair in the same ledger may share only its own coordinates.
    // The manager's role was insufficient above. Explicitly sharing now authorizes one read.
    let alternate = ReviewParticipantRef::new(
        f.auth.manager.principal.reference,
        f.auth.manager.account_id,
    );
    let second = f.route(f.owner, alternate);
    let other_key = id();
    let mut request = f.invitation(&task.task, other_key);
    request["reviewer_id"] = json!(alternate.principal().principal_id);
    f.refused(
        &app,
        command("share", owner, &request),
        S::BAD_REQUEST,
        "invalid_request",
    )
    .await;
    f.post(&second, owner, "share", &request, S::CREATED).await;
    f.post(&app, manager, "open", &grant(other_key), S::NOT_FOUND)
        .await;
    f.post(
        &app,
        owner,
        "revoke",
        &confirm(grant(other_key)),
        S::NOT_FOUND,
    )
    .await;
    f.post(&second, manager, "open", &grant(other_key), S::OK)
        .await;
    f.post(&second, owner, "revoke", &confirm(grant(other_key)), S::OK)
        .await;
    f.post(&app, owner, "acceptance", &selectors, S::OK).await;
    f.auth.source.logout(reviewer).await.unwrap();
    f.post(&app, reviewer, "open", &grant(key), S::UNAUTHORIZED)
        .await;
    drop((app, other_owner, other_reviewer, second));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_exact_acceptance() {
    let f = Fixture::ready().await;
    let (owner, reviewer) = (&f.auth.learner_token, &f.auth.target_token);
    let task = f.create(vec![]).await;
    let app = f.router();
    let key = f.invite(&app, &task.task).await;
    let opinion = f.post(&app, reviewer, "submit", &submit(key), S::OK).await;
    let selectors = decision(&opinion);
    f.refused(
        &app,
        command("accept", owner, &selectors),
        S::BAD_REQUEST,
        "invalid_request",
    )
    .await;
    let mut request = selectors.clone();
    request["confirm"] = json!(false);
    f.refused(
        &app,
        command("accept", owner, &request),
        S::BAD_REQUEST,
        "invalid_request",
    )
    .await;
    for (field, replacement) in [
        ("delegation_id", json!(id::<ReviewDelegationId>())),
        ("delegation_revision", json!(2)),
        ("task_id", json!(id::<TaskId>())),
        ("task_revision", json!(2)),
        ("review_id", json!(id::<ReviewId>())),
        ("review_revision", json!(2)),
        ("policy", json!({"name":"sample.review","version":2})),
    ] {
        let mut changed = selectors.clone();
        changed[field] = replacement;
        f.post(&app, owner, "accept", &confirm(changed), S::NOT_FOUND)
            .await;
    }
    assert_eq!(f.approvals().await, 0);
    f.post(&app, owner, "accept", &confirm(selectors.clone()), S::OK)
        .await;
    f.post(&app, owner, "revoke", &confirm(grant(key)), S::OK)
        .await;
    f.post(&app, owner, "acceptance", &selectors, S::NOT_FOUND)
        .await;
    f.post(&app, owner, "opinion", &grant(key), S::NOT_FOUND)
        .await;
    assert_eq!(f.approvals().await, 1);
    drop(app);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_changes_requested() {
    let f = Fixture::ready().await;
    let (owner, reviewer) = (&f.auth.learner_token, &f.auth.target_token);
    let task = f.create(vec![]).await;
    let draft = f.create(vec![]).await;
    let notes = f
        .artifact(b"Meeting minutes: next meeting on Friday.")
        .await;
    let manifest = content::manifest("Meeting minutes", vec![notes]);
    let minutes = f.replace(owner, &draft, manifest).await.unwrap();
    assert_eq!(u64::from(minutes.task.revision), 2);
    let app = f.router();
    let edit_request = "Please add the missing decision.";
    let note = "已阅纪要。\nFriday works for me.";
    for (document, verdict, comment) in [
        (&task.task, "changes_requested", edit_request),
        (&minutes.task, "commented", note),
    ] {
        let key = f.invite(&app, document).await;
        let mut edit = submit(key);
        edit["verdict"] = json!(verdict);
        edit["comment"] = json!(comment);
        let submitted = f.post(&app, reviewer, "submit", &edit, S::OK).await;
        let opinion = f.post(&app, owner, "opinion", &grant(key), S::OK).await;
        assert!(opinion == submitted);
        assert!(opinion["verdict"] == verdict && opinion["comment"] == comment);
        assert!(opinion["task_id"] == json!(document.reference.task_id));
        assert!(opinion["task_revision"] == json!(document.revision));
        assert!(opinion["reviewer_id"] == json!(f.reviewer.principal().principal_id));
        assert!(opinion["review_revision"] == 1 && opinion["policy"] == json!(policy()));
        let selectors = decision(&opinion);
        let request = confirm(selectors.clone());
        f.post(&app, owner, "accept", &request, S::NOT_FOUND).await;
        f.post(&app, owner, "acceptance", &selectors, S::NOT_FOUND)
            .await;
        let reread = f.post(&app, owner, "opinion", &grant(key), S::OK).await;
        assert!(reread == opinion);
        assert_eq!(f.approvals().await, 0);
    }
    f.unchanged(&minutes, 3).await;
    drop(app);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_unconfirmed_issue() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let app = f.router();
    // Sequence changes survive rollback, so the assertion catches any implicit retry.
    f.deferred(&format!(
        "PERFORM nextval('{}.issue_fault_hits'); RAISE EXCEPTION 'private fault';",
        f.namespace
    ))
    .await;
    let key = id();
    f.post(
        &app,
        &f.auth.learner_token,
        "invite",
        &f.invitation(&task.task, key),
        S::SERVICE_UNAVAILABLE,
    )
    .await;
    assert!(f.remove_fault().await);
    let attempts: i64 = query("SELECT last_value FROM issue_fault_hits")
        .fetch_one(&f.ledger)
        .await
        .unwrap()
        .get(0);
    assert_eq!(attempts, 1);
    assert_eq!(f.counts().await, (0, 0));
    assert!(f.get(key).await.is_none());
    drop(app);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_http_admission() {
    let f = Fixture::ready().await;
    let owner = &f.auth.learner_token;
    let task = f.create(vec![]).await;
    for (participant, origin, capacity) in [
        (f.owner, ORIGIN, 1),
        (
            ReviewParticipantRef::new(f.reviewer.principal(), f.owner.account_id()),
            ORIGIN,
            1,
        ),
        (f.reviewer, "https://platform.example/path", 1),
        (f.reviewer, ORIGIN, 0),
        (f.reviewer, ORIGIN, 17),
    ] {
        assert!(ReviewHttpState::with_capacity(
            f.auth.source.clone(),
            f.issue_workspace.clone(),
            f.owner,
            participant,
            origin,
            capacity,
        )
        .is_err());
    }
    let state = ReviewHttpState::with_capacity(
        f.auth.source.clone(),
        f.issue_workspace.clone(),
        f.owner,
        f.reviewer,
        ORIGIN,
        1,
    )
    .unwrap();
    let app = build_review_router(state.clone());
    let sibling = build_review_router(state);
    let key = id();
    let request = f.invitation(&task.task, key);
    let issue = || command("invite", owner, &request);
    for header in ["origin", "x-cyanrex-platform-request"] {
        let mut req = issue();
        req.headers_mut().remove(header);
        f.refused(&app, req, S::FORBIDDEN, "request_forbidden")
            .await;
    }
    let mut foreign = issue();
    foreign
        .headers_mut()
        .insert("origin", "https://other.example".parse().unwrap());
    f.refused(&app, foreign, S::FORBIDDEN, "request_forbidden")
        .await;
    let mut no_cookie = issue();
    no_cookie.headers_mut().remove("cookie");
    f.refused(&app, no_cookie, S::UNAUTHORIZED, "invalid_session")
        .await;
    let mut duplicate = issue();
    let cookie = duplicate.headers()["cookie"].clone();
    duplicate.headers_mut().append("cookie", cookie);
    f.refused(&app, duplicate, S::UNAUTHORIZED, "invalid_session")
        .await;
    let mut get = issue();
    *get.method_mut() = axum::http::Method::GET;
    f.refused(&app, get, S::METHOD_NOT_ALLOWED, "method_not_allowed")
        .await;
    let mut oversized = issue();
    oversized
        .headers_mut()
        .insert("content-length", "1".parse().unwrap());
    *oversized.body_mut() = Body::from(vec![b' '; MAX_REVIEW_DELEGATION_JSON_BYTES + 1]);
    f.refused(&app, oversized, S::PAYLOAD_TOO_LARGE, "request_too_large")
        .await;
    let mut non_json = issue();
    non_json
        .headers_mut()
        .insert("content-type", "text/plain".parse().unwrap());
    f.refused(
        &app,
        non_json,
        S::UNSUPPORTED_MEDIA_TYPE,
        "unsupported_media_type",
    )
    .await;
    f.refused(
        &app,
        command("%69nvite", owner, &request),
        S::NOT_FOUND,
        "not_found",
    )
    .await;
    f.refused(
        &app,
        command("invite?reviewer=me", owner, &request),
        S::BAD_REQUEST,
        "invalid_request",
    )
    .await;
    f.refused(
        &app,
        command("invite/", owner, &request),
        S::NOT_FOUND,
        "not_found",
    )
    .await;
    assert_eq!(f.counts().await, (0, 0));
    let held = app.clone().oneshot(issue()).await.unwrap();
    assert_eq!(held.status(), S::CREATED);
    let other = f.invitation(&task.task, id());
    f.refused(
        &sibling,
        command("invite", owner, &other),
        S::SERVICE_UNAVAILABLE,
        "capacity_exhausted",
    )
    .await;
    assert_eq!(f.counts().await, (1, 1));
    drop(held);
    f.post(&sibling, &f.auth.target_token, "open", &grant(key), S::OK)
        .await;
    drop((app, sibling));
    f.cleanup().await;
}
