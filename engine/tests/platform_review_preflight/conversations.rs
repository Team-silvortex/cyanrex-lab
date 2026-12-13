//! Synthetic Sessions on the opt-in combined router. All traffic is in-process.
//! The fixture owner independently checks timestamps, receipt counts and integrity failures.
use super::{
    fixture::{within, Fixture},
    mailbox::{item, sent_item},
    messages::{check, counts, select, send, through, Tables},
    query,
    support::{ordinary_members, Harness, LEDGER},
    workflow::{command, confirm},
    ReviewParticipantRef as Member, Row, Uuid,
};
use axum::{http::StatusCode as S, Router};
use cyanrex_engine::{
    platform_http::{build_platform_review_router, build_review_router},
    services::task_store::TaskContentSnapshot,
};
use serde_json::{json, Value};
use std::ops::Range;

const HISTORY: &str = "message-page";
const LIST: &str = "conversations";
const MESSAGES: &str = "collaboration_review_thread_messages";

fn field(request: &Value, key: &str, value: Value) -> Value {
    let mut body = request.clone();
    body[key] = value;
    body
}

// Compare every field against the independently checked legacy thread, including
// an unread message that precedes the page and the absence of peer receipt data.
async fn window(
    h: &Harness<'_>,
    app: &Router,
    actor: usize,
    body: &Value,
    full: &Value,
    range: Range<usize>,
    through: u32,
) {
    let actual = h.call(app, actor, HISTORY, body, S::OK).await;
    let rows = full["messages"].as_array().unwrap();
    let first = rows
        .iter()
        .find(|m| m["unread"] == true)
        .map(|m| &m["sequence"]);
    let expected = json!({
        "schema_version":1, "box":body["box"], "item":full["item"],
        "messages":&rows[range], "total":rows.len(), "read_through":through,
        "first_unread":first
    });
    assert!(actual == expected, "unexpected private message window");
}

