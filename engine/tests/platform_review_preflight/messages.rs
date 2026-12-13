//! Two-way text on an explicitly enabled share, using only in-process HTTP and synthetic
//! Sessions. Command connections and the retained read-only preflight role stay separate.
use super::{
    fixture::{manifest, snapshot, within, Fixture},
    query, schema,
    support::{ordinary_members, provision_messages, provision_reads, Harness, LEDGER},
    workflow::{command, confirm},
    PgPool, PgPoolOptions, ReviewParticipantRef as Member, Row, Uuid,
};
use axum::{body::Body, http::StatusCode as S, Router};
use cyanrex_engine::{
    platform_host::PlatformReviewRoster,
    platform_http::{build_platform_review_router, build_review_router, ReviewHttpState},
    services::task_store::TaskContentStore,
};
use serde_json::{json, Value};

const SEND: &str = "send-message";
const MARK: &str = "mark-messages-read";
const MESSAGES: &str = "collaboration_review_thread_messages";
const RECEIPTS: &str = "collaboration_review_thread_receipts";

pub(super) struct Tables {
    pub(super) reads: u32,
    messages: u32,
    receipts: u32,
}

impl Tables {
    pub(super) async fn provision(f: &Fixture) -> Self {
        let reads = provision_reads(f).await;
        let (messages, receipts) = provision_messages(f).await;
        Self {
            reads,
            messages,
            receipts,
        }
    }

    pub(super) fn enable(&self, state: ReviewHttpState) -> ReviewHttpState {
        state
            .with_activity_threads(self.reads)
            .unwrap()
            .with_thread_messages(self.messages, self.receipts)
            .unwrap()
    }

    pub(super) async fn paired(&self, h: &Harness<'_>, pair: [Member; 2]) -> Router {
        build_platform_review_router(
            h.storage().await,
            h.binding(&h.ledger, pair),
            self.enable(h.commands(pair, h.f.config().origin())),
        )
        .unwrap()
    }

    async fn independent(&self, h: &Harness<'_>, pair: [Member; 2]) -> (PgPool, Router) {
        let pool = within(
            PgPoolOptions::new()
                .max_connections(1)
                .connect_with(h.f.owner().connect_options().as_ref().clone()),
        )
        .await
        .unwrap();
        query("SELECT pg_catalog.set_config('search_path',$1,false)")
            .bind(&h.f.source)
            .execute(&pool)
            .await
            .unwrap();
        let other = build_platform_review_router(
            h.storage().await,
            h.binding(&h.ledger, pair),
            self.enable(h.commands_on(pool.clone(), pair, h.f.config().origin())),
        )
        .unwrap();
        (pool, other)
    }

    pub(super) async fn listed(&self, h: &Harness<'_>, peers: &[Member]) -> Router {
        let roster = PlatformReviewRoster::new(
            h.participants()[0],
            peers
                .iter()
                .enumerate()
                .map(|(n, peer)| (*peer, format!("Peer {n}")))
                .collect(),
        )
        .unwrap();
        build_platform_review_router(
            h.storage().await,
            h.roster_binding(roster.clone()),
            self.enable(h.roster_commands(roster)),
        )
        .unwrap()
    }
}

pub(super) fn select(grant: &Value, side: &str) -> Value {
    let mut body = grant.clone();
    body["box"] = json!(side);
    body
}

pub(super) fn send(thread: &Value, text: &str) -> Value {
    let mut body = confirm(thread.clone());
    body["message_id"] = json!(Uuid::new_v4());
    body["text"] = json!(text);
    body
}

pub(super) fn through(thread: &Value, sequence: u32) -> Value {
    let mut body = confirm(thread.clone());
    body["through"] = json!(sequence);
    body
}

fn mark_share(thread: &Value) -> Value {
    let mut body = confirm(thread.clone());
    body["message"] = json!("share");
    body
}

