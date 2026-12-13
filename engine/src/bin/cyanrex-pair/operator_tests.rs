use super::*;
use std::{fs::File, io::pipe, os::fd::OwnedFd, time::Duration};

#[test]
fn a_silent_operator_or_an_unread_output_pipe_cannot_reset_the_wait() {
    use crate::clock::Limit;
    let (reader, writer) = pipe().unwrap();
    let mut from = File::from(OwnedFd::from(reader));
    let mut to = File::from(OwnedFd::from(writer));
    let mut budget = Limit::start(Duration::from_millis(10)).unwrap();
    assert!(decisions::read_line(&mut from, &mut budget).is_err());
    assert!(budget.check().is_err());

    // Much larger than the anonymous pipe's capacity. Nobody reads the result.
    let mut budget = Limit::start(Duration::from_millis(20)).unwrap();
    assert!(output(&mut to, &vec![0; 2 * 1024 * 1024], &mut budget).is_err());
    assert!(budget.check().is_err());
}

#[test]
fn only_one_bounded_ascii_decision_is_consumed_per_prompt() {
    for (line, valid) in [
        ("decline\n", true),
        ("confirm-existing abcd\n", true),
        ("decline", false),
        ("\n", false),
        ("approve AAAA\n", false),
        ("decline\napprove 0000\n", false),
        ("decline\r\n", false),
        (" decline\0\n", false),
        (&"f".repeat(145), false),
    ] {
        let (reader, mut writer) = pipe().unwrap();
        writer.write_all(line.as_bytes()).unwrap();
        drop(writer);
        let mut file = File::from(OwnedFd::from(reader));
        let mut limit = clock::Limit::start(Duration::from_secs(1)).unwrap();
        assert_eq!(decisions::read_line(&mut file, &mut limit).is_ok(), valid);
    }
}

#[test]
fn disconnected_output_is_an_error_even_with_a_valid_row() {
    let (reader, writer) = pipe().unwrap();
    drop(reader);
    let mut file = File::from(OwnedFd::from(writer));
    let mut limit = clock::Limit::start(Duration::from_secs(1)).unwrap();
    assert!(output(&mut file, b"{}\n", &mut limit).is_err());
}