async fn disabled(h: &Harness<'_>, tables: &Tables, pair: [Member; 2], body: &Value, list: &Value) {
    let commands = || h.commands(pair, h.f.config().origin());
    let markers_only = build_platform_review_router(
        h.storage().await,
        h.binding(&h.ledger, pair),
        commands().with_activity_threads(tables.reads).unwrap(),
    )
    .unwrap();
    let direct = build_review_router(tables.enable(commands()));
    for app in [&markers_only, &direct] {
        h.call(app, 2, HISTORY, body, S::NOT_FOUND).await;
        h.call(app, 2, LIST, list, S::NOT_FOUND).await;
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_conversations_history() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let tables = Tables::provision(f).await;
            let app = tables.paired(&h, pair).await;
            let mut issue = h.intent(&h.task(1, 1, "Draft").await).await;
            issue["reviewer_id"] = json!(pair[1].principal().principal_id);
            issue["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 1, "share", &issue, S::CREATED).await;
            let sent = select(&grant, "outbox");
            let received = select(&grant, "inbox");
            let list = json!({"schema_version":1,"box":"inbox","offset":0});
            disabled(&h, &tables, pair, &received, &list).await;
            for (route, body) in [(HISTORY, &received), (LIST, &list)] {
                let mut anonymous = command(&h, 2, route, body);
                anonymous.headers_mut().remove("cookie");
                h.exchange(&app, anonymous, S::UNAUTHORIZED).await;
                let mut foreign = command(&h, 2, route, body);
                foreign.headers_mut().remove("origin");
                h.exchange(&app, foreign, S::FORBIDDEN).await;
                h.call(&app, 1, route, body, S::NOT_FOUND).await;
            }
            let before = |n: u32| field(&received, "before", json!(n));
            let after = |n: u32| field(&received, "after", json!(n));
            for invalid in [
                before(1),
                before(101),
                after(101),
                field(&before(2), "after", json!(0)),
                field(&received, "before", Value::Null),
                field(&received, "after", json!("1")),
                field(&received, "limit", json!(50)),
                confirm(received.clone()),
            ] {
                h.call(&app, 2, HISTORY, &invalid, S::BAD_REQUEST).await;
            }
            let empty = h.call(&app, 2, "thread", &received, S::OK).await;
            check(&empty, &received, true, &[]);
            window(&h, &app, 2, &received, &empty, 0..0, 0).await;
            window(&h, &app, 2, &after(0), &empty, 0..0, 0).await;
            h.call(&app, 2, HISTORY, &after(1), S::CONFLICT).await;

            // Exactly two incoming messages precede twenty outgoing ones. Keep
            // the full legacy response within this fixture's 4096-byte bound.
            let mut posts = Vec::new();
            for n in 1..=22 {
                let (actor, side) = if n <= 2 { (1, &sent) } else { (2, &received) };
                let message = send(side, &n.to_string());
                h.call(&app, actor, "send-message", &message, S::OK).await;
                posts.push(message);
            }
            let expected = |actor: usize, read: usize| {
                posts
                    .iter()
                    .enumerate()
                    .map(|(i, post)| {
                        let incoming = if actor == 2 { i < 2 } else { i >= 2 };
                        (post, incoming && i >= read)
                    })
                    .collect::<Vec<_>>()
            };
            let full = h.call(&app, 2, "thread", &received, S::OK).await;
            check(&full, &received, true, &expected(2, 0));
            for (body, range) in [
                (received.clone(), 2..22),
                (before(3), 0..2),
                (before(22), 1..21),
                (after(0), 0..20),
                (after(20), 20..22),
                (after(22), 22..22),
            ] {
                window(&h, &app, 2, &body, &full, range, 0).await;
            }
            for impossible in [before(23), after(100)] {
                h.call(&app, 2, HISTORY, &impossible, S::CONFLICT).await;
                h.call(&app, 0, HISTORY, &impossible, S::NOT_FOUND).await;
            }
            counts(f, 22, 0).await;
            let partial = h
                .call(&app, 2, "mark-messages-read", &through(&received, 1), S::OK)
                .await;
            check(&partial, &received, true, &expected(2, 1));
            window(&h, &app, 2, &received, &partial, 2..22, 1).await;
            window(&h, &app, 2, &before(3), &partial, 0..2, 1).await;
            let owner = h.call(&app, 1, "thread", &sent, S::OK).await;
            check(&owner, &sent, false, &expected(1, 0));
            window(&h, &app, 1, &sent, &owner, 2..22, 0).await;
            let ledger = h.check_ledger([1, 1, 1, 0, 0]).await;

            // Corrupt a binding entirely outside the returned window. Neither a
            // latest-page read, an empty delta nor a badge can bypass the check.
            let flip = format!(
                "UPDATE {LEDGER}.{MESSAGES}
                 SET binding=set_byte(binding,0,get_byte(binding,0) # 1) WHERE sequence=1"
            );
            f.sql(&flip).await;
            for (route, body) in [(HISTORY, &received), (HISTORY, &after(22)), (LIST, &list)] {
                let result = h.call(&app, 2, route, body, S::SERVICE_UNAVAILABLE).await;
                assert!(
                    result
                        == json!({"schema_version":1,
                    "error":{"code":"service_unavailable","outcome":"unconfirmed"}})
                );
            }
            f.sql(&flip).await;
            window(&h, &app, 2, &received, &partial, 2..22, 1).await;
            counts(f, 22, 1).await;
            assert!(h.check_ledger([1, 1, 1, 0, 0]).await == ledger);

            // An empty offset would skip every per-row lookup. Check the physical
            // message table pin before consulting its ordering metadata regardless.
            f.sql(&format!(
                "ALTER TABLE {LEDGER}.{MESSAGES} RENAME TO original_messages"
            ))
            .await;
            f.sql(&format!(
                "CREATE TABLE {LEDGER}.{MESSAGES} (LIKE {LEDGER}.original_messages INCLUDING ALL)"
            ))
            .await;
            h.call(
                &app,
                2,
                LIST,
                &field(&list, "offset", json!(4)),
                S::SERVICE_UNAVAILABLE,
            )
            .await;
            h.call(&app, 2, HISTORY, &received, S::SERVICE_UNAVAILABLE)
                .await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

// Compare both participants' exact views. Neither receives a message preview,
// a personal marker belonging to the peer, or the other recipient's share.
async fn summaries(
    h: &Harness<'_>,
    task: &TaskContentSnapshot,
    grant: &Value,
    peer: Member,
    text_unread: [bool; 2],
) -> [Value; 2] {
    let id: Uuid = serde_json::from_value(grant["delegation_id"].clone()).unwrap();
    let stamps = query(&format!(
        r#"SELECT
             to_char(to_timestamp(d.issued_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
             to_char(to_timestamp(max(m.sent_at)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')
           FROM {LEDGER}.collaboration_review_delegations d
           LEFT JOIN {LEDGER}.{MESSAGES} m USING (delegation_id)
           WHERE d.delegation_id=$1 GROUP BY d.issued_at"#
    ))
    .bind(id)
    .fetch_one(h.f.owner())
    .await
    .unwrap();
    let issued = stamps.get::<String, _>(0);
    let last = stamps.get::<Option<String>, _>(1);
    let entries = [
        item(grant, task, "read_only"),
        sent_item(grant, task, peer, "read_only"),
    ];
    std::array::from_fn(|i| {
        json!({
            "kind":"active", "entry":entries[i], "issued_at":issued, "reviewed_at":null,
            "accepted_at":null, "unread":i == 0, "text_unread":text_unread[i], "last_message_at":last
        })
    })
}

async fn list_page(
    h: &Harness<'_>,
    app: &Router,
    actor: usize,
    body: &Value,
    offset: usize,
    rows: &[[Value; 2]],
) {
    let request = field(body, "offset", json!(offset));
    let side = usize::from(body["box"] == "outbox");
    let items: Vec<_> = rows
        .iter()
        .skip(offset)
        .take(4)
        .map(|row| &row[side])
        .collect();
    let next = (rows.len() > offset + 4).then_some(offset + 4);
    let actual = h.call(app, actor, LIST, &request, S::OK).await;
    assert!(
        actual
            == json!({"schema_version":1, "box":body["box"], "offset":offset,
            "next_offset":next, "items":items}),
        "unexpected conversation projection at offset {offset}"
    );
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_conversations_roster() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let [one, two] = ordinary_members(&h).await;
            let tables = Tables::provision(f).await;
            let app = tables.listed(&h, &[one, two]).await;
            let inbox = json!({"schema_version":1,"box":"inbox","offset":0});
            let outbox = field(&inbox, "box", json!("outbox"));
            let sent = field(&outbox, "reviewer_id", json!(one.principal().principal_id));
            let other = field(&outbox, "reviewer_id", json!(two.principal().principal_id));
            for invalid in [
                outbox,
                field(&sent, "box", json!("inbox")),
                field(&sent, "offset", json!(1)),
                field(&sent, "limit", json!(6)),
                field(&sent, "reviewer_id", Value::Null),
            ] {
                h.call(&app, 0, LIST, &invalid, S::BAD_REQUEST).await;
            }
            h.call(&app, 0, LIST, &inbox, S::NOT_FOUND).await;
            h.call(&app, 1, LIST, &sent, S::NOT_FOUND).await;
            let unknown = field(&sent, "reviewer_id", json!(Uuid::new_v4()));
            h.call(&app, 0, LIST, &unknown, S::NOT_FOUND).await;

            // Smaller UUIDs win same-second ties, so this first share must start
            // on page two whether or not issuing the next four crosses a clock tick.
            let task = h.task(1, 0, "Shared draft").await;
            let mut issue = h.intent(&task).await;
            issue["delegation_id"] = json!(Uuid::from_u128(9705));
            let old = h.call(&app, 0, "share", &issue, S::CREATED).await;
            let left = select(&old, "inbox");
            let outgoing = select(&old, "outbox");
            h.call(&app, 0, "send-message", &send(&outgoing, "For one"), S::OK)
                .await;
            let mut rows = vec![summaries(&h, &task, &old, one, [true, false]).await];
            for id in (9701..=9704).rev() {
                issue["delegation_id"] = json!(Uuid::from_u128(id));
                let grant = h.call(&app, 0, "share", &issue, S::CREATED).await;
                rows.insert(0, summaries(&h, &task, &grant, one, [false, false]).await);
            }
            issue["reviewer_id"] = json!(two.principal().principal_id);
            issue["delegation_id"] = json!(Uuid::from_u128(9700));
            let separate = h.call(&app, 0, "share", &issue, S::CREATED).await;
            let right = select(&separate, "inbox");
            h.call(&app, 2, "send-message", &send(&right, "From two"), S::OK)
                .await;
            let isolated = [summaries(&h, &task, &separate, two, [false, true]).await];
            for (actor, body) in [(0, &sent), (1, &inbox)] {
                list_page(&h, &app, actor, body, 0, &rows).await;
                list_page(&h, &app, actor, body, 4, &rows).await;
            }
            list_page(&h, &app, 0, &other, 0, &isolated).await;
            list_page(&h, &app, 2, &inbox, 0, &isolated).await;
            for (actor, body) in [(1, &right), (2, &left), (0, &left), (1, &outgoing)] {
                h.call(&app, actor, HISTORY, body, S::NOT_FOUND).await;
            }

            // Use PostgreSQL's clock, just as issuance and sends do. A reply moves
            // the oldest grant to the top without acknowledging the owner's text.
            let wait = "SELECT pg_sleep_until(
                date_trunc('second',clock_timestamp()) + interval '1 second')";
            within(query(wait).execute(f.owner())).await.unwrap();
            h.call(&app, 1, "send-message", &send(&left, "Reply"), S::OK)
                .await;
            rows.rotate_right(1);
            rows[0] = summaries(&h, &task, &old, one, [true, true]).await;
            for (actor, body) in [(0, &sent), (1, &inbox)] {
                list_page(&h, &app, actor, body, 0, &rows).await;
                list_page(&h, &app, actor, body, 4, &rows).await;
            }
            // A different account incarnation with the same public ID cannot
            // recover the old timestamps or even the existence of a second page.
            let changed = Member::new(one.principal(), Uuid::new_v4().try_into().unwrap());
            let rebound = tables.listed(&h, &[changed, two]).await;
            list_page(&h, &rebound, 0, &sent, 0, &[]).await;
            h.call(&rebound, 1, LIST, &inbox, S::NOT_FOUND).await;
            list_page(&h, &rebound, 2, &inbox, 0, &isolated).await;

            h.call(&app, 0, "revoke", &confirm(old), S::OK).await;
            for (actor, body, thread) in [(0, &sent, &outgoing), (1, &inbox, &left)] {
                list_page(&h, &app, actor, body, 0, &rows[1..]).await;
                list_page(&h, &app, actor, body, 4, &rows[1..]).await;
                h.call(&app, actor, HISTORY, thread, S::NOT_FOUND).await;
            }
            h.suspend(1).await;
            list_page(&h, &app, 0, &sent, 0, &[]).await;
            list_page(&h, &app, 0, &other, 0, &isolated).await;
            f.sql(&format!("DELETE FROM {}.sessions", f.source)).await;
            h.call(&app, 0, LIST, &other, S::UNAUTHORIZED).await;
            h.call(&app, 2, HISTORY, &right, S::UNAUTHORIZED).await;
            counts(f, 3, 0).await;
            h.check_ledger([1, 6, 7, 0, 0]).await;
            drop((app, rebound));
            h.finish().await;
        })
    })
    .await;
}