fn page(thread: &Value) -> Value {
    json!({"schema_version":1,"box":thread["box"],"offset":0})
}

// Verify the complete message projection from this side, including the absence of any
// recipient identity or receipt metadata. A sender cannot learn the peer's read position.
pub(super) fn check(
    thread: &Value,
    request: &Value,
    system_unread: bool,
    expected: &[(&Value, bool)],
) {
    let item = &thread["item"];
    assert!(item["entry"]["delegation_id"] == request["delegation_id"]);
    assert!(item["issued_at"].is_string());
    let mut messages = vec![];
    for (index, (sent, unread)) in expected.iter().enumerate() {
        let own = sent["box"] == request["box"];
        let at = &thread["messages"][index]["sent_at"];
        assert!(at.as_str().is_some_and(|stamp| stamp.ends_with('Z')));
        assert!(!own || !unread);
        messages.push(json!({
            "sequence":index+1, "message_id":sent["message_id"], "own":own,
            "text":sent["text"], "sent_at":at,"unread":unread
        }));
    }
    assert!(
        thread
            == &json!({
                "schema_version":1, "box":request["box"], "messages":messages,
                "item":{"kind":"active","entry":item["entry"],"issued_at":item["issued_at"],
                    "reviewed_at":item["reviewed_at"],"accepted_at":item["accepted_at"],
                    "unread":system_unread, "text_unread":expected.iter().any(|(_,unread)| *unread)}
            })
    );
}

async fn view(h: &Harness<'_>, app: &Router, actor: usize, request: &Value) -> Value {
    let thread = h.call(app, actor, "thread", request, S::OK).await;
    let feed = h.call(app, actor, "activity", &page(request), S::OK).await;
    assert!(
        feed == json!({"schema_version":1,"box":request["box"],"offset":0,
        "next_offset":null, "items":[thread["item"]]})
    );
    thread
}

