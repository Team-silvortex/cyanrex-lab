pub use cyanrex_engine::services::work_groups::{Config, Error};
use cyanrex_engine::services::work_groups::{Journal, Service, Signed, StorageError};
use data_encoding::HEXLOWER;
use ring::signature::{Ed25519KeyPair, KeyPair};
pub use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

pub type Room = Service<Memory>;
pub type Reply = Result<Value, Error>;
pub const ORIGIN: &str = "http://127.0.0.1:12345";
pub const AUTHORITY: &str = "574a3d06-aaf7-49b2-96a3-b4e2fe2396dd";

#[derive(Clone, Default)]
pub struct Memory(pub Arc<Mutex<Option<Vec<u8>>>>, pub bool);
impl Journal for Memory {
    fn load(&mut self) -> Result<Vec<u8>, StorageError> {
        self.0.lock().unwrap().clone().ok_or(StorageError)
    }
    fn check(&self) -> Result<(), StorageError> {
        Ok(())
    }
    fn save(&mut self, bytes: &[u8], create: bool) -> Result<(), StorageError> {
        let mut value = self.0.lock().unwrap();
        if value.is_some() == create {
            return Err(StorageError);
        }
        *value = Some(bytes.to_vec());
        if self.1 {
            return Err(StorageError);
        }
        Ok(())
    }
}

pub fn config() -> Config {
    Config {
        origin: ORIGIN.into(),
        authority: AUTHORITY.parse().unwrap(),
        founder: key(1).parse().unwrap(),
    }
}
pub fn fresh() -> (Room, Memory) {
    let db = Memory::default();
    Service::initialize(config(), db.clone()).unwrap();
    (Service::open(config(), db.clone()).unwrap(), db)
}

fn pair(id: u8) -> Ed25519KeyPair {
    Ed25519KeyPair::from_seed_unchecked(&[id; 32]).unwrap()
}
pub fn key(id: u8) -> String {
    HEXLOWER.encode(pair(id).public_key().as_ref())
}
pub fn id(number: u128) -> String {
    Uuid::from_u128(number).to_string()
}
pub fn hash(raw: &str) -> String {
    HEXLOWER.encode(&Sha256::digest(raw.as_bytes()))
}

pub fn signed(room: &mut Room, id: u8, payload: &str) -> Signed {
    let actor = key(id);
    let proof = room.challenge(actor.parse().unwrap()).unwrap();
    let challenge = serde_json::to_value(&proof).unwrap();
    let bytes = serde_json::to_vec(&json!([
        "cyanrex.group",
        1,
        ORIGIN,
        AUTHORITY,
        actor,
        challenge["nonce"],
        payload
    ]))
    .unwrap();
    serde_json::from_value(json!({
        "actor":actor,"nonce":challenge["nonce"],"payload":payload,
        "signature":HEXLOWER.encode(pair(id).sign(&bytes).as_ref())
    }))
    .unwrap()
}
pub fn raw(room: &mut Room, who: u8, value: Value) -> Reply {
    let proof = signed(room, who, &value.to_string());
    room.apply(proof)
}
pub fn change(op: u128, group: u128, term: u128, audience: u32, action: Value) -> Value {
    json!({"kind":"change","operation":id(op),"group":id(group),
        "term":(term!=0).then(||id(term)), "audience":audience,"action":action})
}
pub fn edit(
    room: &mut Room,
    who: u8,
    op: u128,
    group: u128,
    term: u128,
    audience: u32,
    action: Value,
) -> Reply {
    raw(room, who, change(op, group, term, audience, action))
}
pub fn view(room: &mut Room, who: u8, group: u128) -> Reply {
    raw(room, who, json!({"kind":"open","group":id(group)}))
}
pub fn home(room: &mut Room, who: u8) -> Value {
    raw(room, who, json!({"kind":"home"})).unwrap()
}
pub fn create(room: &mut Room, group: u128) {
    edit(
        room,
        1,
        group,
        group,
        0,
        0,
        json!({"type":"create","name":"Archive","alias":"Lin"}),
    )
    .unwrap();
}
pub fn invite(room: &mut Room, who: u8, op: u128, group: u128, audience: u32) -> Reply {
    edit(
        room,
        1,
        op,
        group,
        group,
        audience,
        json!({"type":"invite","recipient":key(who)}),
    )
}
pub fn join(room: &mut Room, who: u8, invite: u128, op: u128, group: u128) -> Reply {
    edit(
        room,
        who,
        op,
        group,
        0,
        0,
        json!({"type":"join","invitation":id(invite),"alias":"Guest"}),
    )
}
pub fn trio() -> (Room, Memory) {
    let (mut room, db) = fresh();
    create(&mut room, 1);
    invite(&mut room, 2, 2, 1, 1).unwrap();
    invite(&mut room, 3, 3, 1, 1).unwrap();
    join(&mut room, 2, 2, 4, 1).unwrap();
    join(&mut room, 3, 3, 5, 1).unwrap();
    (room, db)
}
pub fn post(text: &str) -> Value {
    json!({"type":"post","text":text,"mandate":null})
}
pub fn read(room: &mut Room, who: u8, term: u128, archive: u128) -> Reply {
    raw(
        room,
        who,
        json!({"kind":"read","group":id(1),"term":id(term),"archive":id(archive)}),
    )
}
pub fn minutes() -> Value {
    let raw = r#"{"format":"cyanrex.text-handoff","version":1,"revision":3,"filename":"纪要.md","language":"markdown","text":"hello 🌊\n"}"#;
    let mut copy: Value = serde_json::from_str(raw).unwrap();
    copy["checksum"] = json!(hash(raw));
    copy
}
