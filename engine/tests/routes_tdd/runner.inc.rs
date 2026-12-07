#[tokio::test]
async fn runner_status_requires_auth_and_reports_shared_kernel_boundary() {
    let state = test_state();
    let app = build_router(state.clone());

    let unauthorized = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/runner/status")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);

    let otp = state
        .auth_service
        .generate_current_totp_for_user("admin")
        .expect("default admin otp should be available");
    let cookie = login_and_get_session_cookie(&app, &otp).await;
    let response = app
        .oneshot(
            Request::builder()
                .uri("/runner/status")
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["mode"], "local_process");
    assert_eq!(json["isolation"], "shared_kernel");
    assert_eq!(json["active_total"], 0);
    assert_eq!(json["active_for_current_user"], 0);
    assert!(json["max_concurrent"].as_u64().unwrap_or_default() >= 1);
    assert!(
        json["execution_timeout_seconds"]
            .as_u64()
            .unwrap_or_default()
            >= 5
    );
}

#[tokio::test]
async fn runner_overview_is_admin_only() {
    let state = test_state();
    let app = build_router(state.clone());
    let otp = state
        .auth_service
        .generate_current_totp_for_user("admin")
        .expect("default admin otp should be available");
    let admin_cookie = login_and_get_session_cookie(&app, &otp).await;

    for path in ["/runner/overview", "/runner/agents", "/runner/jobs"] {
        let allowed = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(path)
                    .header(header::COOKIE, &admin_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(allowed.status(), StatusCode::OK, "admin path: {path}");
    }

    register_user(&app, "runner-student", "student-pass-123").await;
    let student_otp = state
        .auth_service
        .generate_current_totp_for_user("runner-student")
        .expect("student otp should exist");
    let student_cookie =
        login_for_user(&app, "runner-student", "student-pass-123", &student_otp).await;
    for path in ["/runner/overview", "/runner/agents", "/runner/jobs"] {
        let forbidden = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(path)
                    .header(header::COOKIE, &student_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            forbidden.status(),
            StatusCode::FORBIDDEN,
            "student path: {path}"
        );
    }
}

#[tokio::test]
async fn runner_active_lease_overview_keeps_wire_times_and_teacher_only_visibility() {
    use cyanrex_engine::{models::ebpf::EbpfRuntimeBackend, timestamp::UtcTimestamp};

    let state = test_state();
    let app = build_router(state.clone());
    let lease = state
        .runner_manager
        .try_acquire("synthetic-lease-owner", EbpfRuntimeBackend::Aya)
        .unwrap();
    let expected = serde_json::to_value(state.runner_manager.overview()).unwrap();
    let otp = state
        .auth_service
        .generate_current_totp_for_user("admin")
        .unwrap();
    let teacher_cookie = login_and_get_session_cookie(&app, &otp).await;
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/runner/overview")
                .header(header::COOKIE, &teacher_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let actual: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(actual, expected);
    assert_eq!(actual.as_object().unwrap().len(), 2);
    let views = actual["active_leases"].as_array().unwrap();
    assert_eq!(views.len(), 1);
    assert_eq!(views[0].as_object().unwrap().len(), 5);
    assert_eq!(views[0]["runner_id"], lease.runner_id());
    assert_eq!(views[0]["username"], "synthetic-lease-owner");
    assert_eq!(views[0]["runtime_backend"], "aya");
    let started_at: UtcTimestamp = views[0]["started_at"].as_str().unwrap().parse().unwrap();
    let deadline: UtcTimestamp = views[0]["deadline"].as_str().unwrap().parse().unwrap();
    assert_eq!(views[0]["started_at"], started_at.to_utc_string());
    assert_eq!(views[0]["deadline"], deadline.to_utc_string());
    assert_eq!(
        (deadline - started_at).to_std().unwrap(),
        state.runner_manager.execution_timeout()
    );

    register_user(&app, "lease-view-student", "student-pass-123").await;
    let otp = state
        .auth_service
        .generate_current_totp_for_user("lease-view-student")
        .unwrap();
    let student_cookie = login_for_user(&app, "lease-view-student", "student-pass-123", &otp).await;
    for (cookie, status) in [
        (None, StatusCode::UNAUTHORIZED),
        (Some(student_cookie), StatusCode::FORBIDDEN),
    ] {
        let mut request = Request::builder().uri("/runner/overview");
        if let Some(cookie) = cookie {
            request = request.header(header::COOKIE, cookie);
        }
        let response = app
            .clone()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), status);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        let denied: Value = serde_json::from_slice(&body).unwrap();
        assert!(denied.get("active_leases").is_none());
        assert!(denied.get("started_at").is_none());
        assert!(denied.get("deadline").is_none());
    }
    drop(lease);
    assert_eq!(
        state
            .runner_manager
            .status_for("synthetic-lease-owner")
            .active_total,
        0
    );
}