pub(super) async fn counts(f: &Fixture, messages: i64, receipts: i64) {
    let row = query(&format!(
        "SELECT (SELECT count(*) FROM {LEDGER}.{MESSAGES}),
                (SELECT count(*) FROM {LEDGER}.{RECEIPTS})"
    ))
    .fetch_one(f.owner())
    .await
    .unwrap();
    assert_eq!(row.get::<i64, _>(0), messages);
    assert_eq!(row.get::<i64, _>(1), receipts);
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_messages_persistence() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let tables = Tables::provision(f).await;
            let app = tables.paired(&h, pair).await;
            let mut issue = h.intent(&h.task(1, 1, "Meeting").await).await;
            issue["reviewer_id"] = json!(pair[1].principal().principal_id);
            issue["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 1, "invite", &issue, S::CREATED).await;
            let sent = select(&grant, "outbox");
            let received = select(&grant, "inbox");
            let rows = snapshot(f).await;
            // Issuing the invitation reserves an empty judgment row.
            let ledger = h.check_ledger([1, 1, 1, 1, 0]).await;
            check(&view(&h, &app, 2, &received).await, &received, true, &[]);

            // The fixture's owner pool has one connection. Use an independent connection
            // to race an identical retry through the same retained ledger.
            let (pool, other) = tables.independent(&h, pair).await;
            let first = send(&sent, "  你好\t👋\nSecond line <b>plain</b>  ");
            let (a, b) = tokio::join!(
                h.call(&app, 1, SEND, &first, S::OK),
                h.call(&other, 1, SEND, &first, S::OK)
            );
            check(&a, &sent, false, &[(&first, false)]);
            assert!(a == b);
            counts(f, 1, 0).await;
            let shown = view(&h, &other, 2, &received).await;
            check(&shown, &received, true, &[(&first, true)]);
            let displayed = through(
                &received,
                shown["messages"][0]["sequence"].as_u64().unwrap() as u32,
            );

            let reply = send(&received, "收到");
            let result = h.call(&other, 2, SEND, &reply, S::OK).await;
            check(&result, &received, true, &[(&first, true), (&reply, false)]);
            let latest = send(&sent, "New since the first display");
            let result = h.call(&app, 1, SEND, &latest, S::OK).await;
            let outgoing = [(&first, false), (&reply, true), (&latest, false)];
            check(&result, &sent, false, &outgoing);
            assert!(h.call(&app, 1, SEND, &first, S::OK).await == result);
            let mut changed = first.clone();
            changed["text"] = json!("Changed");
            h.call(&app, 1, SEND, &changed, S::CONFLICT).await;
            h.call(&other, 2, SEND, &select(&first, "inbox"), S::CONFLICT)
                .await;
            for sequence in [2, 4] {
                h.call(&other, 2, MARK, &through(&received, sequence), S::CONFLICT)
                    .await;
            }
            counts(f, 3, 0).await;

            // Mark only the message that was visible at click time. A later incoming
            // message and the share remain unread. The peer's own receipt is independent.
            let partial = h.call(&other, 2, MARK, &displayed, S::OK).await;
            let incoming = [(&first, false), (&reply, false), (&latest, true)];
            check(&partial, &received, true, &incoming);
            assert!(h.call(&app, 2, MARK, &displayed, S::OK).await == partial);
            let share = mark_share(&received);
            let marked = h.call(&other, 2, "mark-read", &share, S::OK).await;
            check(&marked, &received, false, &incoming);
            assert!(view(&h, &app, 2, &received).await == marked);
            assert!(view(&h, &app, 1, &sent).await == result);
            let read = h.call(&app, 2, MARK, &through(&received, 3), S::OK).await;
            let all_read = [(&first, false), (&reply, false), (&latest, false)];
            check(&read, &received, false, &all_read);
            assert!(h.call(&other, 2, MARK, &displayed, S::OK).await == read);
            counts(f, 3, 2).await;
            assert!(h.check_ledger([1, 1, 1, 1, 0]).await == ledger);
            drop((app, other));
            within(pool.close()).await;

            f.owner().acquire().await.unwrap().close().await.unwrap();
            schema::path(f, &f.source).await;
            let app = tables.paired(&h, pair).await;
            assert!(view(&h, &app, 2, &received).await == read);
            assert!(view(&h, &app, 1, &sent).await == result);
            let mut opinion = grant.clone();
            opinion["verdict"] = json!("approved");
            opinion["comment"] = json!("Separate opinion");
            h.call(&app, 2, "submit", &opinion, S::OK).await;
            check(&view(&h, &app, 1, &sent).await, &sent, true, &outgoing);
            let read = h.call(&app, 1, MARK, &through(&sent, 2), S::OK).await;
            check(&read, &sent, true, &all_read);
            counts(f, 3, 3).await;

            // Simultaneous sends from different people must agree on one order, even in
            // the same clock second. Neither actor may acknowledge the other by sending.
            let (pool, other) = tables.independent(&h, pair).await;
            let left = send(&sent, "From the owner");
            let right = send(&received, "From the reviewer");
            let (a, b) = tokio::join!(
                h.call(&app, 1, SEND, &left, S::OK),
                h.call(&other, 2, SEND, &right, S::OK)
            );
            let sizes = [
                a["messages"].as_array().unwrap().len(),
                b["messages"].as_array().unwrap().len(),
            ];
            let order = match sizes {
                [4, 5] => [&left, &right],
                [5, 4] => [&right, &left],
                _ => panic!("unexpected concurrent message order"),
            };
            for (actor, side, system) in [(1, &sent, true), (2, &received, false)] {
                let mut expected = all_read.to_vec();
                expected.extend(order.map(|m| (m, m["box"] != side["box"])));
                check(&view(&h, &app, actor, side).await, side, system, &expected);
            }
            counts(f, 5, 3).await;
            drop(other);
            within(pool.close()).await;
            assert!(snapshot(f).await == rows);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

async fn absent(h: &Harness<'_>, app: &Router, actor: usize, thread: &Value) {
    for (path, body) in [
        ("thread", thread.clone()),
        (SEND, send(thread, "Hidden")),
        (MARK, through(thread, 1)),
    ] {
        let error = h.call(app, actor, path, &body, S::NOT_FOUND).await;
        assert!(
            error
                == json!({"schema_version":1,"error":{"code":"not_found","outcome":"unconfirmed"}})
        );
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_messages_isolation() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let [one, two] = ordinary_members(&h).await;
            let tables = Tables::provision(f).await;
            let app = tables.listed(&h, &[one, two]).await;
            let task = h.task(1, 0, "One shared revision").await;
            let mut issue = h.intent(&task).await;
            issue["delegation_id"] = json!(Uuid::new_v4());
            let first = h.call(&app, 0, "share", &issue, S::CREATED).await;
            let sent = select(&first, "outbox");
            let left = select(&first, "inbox");
            issue["delegation_id"] = json!(Uuid::new_v4());
            let fresh = h.call(&app, 0, "share", &issue, S::CREATED).await;
            issue["delegation_id"] = json!(Uuid::new_v4());
            issue["reviewer_id"] = json!(two.principal().principal_id);
            let second = h.call(&app, 0, "share", &issue, S::CREATED).await;
            let right = select(&second, "inbox");

            let note = send(&sent, "For first recipient only");
            h.call(&app, 0, SEND, &note, S::OK).await;
            let received = h.call(&app, 1, "thread", &left, S::OK).await;
            check(&received, &left, true, &[(&note, true)]);
            assert!(received["item"]["entry"]["review_state"] == "read_only");
            let unchanged = select(&fresh, "inbox");
            let empty = h.call(&app, 1, "thread", &unchanged, S::OK).await;
            check(&empty, &unchanged, true, &[]);
            check(&view(&h, &app, 2, &right).await, &right, true, &[]);

            // IDs are local to each delegation. Reusing one in a separate conversation
            // neither reveals another participant's text nor transfers a read receipt.
            let mut distinct = send(&right, "Second recipient only");
            distinct["message_id"] = note["message_id"].clone();
            let posted = h.call(&app, 2, SEND, &distinct, S::OK).await;
            check(&posted, &right, true, &[(&distinct, false)]);
            let missing = select(
                &json!({"schema_version":1,"delegation_id":Uuid::new_v4(),
                "delegation_revision":1}),
                "inbox",
            );
            for (actor, thread) in [
                (0, &left),
                (1, &sent),
                (2, &left),
                (1, &right),
                (1, &missing),
            ] {
                absent(&h, &app, actor, thread).await;
            }
            let changed = Member::new(one.principal(), Uuid::new_v4().try_into().unwrap());
            let narrowed = tables.listed(&h, &[changed, two]).await;
            absent(&h, &narrowed, 0, &sent).await;
            absent(&h, &narrowed, 1, &left).await;
            assert!(view(&h, &narrowed, 2, &right).await == posted);
            counts(f, 2, 0).await;

            h.call(&app, 1, MARK, &through(&left, 1), S::OK).await;
            let other = select(&second, "outbox");
            let owner = h.call(&app, 0, "thread", &other, S::OK).await;
            check(&owner, &other, false, &[(&distinct, true)]);
            h.call(&app, 0, "revoke", &confirm(first), S::OK).await;
            absent(&h, &app, 1, &left).await;
            absent(&h, &app, 0, &sent).await;
            // Even an exact retry must re-check access to the original grant.
            h.call(&app, 0, SEND, &note, S::NOT_FOUND).await;
            let mut list = page(&sent);
            list["reviewer_id"] = json!(one.principal().principal_id);
            let feed = h.call(&app, 0, "activity", &list, S::OK).await;
            let end = feed["items"]
                .as_array()
                .unwrap()
                .iter()
                .find(|item| item["kind"] == "revoked")
                .unwrap();
            for key in ["messages", "text_unread", "entry", "unread"] {
                assert!(end.get(key).is_none());
            }
            assert!(view(&h, &app, 1, &unchanged).await == empty);
            assert!(view(&h, &app, 2, &right).await == posted);
            h.suspend(1).await;
            absent(&h, &app, 0, &select(&fresh, "outbox")).await;

            schema::path(f, &f.task).await;
            TaskContentStore::new(f.owner().clone(), f.config().scope())
                .replace(
                    task.task.reference,
                    task.task.owner,
                    task.task.revision,
                    manifest("Revision two", vec![]),
                )
                .await
                .unwrap();
            schema::path(f, &f.source).await;
            absent(&h, &app, 2, &right).await;
            absent(&h, &app, 0, &other).await;
            counts(f, 2, 1).await;
            drop((app, narrowed));
            h.finish().await;
        })
    })
    .await;
}

