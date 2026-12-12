use data_encoding::HEXLOWER;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

const TEST_AGENT_TOKEN: &str = "test-runner-agent-token-32-bytes-minimum";

fn agent_registration_body() -> String {
    serde_json::json!({
        "agent_id": "lab-vm-01",
        "protocol_version": 1,
        "agent_version": "0.2.0",
        "isolation": "virtual_machine",
        "max_concurrent": 2,
        "capabilities": ["bpftool", "btf", "clang_check", "ringbuf"],
        "labels": {"room": "a", "arch": "x86_64"}
    })
    .to_string()
}

fn agent_signature(
    credential: &str,
    method: &str,
    path: &str,
    agent_id: &str,
    timestamp: &str,
    nonce: &str,
    body: &[u8],
) -> String {
    let body_hash = HEXLOWER.encode(&Sha256::digest(body));
    let canonical = format!(
        "CYANREX-RUNNER-V1\n{method}\n{path}\n{agent_id}\n{timestamp}\n{nonce}\n{body_hash}"
    );
    let mut mac = Hmac::<Sha256>::new_from_slice(credential.as_bytes()).unwrap();
    mac.update(canonical.as_bytes());
    HEXLOWER.encode(&mac.finalize().into_bytes())
}

#[tokio::test]
async fn runner_agent_registration_requires_bearer_token() {
    let app = build_router(test_state());

    let unauthorized = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/runner/agent/register")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(agent_registration_body()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);

    let inventory = app
        .oneshot(
            Request::builder()
                .uri("/runner/agents")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(inventory.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn runner_agent_registration_rejects_oversized_payloads() {
    let app = build_router(test_state());
    let body = serde_json::json!({
        "agent_id": "lab-vm-oversized",
        "protocol_version": 1,
        "agent_version": "0.2.0",
        "isolation": "virtual_machine",
        "max_concurrent": 1,
        "capabilities": ["bpftool"],
        "labels": {"oversized": "x".repeat(70 * 1024)}
    });
    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/runner/agent/register")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::AUTHORIZATION, format!("Bearer {TEST_AGENT_TOKEN}"))
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn runner_agent_can_register_heartbeat_and_appear_in_admin_inventory() {
    use cyanrex_engine::{
        models::runner_agent::{
            RunnerAgentInventory, RunnerAgentRegistrationResponse, RunnerAgentView,
        },
        timestamp::UtcTimestamp,
    };
    use std::time::SystemTime;

    let state = test_state();
    let app = build_router(state.clone());
    let authorization = format!("Bearer {TEST_AGENT_TOKEN}");

    let registration_before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let registered = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/runner/agent/register")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::AUTHORIZATION, &authorization)
                .body(Body::from(agent_registration_body()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(registered.status(), StatusCode::OK);
    assert_eq!(
        registered.headers().get(header::CACHE_CONTROL).unwrap(),
        "no-store"
    );
    let body = registered.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    let typed_registration: RunnerAgentRegistrationResponse =
        serde_json::from_slice(&body).unwrap();
    let registration_after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    assert_eq!(json.as_object().unwrap().len(), 17);
    assert!(json.get("agent").is_none());
    let mut agent_fields = json.clone();
    agent_fields.as_object_mut().unwrap().remove("credential");
    agent_fields
        .as_object_mut()
        .unwrap()
        .remove("signature_scheme");
    assert_eq!(
        serde_json::to_value(&typed_registration.agent).unwrap(),
        agent_fields
    );
    assert!(registration_before <= typed_registration.agent.registered_at);
    assert!(typed_registration.agent.registered_at <= registration_after);
    assert_eq!(
        typed_registration.agent.registered_at,
        typed_registration.agent.last_seen_at
    );
    let registered_span =
        typed_registration.agent.expires_at - typed_registration.agent.last_seen_at;
    assert!(registered_span.to_std().unwrap() > std::time::Duration::ZERO);
    for field in ["registered_at", "last_seen_at", "expires_at"] {
        let parsed: UtcTimestamp = json[field].as_str().unwrap().parse().unwrap();
        assert_eq!(json[field], parsed.to_utc_string());
    }
    assert_eq!(json["agent_id"], "lab-vm-01");
    assert_eq!(json["state"], "healthy");
    assert_eq!(json["isolation"], "virtual_machine");
    assert_eq!(json["signature_scheme"], "hmac-sha256-v1");
    let credential = json["credential"].as_str().unwrap().to_string();
    assert_eq!(credential.len(), 64);

    let heartbeat_body = serde_json::json!({
        "agent_id": "lab-vm-01",
        "state": "degraded",
        "active_jobs": 1,
        "available_slots": 1,
        "kernel_release": "6.8.0-lab",
        "message": "classroom warmup"
    })
    .to_string();
    let timestamp = time::OffsetDateTime::now_utc().unix_timestamp().to_string();
    let nonce = format!("nonce-{}", uuid::Uuid::new_v4().simple());
    let signature = agent_signature(
        &credential,
        "POST",
        "/runner/agent/heartbeat",
        "lab-vm-01",
        &timestamp,
        &nonce,
        heartbeat_body.as_bytes(),
    );
    let heartbeat_before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let heartbeat = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/runner/agent/heartbeat")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-cyanrex-agent-id", "lab-vm-01")
                .header("x-cyanrex-agent-timestamp", timestamp)
                .header("x-cyanrex-agent-nonce", nonce)
                .header("x-cyanrex-agent-signature", signature)
                .body(Body::from(heartbeat_body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(heartbeat.status(), StatusCode::OK);
    let heartbeat_body = heartbeat.into_body().collect().await.unwrap().to_bytes();
    let heartbeat_json: Value = serde_json::from_slice(&heartbeat_body).unwrap();
    let typed_heartbeat: RunnerAgentView = serde_json::from_slice(&heartbeat_body).unwrap();
    let heartbeat_after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    assert_eq!(heartbeat_json.as_object().unwrap().len(), 15);
    assert_eq!(
        serde_json::to_value(&typed_heartbeat).unwrap(),
        heartbeat_json
    );
    assert_eq!(
        typed_heartbeat.registered_at,
        typed_registration.agent.registered_at
    );
    assert!(
        heartbeat_before <= typed_heartbeat.last_seen_at
            && typed_heartbeat.last_seen_at <= heartbeat_after
    );
    assert_eq!(
        typed_heartbeat.expires_at - typed_heartbeat.last_seen_at,
        registered_span
    );
    assert_eq!(heartbeat_json["state"], "degraded");
    assert_eq!(heartbeat_json["kernel_release"], "6.8.0-lab");
    assert_eq!(heartbeat_json["message"], "classroom warmup");

    let otp = state
        .auth_service
        .generate_current_totp_for_user("admin")
        .expect("default admin otp should be available");
    let cookie = login_and_get_session_cookie(&app, &otp).await;
    let inventory_before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let inventory = app
        .oneshot(
            Request::builder()
                .uri("/runner/agents")
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(inventory.status(), StatusCode::OK);
    let body = inventory.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    let typed_inventory: RunnerAgentInventory = serde_json::from_slice(&body).unwrap();
    let inventory_after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    assert_eq!(json.as_object().unwrap().len(), 5);
    assert_eq!(serde_json::to_value(&typed_inventory).unwrap(), json);
    assert!(
        inventory_before <= typed_inventory.generated_at
            && typed_inventory.generated_at <= inventory_after
    );
    assert_eq!(typed_inventory.agents.len(), 1);
    assert_eq!(
        serde_json::to_value(&typed_inventory.agents[0]).unwrap(),
        heartbeat_json
    );
    assert_eq!(
        json["generated_at"],
        typed_inventory.generated_at.to_utc_string()
    );
    assert_eq!(json["enabled"], true);
    assert_eq!(json["total_agents"], 1);
    assert_eq!(json["online_agents"], 1);
    assert_eq!(json["agents"][0]["state"], "degraded");
    assert_eq!(json["agents"][0]["active_jobs"], 1);
}
