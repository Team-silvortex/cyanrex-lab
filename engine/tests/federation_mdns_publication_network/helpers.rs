// Preserve the probe fixture's existing namespace, capability, FD, TCP and exact UDP checks.
include!("../federation_mdns_probing_network/helpers.rs");

pub(super) fn publication_case(expected_udp: u64, case: impl FnOnce()) {
    assert_eq!(
        std::env::var("CYANREX_MDNS_TEST_WITH_PUBLICATION").unwrap(),
        "1"
    );
    network_case(expected_udp, case);
}

// Keep the TTL below remaining F0 lifetime so every byte, including every TTL, is predictable.
pub(super) fn stable_declaration(now: u64) -> MdnsAnnouncement {
    let advertisement = PeerAdvertisement::parse(
        &serde_json::to_vec(&json!({
            "schema_version":1,"node_fingerprint":"b".repeat(64),
            "authority_id":"8b075b0b-8118-4c37-9224-337ba22f40c6",
            "protocol":{"min":1,"max":3},"offered_capabilities":[],
            "required_capabilities":[],"issued_at":now-1,"expires_at":now+60,
            "hints":[{"kind":"direct","address":"10.23.0.1:4433"}]
        }))
        .unwrap(),
    )
    .unwrap();
    MdnsAnnouncement::new(
        "node-one",
        "host-one",
        "10.23.0.1:4433".parse().unwrap(),
        &advertisement,
        now,
        30,
    )
    .unwrap()
}

pub(super) fn channel_identities() -> Vec<(String, String)> {
    let sockets = fs::read_to_string("/proc/self/net/udp").unwrap();
    let mut identities = Vec::new();
    for line in sockets.lines().skip(1) {
        let fields: Vec<_> = line.split_whitespace().collect();
        if fields[1].ends_with(":14E9") {
            identities.push((fields[1].to_owned(), fields[9].to_owned()));
        }
    }
    identities.sort();
    assert_eq!(identities.len(), 2);
    assert_eq!(identities[0].0, "0100170A:14E9");
    assert_eq!(identities[1].0, "FB0000E0:14E9");
    identities
}

pub(super) fn assert_channels_closed() {
    no_listener();
}

pub(super) fn send_multicast(bytes: &[u8]) {
    rpc(json!({"op":"send","ip":"10.23.0.2","port":5353,"ttl":255,
        "destination":"224.0.0.251","data":bytes}));
}

pub(super) fn send_unicast(bytes: &[u8]) {
    rpc(json!({"op":"send","ip":"10.23.0.2","port":5353,"ttl":255,
        "destination":"10.23.0.1","data":bytes}));
}

pub(super) struct Capture;

impl Capture {
    pub(super) fn arm() -> Self {
        rpc(json!({"op":"arm-publication"}));
        Self
    }

    pub(super) fn arm_presence() -> Self {
        rpc(json!({"op":"arm-presence"}));
        Self
    }

    pub(super) fn expect(&self, expected: &[u8]) -> u64 {
        let response = rpc(json!({"op":"next-publication"}));
        assert_eq!(response["source"], "10.23.0.1");
        assert_eq!(response["port"], 5353);
        assert_eq!(response["ttl"], 255);
        let data: Vec<u8> = serde_json::from_value(response["data"].clone()).unwrap();
        assert_eq!(data, expected);
        response["ns"].as_u64().unwrap()
    }

    pub(super) fn expect_start(&self, declaration: &MdnsAnnouncement, now: u64) -> u64 {
        let probe = declaration.encode_probe_at(now).unwrap();
        for _ in 0..3 {
            self.expect(&probe);
        }
        self.expect(&declaration.encode_at(now).unwrap())
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        // Free the peer between ignored tests even when a packet assertion failed.
        let close = || rpc(json!({"op":"close-publication"}));
        if std::thread::panicking() {
            let _ = std::panic::catch_unwind(close);
        } else {
            close();
        }
    }
}
