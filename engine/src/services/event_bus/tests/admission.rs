use super::*;

type GateMap = HashMap<String, Arc<tokio::sync::Mutex<()>>>;

fn shared_registry_read(bus: &EventBus) -> impl std::ops::Deref<Target = GateMap> + '_ {
    bus.mutation_gates.read().unwrap()
}

#[test]
fn warmed_owner_admission_progresses_under_a_shared_registry_read() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let bus = EventBus::with_database_url(16, None);
    drop(runtime.block_on(bus.mutation_admission("alice")));
    let registry = shared_registry_read(&bus);
    let clone = bus.clone();
    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    let worker = std::thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            let _admission = clone.mutation_admission("alice").await;
            sender.send(()).unwrap();
        });
    });
    let result = receiver.recv_timeout(StdDuration::from_millis(500));
    // A red exclusive-lock implementation must be released before joining its owned thread.
    drop(registry);
    worker.join().unwrap();
    result.expect("warm admission needs a shared registry read, not a global exclusive lock");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_cold_owner_admission_creates_one_gate_and_serializes_clones() {
    let bus = EventBus::with_database_url(16, None);
    let start = Arc::new(tokio::sync::Barrier::new(32));
    let active = Arc::new(AtomicBool::new(false));
    let mut workers = Vec::new();
    for _ in 0..32 {
        let (bus, start, active) = (bus.clone(), start.clone(), active.clone());
        workers.push(tokio::spawn(async move {
            start.wait().await;
            let _admission = bus.mutation_admission("cold-owner").await;
            assert!(
                !active.swap(true, Ordering::SeqCst),
                "owner admission overlapped"
            );
            let gate = {
                let registry = shared_registry_read(&bus);
                Arc::as_ptr(&registry["cold-owner"]) as usize
            };
            tokio::task::yield_now().await;
            assert!(active.swap(false, Ordering::SeqCst));
            gate
        }));
    }
    let mut gates = std::collections::HashSet::new();
    for worker in workers {
        gates.insert(worker.await.unwrap());
    }
    assert_eq!(
        gates.len(),
        1,
        "all cold racers must use the entry winner's gate"
    );
    let registry = shared_registry_read(&bus);
    assert_eq!(registry.len(), 1);
    assert_eq!(
        gates.into_iter().next().unwrap(),
        Arc::as_ptr(&registry["cold-owner"]) as usize
    );
}

#[tokio::test]
async fn active_pool_preserves_memory_configured_disabled_and_fallback_boundaries() {
    const CHILD: &str = "CYANREX_TEST_EVENT_ACTIVE_POOL_CHILD";
    if let Ok(expected) = std::env::var(CHILD) {
        let enabled = expected == "enabled";
        assert_eq!(crate::config::db_fallback_enabled(), enabled);
        let memory = EventBus::with_database_url(16, None);
        assert!(memory.active_pool().is_none());
        assert!(memory.authoritative_pool().unwrap().is_none());
        let invalid = EventBus::with_database_url(16, Some("invalid-database-url".into()));
        assert!(invalid.active_pool().is_none());
        assert_eq!(invalid.authoritative_pool().is_err(), enabled);
        let mut configured = EventBus::with_database_url(16, None);
        configured.db_pool = Some(
            PgPoolOptions::new()
                .connect_lazy("postgres://fixture@127.0.0.1:1/unused")
                .unwrap(),
        );
        configured.db_configured = true;
        assert_eq!(configured.active_pool().is_some(), enabled);
        assert_eq!(configured.authoritative_pool().unwrap().is_some(), enabled);
        configured.db_disabled.store(true, Ordering::Relaxed);
        assert!(configured.active_pool().is_none());
        assert_eq!(configured.authoritative_pool().is_err(), enabled);
        return;
    }
    for (value, enabled) in [
        (None, true),
        (Some("true"), true),
        (Some("1"), true),
        (Some("yes"), true),
        (Some("false"), false),
        (Some("0"), false),
        (Some("no"), false),
        (Some("invalid"), false),
    ] {
        let mut command = std::process::Command::new(std::env::current_exe().unwrap());
        command.args([
            "--exact",
            "services::event_bus::tests::admission::active_pool_preserves_memory_configured_disabled_and_fallback_boundaries",
            "--nocapture",
        ])
            .env_remove("DATABASE_URL")
            .env_remove("CYANREX_TEST_DATABASE_URL")
            .env_remove("CYANREX_DB_FALLBACK")
            .env(CHILD, if enabled { "enabled" } else { "disabled" });
        if let Some(value) = value {
            command.env("CYANREX_DB_FALLBACK", value);
        }
        let output = command.output().unwrap();
        assert!(
            output.status.success(),
            "isolated fallback case {value:?} failed: {}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
}
