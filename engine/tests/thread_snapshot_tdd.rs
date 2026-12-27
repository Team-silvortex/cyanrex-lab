//! Shared with the browser vectors. A local fingerprint is not a whole-file hash.
use cyanrex_engine::models::collaboration::*;
use uuid::Uuid;

const ABC: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const ROOT: &str = "4f8b42c22dd3729b519ba6f68d2da7cc5b2d606d05daed5ad5128cc03e6c6358";
fn entry(name: &str, size: u64, digest: &str) -> String {
    format!(
        r#"{{"format":"cyanrex.references","version":1,"title":"会议","entries":[{{"name":"{name}","bytes":{size},"chunksSha256":"{digest}","note":"whiteboard"}}]}}"#
    )
}
fn manifest(length: u64, hashes: &[&str], whole: &str) -> FileTransferManifest {
    FileTransferManifest::new(
        WorkspaceRef {
            authority_id: Uuid::from_u128(1).try_into().unwrap(),
            workspace_id: Uuid::from_u128(2).try_into().unwrap(),
        },
        Uuid::from_u128(3).try_into().unwrap(),
        Uuid::from_u128(4).try_into().unwrap(),
        "minutes.mp4",
        length,
        hashes.iter().map(|s| s.parse().unwrap()).collect(),
        whole.parse().unwrap(),
    )
    .unwrap()
}

#[test]
fn canonical_card_requires_one_selected_item_and_nothing_implicit() {
    let raw = entry("minutes.mp4", 3, ROOT);
    let snapshot = ThreadSnapshot::parse(&raw).unwrap();
    assert_eq!(snapshot.name(), "minutes.mp4");
    assert_eq!(snapshot.byte_length(), 3);
    assert_eq!(serde_json::to_string(&snapshot).unwrap(), raw);
    let with_cover = raw.replace(
        "whiteboard\"",
        &format!("whiteboard\",\"cover\":\"{}\"", "A".repeat(15360)),
    );
    assert_eq!(
        serde_json::to_string(&ThreadSnapshot::parse(&with_cover).unwrap()).unwrap(),
        with_cover
    );
    for invalid in [
        format!(" {raw}"),
        raw.replace(
            "whiteboard\"",
            "whiteboard\",\"url\":\"https://example.invalid\"",
        ),
        raw.replace("\"bytes\":3", "\"bytes\":4,\"bytes\":3"),
        raw.replace("board", "board\\n"),
        raw.replace("minutes", "../minutes"),
        raw.replace("会议", " 会议"),
        raw.replace("minutes", "x\u{202e}"),
        raw.replace("会议", &"a".repeat(97)),
        raw.replace("whiteboard", &"🙂".repeat(257)),
        raw.replace("whiteboard", &"a".repeat(65536)),
        raw.replace(ROOT, &ROOT.to_uppercase()),
        raw.replace("\"version\":1", "\"version\":2"),
        raw.replace("}]", "},{}]"),
        with_cover.replace("AAAA", "AA=="),
        entry("minutes.mp4", MAX_FILE_TRANSFER_BYTES + 1, ROOT),
    ] {
        assert!(ThreadSnapshot::parse(&invalid).is_err());
    }
}
#[test]
fn match_requires_size_name_and_the_ordered_digest_of_raw_chunk_digests() {
    let single = manifest(3, &[ABC], ABC);
    let card = ThreadSnapshot::parse(&entry("minutes.mp4", 3, ROOT)).unwrap();
    assert!(card.matches(&single));
    for wrong in [
        entry("minutes.mp4", 3, ABC),
        entry("wrong.bin", 3, ROOT),
        entry("minutes.mp4", 4, ROOT),
    ] {
        assert!(!ThreadSnapshot::parse(&wrong).unwrap().matches(&single));
    }
    let first = "5d2bafc266e711ed1e303de871e5b281fea2083d96e579dd504798bba5a34b42";
    let whole = "8309804db928cf701d443bb03255aa181b5c3e47ca1621d022e284652978e828";
    let multi = ThreadSnapshot::parse(&entry(
        "minutes.mp4",
        4194307,
        "2dc8b922125e191e4d425c5fa5d5bb2b7df9450954173597cb118ba3e87681ae",
    ))
    .unwrap();
    assert!(multi.matches(&manifest(4194307, &[first, ABC], whole)));
    assert!(!multi.matches(&manifest(4194307, &[ABC, first], whole)));
    let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    assert!(ThreadSnapshot::parse(&entry("minutes.mp4", 0, empty))
        .unwrap()
        .matches(&manifest(0, &[], empty)));
}
