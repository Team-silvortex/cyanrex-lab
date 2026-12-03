//! Real checker/native-clock regression with only diagnostic commands replaced in a child PATH.
//! Not kernel/eBPF acceptance, route authorization, clock replacement or a timing-order barrier.
#![cfg(unix)]

use cyanrex_engine::{
    models::environment::RuntimeMode, services::environment_checker::EnvironmentChecker,
    timestamp::UtcTimestamp,
};
use std::{
    collections::BTreeMap,
    ffi::OsString,
    fs,
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    time::{Duration, Instant, SystemTime},
};
use uuid::Uuid;

const CHILD_DIRECTORY: &str = "CYANREX_ENVIRONMENT_TIMESTAMP_CHILD_DIRECTORY";
const CASE: &str = "environment_checker_uses_native_time_and_isolated_diagnostic_commands";
const COMPLETE: &str = "synthetic-environment-checker-native-time-complete";

struct Root(PathBuf);
impl Root {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "cyanrex-environment-timestamp-{}",
            Uuid::new_v4().simple()
        ));
        fs::DirBuilder::new().mode(0o700).create(&path).unwrap();
        Self(path)
    }

    fn script(&self, name: &str, body: &str) {
        assert!(matches!(name, "clang" | "bpftool" | "uname"));
        let path = self.0.join(name);
        fs::write(&path, body).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
    }

    fn finish(self) -> bool {
        fs::remove_dir_all(&self.0).unwrap();
        !self.0.exists()
    }
}
impl Drop for Root {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct Pending(Option<Child>);
impl Drop for Pending {
    fn drop(&mut self) {
        if let Some(child) = self.0.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn environment() -> BTreeMap<OsString, OsString> {
    std::env::vars_os().collect()
}

fn inspect_in_child(directory: &Path) {
    assert!(directory.is_absolute() && directory.is_dir());
    assert_eq!(
        std::env::var_os("PATH"),
        Some(directory.as_os_str().to_owned())
    );
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_io()
        .enable_time()
        .build()
        .unwrap();
    // SystemTime remains real; these bounds describe this observation, not a monotonic clock API.
    let before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let report = runtime.block_on(EnvironmentChecker.inspect());
    let after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let json = serde_json::to_value(&report).unwrap();
    let generated: UtcTimestamp = json["generated_at"].as_str().unwrap().parse().unwrap();
    assert!(before <= generated && generated <= after);
    assert!(!generated.is_leap_second());
    assert_eq!(json.as_object().unwrap().len(), 5);
    assert_eq!(report.runtime_mode, RuntimeMode::NativeLinux);
    assert_eq!(json["runtime_mode"], "native-linux");
    assert!(report.runtime_guidance.contains("Native Linux backend"));
    assert_eq!(
        report
            .checks
            .iter()
            .map(|item| item.name.as_str())
            .collect::<Vec<_>>(),
        [
            "clang",
            "bpftool",
            "kernel",
            "runtime_context",
            "kernel_btf",
            "btf_dump",
            "bpffs",
            "bpffs_mount_type",
            "bpftool_autoattach",
            "bpftool_link_show",
            "memlock"
        ]
    );
    for (name, ok, detail) in [
        ("clang", true, "synthetic clang version"),
        ("bpftool", true, "synthetic bpftool version"),
        ("kernel", true, "synthetic kernel release"),
        ("btf_dump", true, "bpftool can dump /sys/kernel/btf/vmlinux"),
        (
            "bpftool_autoattach",
            true,
            "supported (bpftool help includes autoattach)",
        ),
        (
            "bpftool_link_show",
            false,
            "synthetic link diagnostic failure",
        ),
    ] {
        let item = report.checks.iter().find(|item| item.name == name).unwrap();
        assert_eq!(item.ok, ok, "{name}");
        assert_eq!(item.detail, detail, "{name}");
    }
    assert_eq!(report.overall_ok, report.checks.iter().all(|item| item.ok));
    assert!(
        !report.overall_ok,
        "synthetic diagnostic failure never requires a working kernel"
    );
    println!("{COMPLETE}");
}

#[test]
fn environment_checker_uses_native_time_and_isolated_diagnostic_commands() {
    if let Some(directory) = std::env::var_os(CHILD_DIRECTORY) {
        inspect_in_child(Path::new(&directory));
        return;
    }
    let before = environment();
    let root = Root::new();
    // Absolute shell interpreter plus builtin case/printf/exit only: no real diagnostic binary,
    // background process, permission escalation, network request or host configuration change.
    root.script("clang", "#!/bin/sh\ncase \"$*\" in '--version') printf 'synthetic clang version\\nignored second line\\n';; *) exit 19;; esac\n");
    root.script("uname", "#!/bin/sh\ncase \"$*\" in '-r') printf 'synthetic kernel release\\n';; *) exit 19;; esac\n");
    root.script("bpftool", "#!/bin/sh\ncase \"$*\" in\n'version') printf 'synthetic bpftool version\\n';;\n'btf dump file /sys/kernel/btf/vmlinux format c') printf 'synthetic BTF output\\n';;\n'prog help') printf 'synthetic autoattach help\\n' >&2; exit 1;;\n'-j link show') printf 'synthetic link diagnostic failure\\nignored second line\\n' >&2; exit 7;;\n*) exit 19;;\nesac\n");
    let mut pending = Pending(Some(
        Command::new(std::env::current_exe().unwrap())
            .args([CASE, "--exact", "--nocapture"])
            .env(CHILD_DIRECTORY, &root.0)
            .env("PATH", &root.0)
            .env("CYANREX_RUNTIME_MODE", "native-linux")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
    ));
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if pending.0.as_mut().unwrap().try_wait().unwrap().is_some() {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "isolated environment checker timed out"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
    let output = pending.0.take().unwrap().wait_with_output().unwrap();
    drop(pending);
    let cleaned = root.finish();
    assert!(
        before == environment(),
        "parent process environment must remain unchanged"
    );
    assert!(cleaned);
    assert!(output.status.success(), "isolated checker failed");
    assert_eq!(
        String::from_utf8_lossy(&output.stdout)
            .matches(COMPLETE)
            .count(),
        1
    );
}
