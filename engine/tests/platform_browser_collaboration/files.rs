//! The test-only database owner prepares the existing file stores. The real
//! host is never given the owner's connection or permission to create tables.
use super::*;
use crate::{query, schema, Row, Uuid};
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        file_publisher_grant_store::FilePublisherGrantStore,
        file_recipient_grant_store::FileRecipientGrantStore,
        file_upload_chunk_journal::FileUploadChunkJournal,
        file_upload_publication::FileUploadPublicationStore,
        file_upload_store::{FileUploadLimits, FileUploadStore},
    },
};
use serde_json::Value;
use std::{fs::DirBuilder, os::unix::fs::DirBuilderExt};

const STORES: [(&str, &[&str]); 5] = [
    ("uploads", &["upload_schema", "uploads"]),
    ("journal", &["upload_chunk_schema", "upload_chunks"]),
    ("publications", &["publication_schema", "publications"]),
    (
        "publishers",
        &[
            "publisher_grant_schema",
            "publisher_grants",
            "publisher_grant_changes",
        ],
    ),
    (
        "recipients",
        &[
            "recipient_grant_schema",
            "recipient_grants",
            "recipient_grant_changes",
        ],
    ),
];

async fn prepare_files(p: &Prepared<'_>, role: &str) -> Value {
    let mut config = provision::configure(p, role).await;
    let f = p.base.base.base.f;
    let scope = f.config().scope();
    let root = p.path.with_file_name("private-chunks");
    DirBuilder::new().mode(0o700).create(&root).unwrap();
    schema::path(f, "minutes_reviews").await;
    f.sql(include_str!(
        "../../migrations/0028_collaboration_review_thread_files.sql"
    ))
    .await;
    f.sql(&format!(
        "GRANT SELECT,INSERT ON collaboration_review_thread_files TO {role}"
    ))
    .await;
    let oid: i64 = query("SELECT 'collaboration_review_thread_files'::regclass::oid::bigint")
        .fetch_one(f.owner())
        .await
        .unwrap()
        .get(0);
    let publisher: FileGrantId = Uuid::new_v4().try_into().unwrap();
    let owner = FileAccountRef::new(
        p.base.base.base.owners[0],
        Uuid::from_u128(8300).try_into().unwrap(),
    );
    let mut files = json!({"root":root,"thread_oid":oid,"publisher_grant_id":publisher,
        "max_bytes":MAX_FILE_TRANSFER_BYTES,"max_files":16,"max_chunks":16384,"max_grants":16});
    for (name, tables) in STORES {
        let ns = format!("minutes_{name}");
        f.sql(&format!("CREATE SCHEMA {ns}")).await;
        f.sql(&format!("GRANT USAGE ON SCHEMA {ns} TO {role}"))
            .await;
        schema::path(f, &ns).await;
        let id = Uuid::new_v4();
        let pool = f.owner().clone();
        match name {
            "uploads" => FileUploadStore::new(
                pool,
                scope,
                id,
                &ns,
                FileUploadLimits::new(MAX_FILE_TRANSFER_BYTES, MAX_FILE_TRANSFER_BYTES, 16, 16)
                    .unwrap(),
            )
            .unwrap()
            .install_empty_namespace()
            .await
            .unwrap(),
            "journal" => FileUploadChunkJournal::new(pool, scope, id, &ns, 16384)
                .unwrap()
                .install_empty_namespace()
                .await
                .unwrap(),
            "publications" => FileUploadPublicationStore::new(pool, scope, id, &ns, 16)
                .unwrap()
                .install_empty_namespace()
                .await
                .unwrap(),
            "recipients" => FileRecipientGrantStore::new(pool, scope, id, &ns, 16)
                .unwrap()
                .install_empty_namespace()
                .await
                .unwrap(),
            "publishers" => {
                let store = FilePublisherGrantStore::new(pool, scope, id, &ns, 16).unwrap();
                store.install_empty_namespace().await.unwrap();
                let now = ::time::OffsetDateTime::now_utc().unix_timestamp() as u64;
                store
                    .issue(
                        publisher,
                        owner,
                        owner,
                        FileGrantValidity::new(now - 5, now + 7200).unwrap(),
                    )
                    .await
                    .unwrap();
            }
            _ => unreachable!(),
        }
        let mut ids = vec![];
        for (i, suffix) in tables.iter().enumerate() {
            let table = format!("collaboration_file_{suffix}");
            let permissions = if i == 0 || name == "publishers" {
                "SELECT,UPDATE"
            } else {
                "SELECT,UPDATE,INSERT"
            };
            f.sql(&format!("GRANT {permissions} ON {table} TO {role}"))
                .await;
            ids.push(
                query("SELECT to_regclass($1)::oid::bigint")
                    .bind(table)
                    .fetch_one(f.owner())
                    .await
                    .unwrap()
                    .get::<i64, _>(0),
            );
        }
        let ns_oid: i64 = query("SELECT oid::bigint FROM pg_namespace WHERE nspname=$1")
            .bind(&ns)
            .fetch_one(f.owner())
            .await
            .unwrap()
            .get(0);
        files[name] =
            json!({"namespace":ns,"namespace_oid":ns_oid,"installation_id":id,"relation_oids":ids});
    }
    schema::path(f, &f.source).await;
    config["format_version"] = json!(2);
    config["files"] = files;
    config
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL and non-root capless host"]
async fn postgres_platform_files_require_pinned_stores_before_bind() {
    use std::time::Duration;
    Fixture::checked(|f| {
        Box::pin(async move {
            let role = f.additional_role().await;
            let p = Prepared::new(f, false).await;
            let config = prepare_files(&p, &role).await;
            let mut host = p.spawn_with(
                "--review-config",
                &provision::write(&p, &config, "with-files"),
            );
            assert!(host.ready().await, "opt-in files host should bind");
            assert!(stopped(&host.stop().await));
            for (index, (pointer, value)) in [
                ("/format_version", json!(1)),
                ("/files", Value::Null),
                ("/files/root", json!("relative")),
                ("/files/root", json!(p.base.base.base.root.path())),
                ("/files/thread_oid", json!(123456789)),
                ("/files/uploads/namespace_oid", json!(123456789)),
                ("/files/publications/relation_oids/1", json!(123456789)),
                ("/files/journal/installation_id", json!(Uuid::new_v4())),
                ("/files/publishers/namespace", json!(f.source)),
                ("/files/max_files", json!(12)),
                ("/files/max_chunks", json!(1)),
                ("/files/max_grants", json!(1)),
                ("/files/recipients", config["files"]["publishers"].clone()),
            ]
            .into_iter()
            .enumerate()
            {
                let mut bad = config.clone();
                *bad.pointer_mut(pointer).unwrap() = value;
                let mut host = p.spawn_with(
                    "--review-config",
                    &provision::write(&p, &bad, &format!("bad-files-{index}")),
                );
                assert!(
                    !host.ready().await,
                    "invalid file provisioning accepted at {pointer}"
                );
                assert!(crate::child::failed(
                    &host.finish(None, Duration::from_secs(18)).await
                ));
            }
            f.sql(&format!(
                "GRANT INSERT ON minutes_publishers.collaboration_file_publisher_grants TO {role}"
            ))
            .await;
            let mut host = p.spawn_with(
                "--review-config",
                &provision::write(&p, &config, "extra-access"),
            );
            assert!(!host.ready().await);
            assert!(crate::child::failed(
                &host.finish(None, Duration::from_secs(18)).await
            ));
            assert!(storage_helpers::no_connections(f).await);
            assert!(p.finish());
        })
    })
    .await;
}

async fn check_files(f: &Fixture, expected: [i64; 5]) {
    for (table, count) in [
        "minutes_reviews.collaboration_review_thread_files",
        "minutes_uploads.collaboration_file_uploads",
        "minutes_journal.collaboration_file_upload_chunks",
        "minutes_publications.collaboration_file_publications",
        "minutes_recipients.collaboration_file_recipient_grant_changes",
    ]
    .into_iter()
    .zip(expected)
    {
        let actual: i64 = query(&format!("SELECT count(*) FROM ONLY {table}"))
            .fetch_one(f.owner())
            .await
            .unwrap()
            .get(0);
        assert_eq!(actual, count, "unexpected file effects in {table}");
    }
}

// Use a separate disk-backed test directory for the optional large sample.
// The usual fixture lives under /tmp, which is often a small memory filesystem.
struct ScaleRoot {
    path: std::path::PathBuf,
    gib: i64,
}

impl ScaleRoot {
    fn selected(config: &mut Value) -> Option<Self> {
        let enabled = std::env::var_os("CYANREX_TEST_GIB_HANDOFF")?;
        let gib = match enabled.to_str() {
            Some("1") => 1,
            Some("4") => 4,
            _ => panic!("use CYANREX_TEST_GIB_HANDOFF=1 or 4"),
        };
        let parent = std::env::var_os("TMPDIR")
            .expect("use a disk-backed test TMPDIR with space for five copies");
        let path = std::path::PathBuf::from(parent).join(format!("cyanrex-gib-{}", Uuid::new_v4()));
        assert!(path.is_absolute());
        DirBuilder::new().mode(0o700).create(&path).unwrap();
        let root = Self { path, gib };
        config["files"]["root"] = json!(root.path);
        Some(root)
    }
}

impl Drop for ScaleRoot {
    fn drop(&mut self) {
        if std::fs::remove_dir_all(&self.path).is_err() {
            if std::thread::panicking() {
                eprintln!("temporary scale fixture cleanup failed");
            } else {
                panic!("temporary scale fixture cleanup failed");
            }
        }
    }
}

async fn verify_scale(browser: &mut Browser, f: &Fixture, gib: i64) -> [i64; 5] {
    // The first three files already have 11 journal entries. Check the
    // additional tail after the last full GiB separately in the total.
    let chunks = 11 + 256 * gib + 1;
    let start = std::time::Instant::now();
    for n in 1..gib {
        browser.phase(&format!("scale_inspect_{n}")).await;
        browser.advance().await;
    }
    browser.phase("scale_ready").await;
    browser.advance().await;
    let send = std::time::Instant::now();
    for action in ["upload", "download"] {
        for n in 1..=16 * gib {
            browser.phase(&format!("scale_{action}_{n}")).await;
            eprintln!(
                "scale {action} {} MiB observed at {:?}",
                n * 64,
                start.elapsed()
            );
            browser.advance().await;
        }
        if action == "upload" {
            browser.phase("scale_uploaded").await;
            eprintln!("scale upload and publication {:?}", send.elapsed());
            check_files(f, [4, 4, chunks, 4, 4]).await;
            browser.advance().await;
        }
    }
    for n in 1..gib {
        browser.phase(&format!("scale_readback_{n}")).await;
        browser.advance().await;
    }
    browser.phase("scale_received").await;
    let expected = [4, 4, chunks, 4, 5];
    check_files(f, expected).await;
    browser.advance().await;
    browser.phase("scale_verified").await;
    eprintln!(
        "scale test including independent verification {:?}",
        start.elapsed()
    );
    browser.advance().await;
    expected
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL, Playwright/Chrome and non-root capless host"]
async fn postgres_platform_files_handoff_and_confirm_in_three_sessions() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let role = f.additional_role().await;
            let p = Prepared::new(f, false).await;
            let mut config = prepare_files(&p, &role).await;
            let scale = ScaleRoot::selected(&mut config);
            let path = provision::write(&p, &config, "file-handoff");
            let mut host = p.spawn_with("--review-config", &path);
            assert!(host.ready().await);
            assert!(safe_threads(host.pid(), &p.identity));
            let mut input = p.input();
            input["handoff"] = json!(true);
            input["scale"] = json!(scale.as_ref().map(|root| root.gib));
            let mut browser = Browser::start_fixture(
                input,
                concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/tests/platform_browser_collaboration/collaboration.mjs"
                ),
            )
            .await;
            browser.phase("ready_login").await;
            // Reserve the next counter for the independent login after restart.
            let current = ::time::OffsetDateTime::now_utc()
                .unix_timestamp()
                .div_euclid(30) as u64;
            browser
                .send(json!({"otp":login_fixture::otp_for_counter(current)}))
                .await;
            browser.phase("delivered").await;
            let original = storage::current(f).await;
            browser.advance().await;
            browser.phase("discussed").await;
            provision::counts(f, [3, 5, 0, 0, 2]).await;
            check_files(f, [0; 5]).await;
            browser.advance().await;
            browser.phase("referenced").await;
            provision::counts(f, [3, 5, 0, 0, 3]).await;
            assert_eq!(storage::current(f).await, original);
            check_files(f, [0; 5]).await;
            browser.advance().await;
            browser.phase("snapshot").await;
            check_files(f, [1, 0, 0, 0, 0]).await;
            browser.advance().await;
            browser.phase("private").await;
            check_files(f, [1, 1, 2, 1, 0]).await;
            browser.advance().await;
            browser.phase("small_granted").await;
            check_files(f, [1, 1, 2, 1, 1]).await;
            browser.advance().await;
            browser.phase("granted").await;
            check_files(f, [2, 2, 3, 1, 1]).await;
            assert!(stopped(&host.stop().await));
            let mut host = p.spawn_with("--review-config", &path);
            assert!(host.ready().await);
            browser.advance().await;
            browser.phase("reauthorize").await;
            let second = (::time::OffsetDateTime::now_utc()
                .unix_timestamp()
                .div_euclid(30) as u64)
                .max(current + 1);
            browser
                .send(json!({"otp":login_fixture::otp_for_counter(second)}))
                .await;
            browser.phase("received").await;
            check_files(f, [2, 2, 3, 1, 1]).await;
            browser.advance().await;
            browser.phase("small_revoked").await;
            check_files(f, [2, 2, 3, 1, 2]).await;
            browser.advance().await;
            browser.phase("resumed").await;
            check_files(f, [2, 2, 11, 2, 2]).await;
            browser.advance().await;
            browser.phase("streamed").await;
            check_files(f, [2, 2, 11, 2, 3]).await;
            provision::counts(f, [3, 5, 0, 0, 3]).await;
            browser.advance().await;
            browser.phase("checkpoint").await;
            check_files(f, [2, 2, 11, 2, 3]).await;
            assert!(stopped(&host.stop().await));
            assert!(storage_helpers::no_connections(f).await);
            // Never replay an accepted counter. Only a fast fixture may need
            // to wait for the next value to enter the real drift window.
            let delay = (second * 30 + 1)
                .saturating_sub(::time::OffsetDateTime::now_utc().unix_timestamp() as u64);
            assert!(delay <= 31);
            tokio::time::sleep(std::time::Duration::from_secs(delay)).await;
            let mut host = p.spawn_with("--review-config", &path);
            assert!(host.ready().await);
            assert!(safe_threads(host.pid(), &p.identity));
            browser.advance().await;
            browser.phase("reauthorize").await;
            browser.send(json!({"otp":login_fixture::otp()})).await;
            browser.phase("recovered").await;
            check_files(f, [2, 2, 11, 2, 3]).await;
            provision::counts(f, [3, 5, 0, 0, 3]).await;
            browser.advance().await;
            browser.phase("empty_received").await;
            check_files(f, [3, 3, 11, 3, 4]).await;
            provision::counts(f, [3, 5, 0, 0, 3]).await;
            browser.advance().await;
            let expected = if let Some(root) = &scale {
                verify_scale(&mut browser, f, root.gib).await
            } else {
                [3, 3, 11, 3, 4]
            };
            browser.phase("complete").await;
            browser.finish().await;
            check_files(f, expected).await;
            provision::counts(f, [3, 6, 0, 0, 3]).await;
            assert_eq!(storage::current(f).await, original);
            assert!(stopped(&host.stop().await));
            assert!(storage_helpers::no_connections(f).await);
            assert!(p.finish());
        })
    })
    .await;
}
