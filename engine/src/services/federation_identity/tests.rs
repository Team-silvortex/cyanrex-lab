use super::*;
use ring::signature::{UnparsedPublicKey, ED25519};
use std::{fs, os::unix::fs::PermissionsExt, path::PathBuf};

pub(super) struct Fixture(pub PathBuf);
impl Fixture {
    pub(super) fn new() -> Self {
        let path = std::env::temp_dir().join(format!("cyanrex-node-unit-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        Self(path)
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn hex(text: &str) -> Vec<u8> {
    data_encoding::HEXLOWER.decode(text.as_bytes()).unwrap()
}

// Public RFC 8032 section 7.1 test vector 1, never deployment key material.
fn vector() -> Vec<u8> {
    let mut bytes = MAGIC.to_vec();
    bytes.extend(hex(concat!(
        "3051020101300506032b657004220420",
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
        "812100",
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
    )));
    bytes
}

#[test]
fn public_vector_parses_checked_pkcs8_and_matches_independent_fingerprint_and_signature() {
    let bytes = vector();
    let identity = decode(&bytes).unwrap();
    assert_eq!(
        data_encoding::HEXLOWER.encode(identity.public_key()),
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
    );
    let signature = hex(concat!(
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155",
        "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"
    ));
    // Verify a public independent vector, not only this module's own self-sign/self-verify.
    UnparsedPublicKey::new(&ED25519, identity.public_key())
        .verify(b"", &signature)
        .unwrap();
    assert!(UnparsedPublicKey::new(&ED25519, identity.public_key())
        .verify(b"changed", &signature)
        .is_err());
    let key = Ed25519KeyPair::from_pkcs8(&bytes[MAGIC.len()..]).unwrap();
    assert!(key.sign(b"").as_ref() == signature);
    // Fixed expected value independently computed with Node's SHA-256 implementation.
    assert_eq!(
        identity.fingerprint().as_str(),
        "0a97ac01acc884bcd8eda07a8af3f3831b5ac576fb731bed06e71ce8b9a573c7"
    );
    let output = format!("{identity:?}");
    assert!(!output.contains("9d61b19d"));
    assert!(!output.contains("3051020101"));
}

#[test]
fn malformed_key_envelopes_lengths_algorithms_and_public_private_mismatch_are_rejected() {
    let original = vector();
    let mut cases = vec![
        Vec::new(),
        vec![0; MAX_KEY_BYTES + 1],
        original[..MAGIC.len()].to_vec(),
    ];
    for length in [1, MAGIC.len() - 1, original.len() - 1] {
        cases.push(original[..length].to_vec());
    }
    let mut tail = original.clone();
    tail.push(0);
    cases.push(tail);
    for index in [0, MAGIC.len() - 2, MAGIC.len() + 11, original.len() - 1] {
        let mut changed = original.clone();
        changed[index] ^= 1;
        cases.push(changed);
    }
    // PKCS#8 v1 omits the public key and cannot perform the required consistency check.
    let mut v1 = MAGIC.to_vec();
    v1.extend(hex(concat!(
        "302e020100300506032b657004220420",
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"
    )));
    cases.push(v1);
    for bytes in cases {
        assert_eq!(decode(&bytes), Err(NodeIdentityError::InvalidKey));
    }
}

#[test]
fn existing_fingerprint_shape_does_not_become_remote_possession_or_an_authority() {
    let identity = decode(&vector()).unwrap();
    let claim: NodeFingerprint = identity.fingerprint().as_str().parse().unwrap();
    assert_eq!(&claim, identity.fingerprint());
    // No transport/pairing conversion is exported; the old public type remains a claimed label.
    assert_eq!(claim.to_string().len(), 64);
}
