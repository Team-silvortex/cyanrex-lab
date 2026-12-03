#![cfg(target_os = "linux")]
//! Actual local-only subprocesses over private disposable synthetic identity state.
#[allow(dead_code)]
#[path = "platform_config_input/kernel.rs"]
mod kernel;

use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    ffi::OsString,
    fs,
    os::{
        fd::{FromRawFd, OwnedFd},
        unix::{
            ffi::OsStringExt,
            fs::{symlink, MetadataExt, PermissionsExt},
        },
    },
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
};

const CANARY: &str = "synthetic-node-cli-private-input-never-echo-4f78";

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("cyanrex-node-cli-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        Self(path)
    }
    fn directory(&self, name: &str) -> PathBuf {
        let path = self.0.join(name);
        fs::create_dir(&path).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        path
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn command() -> Command {
    Command::new(env!("CARGO_BIN_EXE_cyanrex-node"))
}

fn arguments(mode: &str, directory: &Path) -> Vec<OsString> {
    let identity = kernel::Identity::current();
    assert!(
        identity.safe_ids(),
        "CLI fixture needs an ordinary non-root identity"
    );
    [
        mode.into(),
        "--uid".into(),
        identity.uid[0].to_string().into(),
        "--gid".into(),
        identity.gid[0].to_string().into(),
        "--groups".into(),
        if identity.groups.is_empty() {
            "none".into()
        } else {
            identity
                .groups
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",")
                .into()
        },
        "--directory".into(),
        directory.as_os_str().to_owned(),
    ]
    .into()
}

fn safe_command(mode: &str, directory: &Path) -> Command {
    let mut child = command();
    child.args(arguments(mode, directory));
    kernel::clear_child_capabilities(&mut child);
    child
}

fn rejected(output: Output, code: i32) {
    assert_eq!(output.status.code(), Some(code));
    assert!(output.stdout.is_empty());
    assert!(!output.stderr.is_empty() && output.stderr.len() <= 512);
    assert!(!String::from_utf8_lossy(&output.stderr).contains(CANARY));
    assert!(!String::from_utf8_lossy(&output.stderr).contains("panicked"));
}

fn public(output: Output) -> Value {
    assert!(output.status.success());
    assert!(output.stderr.is_empty());
    assert!(output.stdout.len() <= 512 && output.stdout.ends_with(b"\n"));
    let value: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(value.as_object().unwrap().len(), 6);
    assert_eq!(value["schema_version"], 1);
    assert_eq!(value["algorithm"], "ed25519");
    assert_eq!(value["local_only"], true);
    assert_eq!(value["paired"], false);
    for field in ["public_key", "node_fingerprint"] {
        let text = value[field].as_str().unwrap();
        assert_eq!(text.len(), 64);
        assert!(text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)));
    }
    for forbidden in [
        CANARY,
        "private_key",
        "seed",
        "directory",
        "authority_id",
        "workspace",
        "session",
    ] {
        assert!(!String::from_utf8_lossy(&output.stdout).contains(forbidden));
    }
    value
}

fn snapshot(directory: &Path) -> BTreeMap<OsString, (u64, u64, u32, u64, String)> {
    fs::read_dir(directory)
        .unwrap()
        .map(|entry| {
            let entry = entry.unwrap();
            let metadata = fs::symlink_metadata(entry.path()).unwrap();
            let digest = format!("{:x}", Sha256::digest(fs::read(entry.path()).unwrap()));
            (
                entry.file_name(),
                (
                    metadata.dev(),
                    metadata.ino(),
                    metadata.mode(),
                    metadata.nlink(),
                    digest,
                ),
            )
        })
        .collect()
}

fn broken_pipe() -> OwnedFd {
    let mut descriptors = [-1; 2];
    // SAFETY: pipe2 fills a real two-element array; each fresh descriptor is owned once.
    assert_eq!(
        unsafe { libc::pipe2(descriptors.as_mut_ptr(), libc::O_CLOEXEC) },
        0
    );
    let (reader, writer) = unsafe {
        (
            OwnedFd::from_raw_fd(descriptors[0]),
            OwnedFd::from_raw_fd(descriptors[1]),
        )
    };
    drop(reader);
    writer
}

#[test]
fn exact_help_is_fixed_and_succeeds_without_identity_or_storage_selection() {
    let output = command().arg("--help").output().unwrap();
    assert!(output.status.success() && output.stderr.is_empty());
    assert!(output.stdout.len() <= 512);
    let help = String::from_utf8(output.stdout).unwrap();
    for field in [
        "cyanrex-node",
        "identity-init",
        "identity-show",
        "--uid",
        "--gid",
        "--groups",
        "--directory",
    ] {
        assert!(help.contains(field));
    }
}

#[test]
fn missing_extra_non_utf8_and_unbounded_private_arguments_never_echo() {
    for args in [
        vec![],
        vec![CANARY],
        vec!["--help", CANARY],
        vec!["identity-init"],
        vec!["serve", CANARY],
    ] {
        rejected(command().args(args).output().unwrap(), 64);
    }
    let f = Fixture::new();
    let mut args = arguments("identity-show", &f.0.join(CANARY));
    args[8] = OsString::from_vec(vec![0xff]);
    rejected(command().args(&args).output().unwrap(), 64);
    args[8] = OsString::from(CANARY.repeat(200));
    rejected(command().args(&args).output().unwrap(), 64);
    assert_eq!(fs::read_dir(&f.0).unwrap().count(), 0);
}

