//! Chrome drives the actual pages. The only substituted layer is HTTP transport:
//! pass each intercepted browser request over private stdio to the Axum router.
//! No application database, external listener, login or TLS acceptance is involved.
use super::{
    fixture::{manifest, snapshot, Fixture},
    query,
    support::{ordinary_members, provision_messages, provision_reads, Harness, LEDGER},
    Row,
};
use axum::{
    body::{to_bytes, Body},
    http::{header, HeaderValue, Request},
    Router,
};
use cyanrex_engine::{
    platform_host::PlatformReviewRoster, platform_http::build_platform_review_router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::Command,
    time::timeout,
};
use tower::ServiceExt;

#[tokio::test]
#[ignore = "requires disposable PostgreSQL, explicit Playwright and Chrome"]
async fn postgres_platform_review_browser_two_sessions() {
    // Each scenario gets an independent database, ledger, browser contexts and message budget.
    browser_case(false, false, Conversation::Disabled).await;
    browser_case(true, false, Conversation::Disabled).await;
    browser_case(true, true, Conversation::Disabled).await;
    browser_case(false, false, Conversation::Progress).await;
    browser_case(false, false, Conversation::Discussion).await;
}

enum Conversation {
    Disabled,
    Progress,
    Discussion,
}

async fn browser_case(listed: bool, revoke_from_outbox: bool, conversation: Conversation) {
    let threads = !matches!(conversation, Conversation::Disabled);
    let messages = matches!(conversation, Conversation::Discussion);
    Fixture::checked(move |f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let origin = f.config().origin();
            let app = if listed {
                let choices = vec![
                    (h.participants()[0], "First reviewer".into()),
                    (pair[1], "审阅人二".into()),
                ];
                h.roster_router(PlatformReviewRoster::new(pair[0], choices).unwrap())
                    .await
            } else {
                let mut commands = h.commands(pair, origin);
                if threads {
                    commands = commands.with_activity_threads(provision_reads(f).await).unwrap();
                }
                if messages {
                    let (texts, receipts) = provision_messages(f).await;
                    commands = commands.with_thread_messages(texts, receipts).unwrap();
                }
                build_platform_review_router(
                    h.storage().await,
                    h.binding(&h.ledger, pair),
                    commands,
                )
                .unwrap()
            };
            let minutes = h.artifact(1, "记录 • Minutes".as_bytes()).await;
            let task = h
                .task_manifest(1, 1, manifest("Meeting", vec![minutes.reference.clone()]))
                .await;
            h.revise(&minutes, b"Not shared").await;
            let mut intent = h.intent(&task).await;
            intent["reviewer_id"] = json!(pair[1].principal().principal_id);
            let before = h.ledger_snapshot().await;
            let rows = snapshot(f).await;
            let files = h.files();
            // Only synthetic ordinary-member Sessions, never the fixture administrator.
            let config = json!({
                "origin": origin, "intent": intent, "owner": h.tokens[1], "reviewer": h.tokens[2],
                "listed": listed, "revokeFromOutbox": revoke_from_outbox, "threads":threads,
                "messages": messages
            });
            timeout(Duration::from_secs(90), drive(app, config))
                .await
                .expect("review browser deadline exceeded");
            let expected = if messages { [1,1,2,1,0] } else { [1,1,2,1,1] };
            let after = h.check_ledger(expected).await;
            if messages {
                // The two text acknowledgements never consume an invitation or file an opinion.
                let opinions = query(&format!("SELECT count(review_id) FROM {LEDGER}.collaboration_delegated_reviews"))
                    .fetch_one(f.owner()).await.unwrap().get::<i64,_>(0);
                assert_eq!(opinions, 0);
                for (table, column, count) in [("messages","sender_id",2),("receipts","actor_id",2),("reads","actor_id",0)] {
                    let row = query(&format!("SELECT count(*), count(DISTINCT {column}) FROM {LEDGER}.collaboration_review_thread_{table}"))
                        .fetch_one(f.owner()).await.unwrap();
                    assert_eq!((row.get::<i64,_>(0),row.get::<i64,_>(1)),(count,count));
                }
            } else if threads {
                let count = query(&format!("SELECT count(DISTINCT actor_id) FROM {LEDGER}.collaboration_review_thread_reads"))
                    .fetch_one(f.owner()).await.unwrap().get::<i64,_>(0);
                assert_eq!(count,2);
            }
            assert!(before.last() == after.last());
            assert!(rows == snapshot(f).await && files == h.files());
            h.finish().await;
        })
    })
    .await;
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BrowserRequest {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: String,
}

async fn exchange(app: &Router, request: BrowserRequest) -> Value {
    let mut builder = Request::builder()
        .method(request.method.as_str())
        .uri(request.path);
    for (name, value) in request.headers {
        let mut field = HeaderValue::from_str(&value).unwrap();
        field.set_sensitive(true);
        builder = builder.header(name, field);
    }
    let req = builder.body(Body::from(request.body)).unwrap();
    let response = app.clone().oneshot(req).await.unwrap();
    let status = response.status().as_u16();
    assert!(!response.headers().contains_key(header::SET_COOKIE));
    assert_eq!(response.headers()["cache-control"], "no-store");
    let headers: serde_json::Map<_, _> = response
        .headers()
        .iter()
        .map(|(name, value)| (name.to_string(), json!(value.to_str().unwrap())))
        .collect();
    let bytes = to_bytes(response.into_body(), 128 * 1024).await.unwrap();
    let body = std::str::from_utf8(&bytes).unwrap();
    json!({"status":status, "headers":headers, "body":body})
}

async fn drive(app: Router, config: Value) {
    let mut command = Command::new("node");
    // Do not inherit the test database URL or CI credentials in Node or Chrome.
    command.env_clear();
    for key in [
        "PATH",
        "HOME",
        "TMPDIR",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "XDG_DATA_HOME",
    ] {
        if let Some(value) = env::var_os(key) {
            command.env(key, value);
        }
    }
    for key in ["CYANREX_PLAYWRIGHT_MODULE", "CYANREX_CHROMIUM_PATH"] {
        let file = env::var_os(key).expect("explicit browser dependencies required");
        assert!(Path::new(&file).is_absolute() && Path::new(&file).is_file());
        command.env(key, file);
    }
    let mut child = command
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../scripts/tests/reviewReceipt.live.mjs"
        ))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .expect("review browser startup failed");
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let mut reply = config;
    for _ in 0..64 {
        input
            .write_all(format!("{reply}\n").as_bytes())
            .await
            .unwrap();
        let mut line = Vec::new();
        (&mut output)
            .take(128 * 1024)
            .read_until(b'\n', &mut line)
            .await
            .unwrap();
        assert!(
            line.ends_with(b"\n"),
            "missing or oversized review browser message"
        );
        if line == b"done\n" {
            drop(input);
            assert!(
                child.wait().await.unwrap().success(),
                "review browser failed"
            );
            return;
        }
        // Accept only fixed phase names. No Playwright error, response or assertion
        // detail belongs in test output.
        for phase in [
            "setup",
            "invitation",
            "open",
            "question",
            "reply",
            "refresh",
            "reopen",
            "revoked-thread",
            "attachment",
            "submit",
            "opinion",
            "accept",
            "acceptance",
            "revoke",
            "inventory",
        ] {
            if line.strip_suffix(b"\n") == Some(phase.as_bytes()) {
                panic!("review browser failed at {phase}");
            }
        }
        let request = serde_json::from_slice(&line)
            .unwrap_or_else(|_| panic!("invalid review browser request"));
        reply = exchange(&app, request).await;
    }
    panic!("review browser request limit exceeded");
}
