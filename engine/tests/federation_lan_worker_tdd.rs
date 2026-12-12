#![cfg(target_os = "linux")]
//! Exercise the pipe contract without ever satisfying the network process gate.
use std::{
    io::{pipe, Write},
    process::{Command, Stdio},
};

const CANARY: &str = "synthetic-private-panel";

fn command() -> Command {
    let mut worker = Command::new(env!("CARGO_BIN_EXE_cyanrex-lan-worker"));
    // SAFETY: getuid is a read-only query without arguments.
    let other_uid = if unsafe { libc::getuid() } == 1 {
        "2"
    } else {
        "1"
    };
    worker.args([
        "watch-lan",
        "--uid",
        other_uid,
        "--gid",
        "1",
        "--groups",
        "none",
        "--interface",
        "no-such-lan",
        "--address",
        "10.23.0.1",
        "--timeout-ms",
        "2000",
        "--instance",
        "panel-one",
        "--host",
        "host-one",
        "--port",
        "4433",
        "--ttl",
        "120",
        "--advertisement",
        CANARY,
        "--duration-seconds",
        "4",
    ]);
    worker
}

fn reject(worker: &mut Command, code: i32) {
    let output = worker.output().unwrap();
    assert_eq!(output.status.code(), Some(code));
    assert!(output.stdout.is_empty());
    assert!(!output.stderr.is_empty() && output.stderr.len() <= 512);
    assert!(!String::from_utf8_lossy(&output.stderr).contains(CANARY));
}

#[test]
fn valid_pipes_still_require_exact_identity_before_decoding_claims() {
    let (reader, _writer) = pipe().unwrap();
    reject(command().stdin(reader), 77);
}

#[test]
fn invalid_command_is_rejected_before_the_panel_or_process_checks() {
    reject(command().arg("--retry"), 64);
    reject(
        &mut Command::new(env!("CARGO_BIN_EXE_cyanrex-lan-worker")),
        64,
    );
}

#[test]
fn either_stream_redirected_to_a_device_is_rejected() {
    reject(command().stdin(Stdio::null()), 74);
    let (reader, _writer) = pipe().unwrap();
    reject(command().stdin(reader).stdout(Stdio::null()), 74);
}

#[test]
fn a_closed_control_pipe_is_rejected_even_before_identity_checks() {
    let (reader, writer) = pipe().unwrap();
    drop(writer);
    reject(command().stdin(reader), 74);
}

#[test]
fn an_input_byte_is_never_a_control_message_even_if_the_writer_closes() {
    let (reader, mut writer) = pipe().unwrap();
    writer.write_all(CANARY.as_bytes()).unwrap();
    reject(command().stdin(reader.try_clone().unwrap()), 74);
    drop(writer);
    reject(command().stdin(reader), 74);
}

#[test]
fn the_control_pipe_and_output_pipe_must_have_separate_owners() {
    let (reader, writer) = pipe().unwrap();
    reject(command().stdin(reader).stdout(writer), 74);
}

#[test]
fn a_missing_output_reader_disallows_startup() {
    let (reader, _writer) = pipe().unwrap();
    let (output, writer) = pipe().unwrap();
    drop(output);
    reject(command().stdin(reader).stdout(writer), 74);
}
