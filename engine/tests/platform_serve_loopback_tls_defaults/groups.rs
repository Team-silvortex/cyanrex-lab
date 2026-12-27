//! Exercise the real TLS branch with trust local to this one test client.
use super::{certificates::Certificates, child, kernel, support::*};
use data_encoding::HEXLOWER;
use reqwest::{Certificate, Client, StatusCode};
use ring::signature::{Ed25519KeyPair, KeyPair};
use serde_json::{json, Value};
use std::{
    process::{Command, Stdio},
    time::Duration,
};

#[test]
fn independent_group_host_uses_the_requested_tls_identity_and_only_the_group_api() {
    Fixture::checked(|f| {
        let pair = Ed25519KeyPair::from_seed_unchecked(&[17; 32]).unwrap();
        let founder = HEXLOWER.encode(pair.public_key().as_ref());
        let bind = address();
        let origin = format!("https://{bind}");
        let authority = uuid::Uuid::new_v4();
        let document =
            json!({"schema_version":1,"origin":origin,"authority":authority,"founder":founder});
        let config = input(f, "group.json", &document);
        let cert = Certificates::generate(&f.path("."), bind.ip());
        let original = cert.bytes();
        let mut init = f.arguments(&config);
        init[0] = "init-groups".into();
        init[7] = "--group-config".into();
        let created = run(f, &init);
        assert!(!created.timed_out && created.output.status.success());
        let mut args = arguments(f, &config, bind, &cert.certificate, &cert.key);
        args[7] = "--group-config".into();
        args.push("--session-ui".into());
        let mut command = Command::new(env!("CARGO_BIN_EXE_cyanrex-platform"));
        command
            .args(args)
            .env_clear()
            .current_dir(f.path("."))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        kernel::clear_child_capabilities(&mut command);
        let mut process = child::Running::spawn(&mut command);
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async {
                assert!(process.ready().await);
                let base = || {
                    Client::builder()
                        .no_proxy()
                        .http1_only()
                        .https_only(true)
                        .timeout(Duration::from_secs(5))
                        .redirect(reqwest::redirect::Policy::none())
                };
                let page = format!("{origin}/platform/");
                assert!(base()
                    .build()
                    .unwrap()
                    .get(&page)
                    .send()
                    .await
                    .is_err_and(|e| e.is_connect()));
                let client = base()
                    .add_root_certificate(Certificate::from_pem(&cert.ca).unwrap())
                    .build()
                    .unwrap();
                let shell = client.get(&page).send().await.unwrap();
                assert_eq!(shell.status(), StatusCode::OK);
                assert_eq!(shell.headers()["cache-control"], "no-store");
                assert!(shell
                    .text()
                    .await
                    .unwrap()
                    .contains("/platform/groups/app.js"));
                check_group_assets(&client, &page).await;
                let absent = client
                    .get(format!("{page}v1/session"))
                    .send()
                    .await
                    .unwrap();
                assert_eq!(absent.status(), StatusCode::NOT_FOUND);
                let challenge = format!("{page}groups/challenge");
                let bad = client
                    .post(&challenge)
                    .header("origin", format!("http://{bind}"))
                    .json(&json!({"actor":founder}))
                    .send()
                    .await
                    .unwrap();
                assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
                let reply = client
                    .post(&challenge)
                    .header("origin", &origin)
                    .json(&json!({"actor":founder}))
                    .send()
                    .await
                    .unwrap();
                assert_eq!(reply.status(), StatusCode::OK);
                let data: Value = reply.json().await.unwrap();
                assert_eq!(data["authority"], authority.to_string());
                assert_eq!(data["origin"], origin);
                let payload = json!({"kind":"home"}).to_string();
                let scope = json!([
                    "cyanrex.group",
                    1,
                    origin,
                    authority,
                    founder,
                    data["nonce"],
                    payload
                ]);
                let sig = pair.sign(scope.to_string().as_bytes());
                let result = client
                    .post(format!("{page}groups/request"))
                    .header("origin", &origin)
                    .json(
                        &json!({"actor":founder,"nonce":data["nonce"],"payload":payload,
                    "signature":HEXLOWER.encode(sig.as_ref())}),
                    )
                    .send()
                    .await
                    .unwrap();
                assert_eq!(result.status(), StatusCode::OK);
                assert!(!result.headers().contains_key("set-cookie"));
                let home: Value = result.json().await.unwrap();
                assert_eq!(
                    home,
                    json!({"actor":founder,"can_create":true,"groups":[],"invitations":[]})
                );
                assert!(child::stopped(&process.stop().await));
            });
        assert!(cert.unchanged(&original));
    });
}

async fn check_group_assets(client: &Client, page: &str) {
    for module in [
        "identity",
        "session",
        "controls",
        "lobby",
        "discussion",
        "members",
    ] {
        let url = format!("{page}groups/{module}.js");
        let script = client
            .get(&url)
            .header("sec-fetch-site", "same-origin")
            .header("sec-fetch-dest", "script")
            .send()
            .await
            .unwrap();
        assert_eq!(script.status(), StatusCode::OK, "{module}");
        assert_eq!(
            script.headers()["content-type"],
            "text/javascript; charset=utf-8"
        );
        assert_eq!(script.headers()["cache-control"], "no-store");
        assert!(!script.headers().contains_key("set-cookie"));
        assert!(!script.bytes().await.unwrap().is_empty());
        let foreign = client
            .get(&url)
            .header("sec-fetch-site", "cross-site")
            .send()
            .await
            .unwrap();
        assert_eq!(foreign.status(), StatusCode::FORBIDDEN, "{module}");
    }
    for source in ["drafts", "handoff"] {
        let url = format!("{page}groups/{source}.js");
        let response = client.get(url).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{source}");
    }
}