#[test]
fn wrong_process_policy_precedes_even_missing_private_directory_access() {
    let f = Fixture::new();
    let missing = f.0.join(CANARY);
    let mut args = arguments("identity-init", &missing);
    args[2] = if unsafe { libc::getuid() } == 1 {
        "2".into()
    } else {
        "1".into()
    };
    rejected(command().args(args).output().unwrap(), 77);
    assert!(!missing.exists());
    assert_eq!(fs::read_dir(&f.0).unwrap().count(), 0);
}

#[test]
fn explicit_init_and_fresh_process_show_are_stable_and_second_init_cannot_replace_identity() {
    let f = Fixture::new();
    let directory = f.directory(CANARY);
    let initial = public(safe_command("identity-init", &directory).output().unwrap());
    let original = snapshot(&directory);
    assert!(!original.is_empty());
    assert_eq!(
        public(safe_command("identity-show", &directory).output().unwrap()),
        initial
    );
    rejected(
        safe_command("identity-init", &directory).output().unwrap(),
        74,
    );
    assert!(
        snapshot(&directory) == original,
        "failed init must retain the original identity bytes and inode"
    );
    assert_eq!(
        public(safe_command("identity-show", &directory).output().unwrap()),
        initial
    );
    assert!(snapshot(&directory) == original, "show must be read-only");
}

#[test]
fn missing_show_and_unsafe_directory_permissions_or_symlink_never_create_or_adopt() {
    let f = Fixture::new();
    let missing = f.0.join(CANARY);
    rejected(
        safe_command("identity-show", &missing).output().unwrap(),
        74,
    );
    assert!(!missing.exists());
    let empty = f.directory("empty");
    rejected(safe_command("identity-show", &empty).output().unwrap(), 74);
    assert_eq!(fs::read_dir(&empty).unwrap().count(), 0);
    let unsafe_directory = f.directory("unsafe");
    fs::set_permissions(&unsafe_directory, fs::Permissions::from_mode(0o755)).unwrap();
    rejected(
        safe_command("identity-init", &unsafe_directory)
            .output()
            .unwrap(),
        74,
    );
    assert_eq!(fs::read_dir(&unsafe_directory).unwrap().count(), 0);
    let link = f.0.join("link");
    symlink(&empty, &link).unwrap();
    rejected(safe_command("identity-init", &link).output().unwrap(), 74);
    assert_eq!(fs::read_dir(&empty).unwrap().count(), 0);
}

#[test]
fn unsafe_key_permissions_are_rejected_without_silent_repair_or_replacement() {
    let f = Fixture::new();
    let directory = f.directory("owned");
    let original = public(safe_command("identity-init", &directory).output().unwrap());
    let key = directory.join("node-identity-v1.pk8");
    assert_eq!(fs::symlink_metadata(&key).unwrap().mode() & 0o7777, 0o400);
    fs::set_permissions(&key, fs::Permissions::from_mode(0o600)).unwrap();
    let tampered = snapshot(&directory);
    rejected(
        safe_command("identity-show", &directory).output().unwrap(),
        74,
    );
    rejected(
        safe_command("identity-init", &directory).output().unwrap(),
        74,
    );
    assert!(snapshot(&directory) == tampered);
    fs::set_permissions(&key, fs::Permissions::from_mode(0o400)).unwrap();
    assert_eq!(
        public(safe_command("identity-show", &directory).output().unwrap()),
        original
    );
}

#[test]
fn inherited_environment_does_not_select_identity_or_enable_an_application_database() {
    let f = Fixture::new();
    let directory = f.directory("explicit");
    rejected(
        command()
            .env("CYANREX_NODE_DIRECTORY", CANARY)
            .env("DATABASE_URL", CANARY)
            .output()
            .unwrap(),
        64,
    );
    let actual = public(
        safe_command("identity-init", &directory)
            .env("CYANREX_NODE_DIRECTORY", CANARY)
            .env("DATABASE_URL", CANARY)
            .env("CYANREX_DB_FALLBACK", "true")
            .env("CYANREX_PLATFORM_CONFIG", CANARY)
            .output()
            .unwrap(),
    );
    assert_eq!(
        public(safe_command("identity-show", &directory).output().unwrap()),
        actual
    );
    assert_eq!(fs::read_dir(&f.0).unwrap().count(), 1);
}

#[test]
fn broken_stdout_reports_io_failure_but_does_not_claim_init_rollback_or_retry() {
    let f = Fixture::new();
    let directory = f.directory("owned");
    rejected(
        safe_command("identity-init", &directory)
            .stdout(Stdio::from(broken_pipe()))
            .output()
            .unwrap(),
        74,
    );
    let original = snapshot(&directory);
    assert!(
        !original.is_empty(),
        "the identity can already be persisted before stdout fails"
    );
    let observed = public(safe_command("identity-show", &directory).output().unwrap());
    rejected(
        safe_command("identity-init", &directory).output().unwrap(),
        74,
    );
    rejected(
        safe_command("identity-show", &directory)
            .stdout(Stdio::from(broken_pipe()))
            .output()
            .unwrap(),
        74,
    );
    assert_eq!(
        public(safe_command("identity-show", &directory).output().unwrap()),
        observed
    );
    assert!(snapshot(&directory) == original);
}

#[test]
fn closed_help_or_diagnostic_pipes_cannot_panic_or_report_false_success() {
    rejected(
        command()
            .arg("--help")
            .stdout(Stdio::from(broken_pipe()))
            .output()
            .unwrap(),
        74,
    );
    let output = command()
        .stderr(Stdio::from(broken_pipe()))
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(64));
    assert!(output.stdout.is_empty() && output.stderr.is_empty());
}
