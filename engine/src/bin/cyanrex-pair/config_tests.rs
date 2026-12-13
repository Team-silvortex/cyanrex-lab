use super::*;

fn parse_mode(mode: &str, extra: &str) -> Result<Options, ()> {
    let command = format!(
        "{mode} --uid 1001 --gid 1002 --groups 11,12 --directory /tmp/pair --local-node {} {extra}",
        "a".repeat(64)
    );
    parse(command.split_whitespace().map(OsString::from))
}

#[test]
fn distinct_explicit_modes_have_no_fallback_or_automatic_approval() {
    let peer = "b".repeat(64);
    let flags = format!("--peer-node {peer} --protocol 3 --port 4433");
    let lan = "--interface eth0 --address 10.1.2.3 --peer-address 10.1.2.4";
    let connect = format!("{flags} {lan} --instance peer --ca /tmp/ca.pem");
    let accept = format!("{flags} {lan} --cert /tmp/server.pem --key /tmp/server.key");
    assert!(parse_mode("connect-lan", &connect).is_ok());
    assert!(parse_mode("accept-lan", &accept).is_ok());
    assert!(parse_mode("accept-local", &accept).is_err());
    assert!(parse_mode("connect-local", &connect).is_err());
    assert!(parse_mode("accept-lan", &connect).is_err());
    for (needle, invalid) in [
        ("10.1.2.4", "8.8.8.8"),
        ("10.1.2.3", "0.0.0.0"),
        ("10.1.2.4", "10.1.2.3"),
        ("10.1.2.4", "127.0.0.1"),
        ("10.1.2.4", "peer.test"),
        ("10.1.2.4", "10.01.2.4"),
        ("--instance peer", "--instance bad.name"),
        ("--protocol 3", "--protocol 0"),
        ("4433", "443"),
        ("4433", "0"),
        ("4433", "65536"),
        ("4433", "04433"),
        ("/tmp/ca.pem", "ca.pem"),
        ("/tmp/ca.pem", "/tmp/../ca.pem"),
    ] {
        assert!(parse_mode("connect-lan", &connect.replace(needle, invalid)).is_err());
    }
    for tail in [
        " --yes",
        " --auto-approve",
        " --replace bogus",
        " --protocol 3",
        " --ca /other",
    ] {
        assert!(parse_mode("connect-lan", &(connect.clone() + tail)).is_err());
    }
    assert!(parse_mode("connect-lan", &connect.replace(&peer, &"a".repeat(64))).is_err());
    assert!(parse_mode("revoke", "--revision 01 --peer-node bad").is_err());
    assert!(parse_mode("rotate-local", "--revision 18446744073709551616").is_err());
    assert!(parse_mode("show", "--revision 0").is_err());
    assert!(parse_mode("init", "--force").is_err());
}

#[test]
fn replacements_need_a_different_nonlocal_old_pin() {
    let peer = "b".repeat(64);
    let connect =
        format!("--peer-node {peer} --protocol 3 --port 4433 --ca /tmp/ca.pem --replace ");
    for (letter, valid) in [("a", false), ("b", false), ("c", true)] {
        assert_eq!(
            parse_mode("connect-local", &(connect.clone() + &letter.repeat(64))).is_ok(),
            valid
        );
    }
}