async fn invalid_wire(h: &Harness<'_>, app: &Router, path: &str, body: &Value) {
    let request = || command(h, 1, path, body);
    let mut anonymous = request();
    anonymous.headers_mut().remove("cookie");
    h.exchange(app, anonymous, S::UNAUTHORIZED).await;
    for field in ["origin", "x-cyanrex-platform-request"] {
        let mut invalid = request();
        invalid.headers_mut().remove(field);
        h.exchange(app, invalid, S::FORBIDDEN).await;
    }
    let mut get = request();
    *get.method_mut() = axum::http::Method::GET;
    h.exchange(app, get, S::METHOD_NOT_ALLOWED).await;
    let mut duplicate = request();
    *duplicate.body_mut() = Body::from(format!(r#"{{"confirm":true,{}"#, &body.to_string()[1..]));
    h.exchange(app, duplicate, S::BAD_REQUEST).await;
    h.call(app, 1, &format!("{path}?box=inbox"), body, S::BAD_REQUEST)
        .await;
    for key in body.as_object().unwrap().keys() {
        let mut invalid = body.clone();
        invalid.as_object_mut().unwrap().remove(key);
        h.call(app, 1, path, &invalid, S::BAD_REQUEST).await;
    }
    let mut bad = vec![
        ("schema_version", json!(2)),
        ("confirm", json!(false)),
        ("confirm", Value::Null),
        ("box", json!("both")),
        ("delegation_revision", json!(2)),
        ("sender_id", json!(Uuid::new_v4())),
        ("unread", json!(false)),
        ("message", json!("share")),
        ("sequence", json!(1)),
    ];
    if path == SEND {
        bad.extend([
            ("through", Value::Null),
            ("message_id", json!(Uuid::nil())),
            ("message_id", json!("AAAAAAAA-AAAA-4AAA-AAAA-AAAAAAAAAAAA")),
            ("message_id", json!(Uuid::new_v4().simple().to_string())),
            ("text", Value::Null),
            ("text", json!("")),
            ("text", json!(" \n\t\u{3000}")),
            ("text", json!("A\rB")),
            ("text", json!("A\0B")),
            ("text", json!("A\u{85}B")),
            ("text", json!(format!("{}x", "🙂".repeat(500)))),
        ]);
    } else {
        bad.extend([
            ("message_id", Value::Null),
            ("text", Value::Null),
            ("through", json!("1")),
            ("through", json!(0)),
            ("through", json!(101)),
            ("through", json!(1.5)),
        ]);
    }
    for (key, value) in bad {
        let mut invalid = body.clone();
        invalid[key] = value;
        h.call(app, 1, path, &invalid, S::BAD_REQUEST).await;
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_messages_wire() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = h.participants();
            let tables = Tables::provision(f).await;
            let commands = || h.commands(pair, f.config().origin());
            let direct = build_review_router(tables.enable(commands()));
            let old = build_platform_review_router(
                h.storage().await,
                h.binding(&h.ledger, pair),
                commands().with_activity_threads(tables.reads).unwrap(),
            )
            .unwrap();
            let app = tables.paired(&h, pair).await;
            let mut issue = h.intent(&h.task(1, 0, "Pre-existing share").await).await;
            issue["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&old, 0, "share", &issue, S::CREATED).await;
            let incoming = select(&grant, "inbox");
            let before = view(&h, &old, 1, &incoming).await;
            assert!(
                before.get("messages").is_none() && before["item"].get("text_unread").is_none()
            );
            let note = send(&incoming, "A reply");
            let mark = through(&incoming, 1);
            for (path, body) in [(SEND, &note), (MARK, &mark)] {
                h.call(&old, 1, path, body, S::NOT_FOUND).await;
                h.call(&direct, 1, path, body, S::NOT_FOUND).await;
                invalid_wire(&h, &app, path, body).await;
            }
            counts(f, 0, 0).await;
            let limit = send(&select(&grant, "outbox"), &"🙂".repeat(500));
            h.call(&app, 0, SEND, &limit, S::OK).await;
            let visible = view(&h, &app, 1, &incoming).await;
            check(&visible, &incoming, true, &[(&limit, true)]);
            assert!(view(&h, &old, 1, &incoming).await == before);

            // Substitute one table at a time, preserving its schema and name. The host
            // must not silently start over, append, acknowledge, or project partial data.
            for table in [MESSAGES, RECEIPTS] {
                f.sql(&format!(
                    "ALTER TABLE {LEDGER}.{table} RENAME TO original_{table}"
                ))
                .await;
                f.sql(&format!(
                    "CREATE TABLE {LEDGER}.{table} (LIKE {LEDGER}.original_{table} INCLUDING ALL)"
                ))
                .await;
                for (path, body) in [
                    ("activity", &page(&incoming)),
                    ("thread", &incoming),
                    ("mark-read", &mark_share(&incoming)),
                    (SEND, &note),
                    (MARK, &mark),
                ] {
                    h.call(&app, 1, path, body, S::SERVICE_UNAVAILABLE).await;
                }
                counts(f, i64::from(table != MESSAGES), 0).await;
                f.sql(&format!(
                    "ALTER TABLE {LEDGER}.{table} RENAME TO replacement_{table}"
                ))
                .await;
                f.sql(&format!(
                    "ALTER TABLE {LEDGER}.original_{table} RENAME TO {table}"
                ))
                .await;
                // A failed request must also roll back its provisional system marker.
                assert!(view(&h, &app, 1, &incoming).await == visible);
            }
            counts(f, 1, 0).await;
            h.call(&app, 1, MARK, &mark, S::OK).await;
            f.sql(&format!(
                "UPDATE {}.sessions SET expires_at=clock_timestamp() WHERE username='index-owner-1'",
                f.source
            )).await;
            for (path, body) in [("thread",&incoming), (SEND,&note), (MARK,&mark)] {
                h.call(&app, 1, path, body, S::UNAUTHORIZED).await;
            }
            // Even a valid UTF-8 replacement with the original message key must fail
            // integrity checks before the other participant receives any history.
            let outgoing = select(&grant, "outbox");
            check(&view(&h,&app,0,&outgoing).await, &outgoing, false, &[(&limit,false)]);
            f.sql(&format!(
                "UPDATE {LEDGER}.{MESSAGES} SET body=convert_to('changed','UTF8')"
            )).await;
            for (path,body) in [("thread",&outgoing), ("activity",&page(&outgoing)), (SEND,&limit)] {
                h.call(&app, 0, path, body, S::SERVICE_UNAVAILABLE).await;
            }
            counts(f, 1, 1).await;
            drop((app, old, direct));
            h.finish().await;
        })
    })
    .await;
}
