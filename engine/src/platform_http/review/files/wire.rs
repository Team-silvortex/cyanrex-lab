//! Strict projections. There are no client-supplied accounts, grants, paths,
//! storage identifiers, remote addresses or executable payload instructions.
use super::*;
use crate::platform_http::contract::{parse, MapOnly};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "lowercase", try_from = "String")]
enum Side {
    Inbox,
    Outbox,
}

impl TryFrom<String> for Side {
    type Error = &'static str;
    fn try_from(value: String) -> std::result::Result<Self, Self::Error> {
        match value.as_str() {
            "inbox" => Ok(Self::Inbox),
            "outbox" => Ok(Self::Outbox),
            _ => Err("invalid mailbox"),
        }
    }
}

#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(deny_unknown_fields)]
pub(super) struct Thread {
    schema_version: CoreSchemaVersion,
    #[serde(rename = "box")]
    side: Side,
    delegation_id: ReviewDelegationId,
    delegation_revision: RevisionNumber,
    task_id: TaskId,
    task_revision: RevisionNumber,
    peer_id: PrincipalId,
}

impl Thread {
    fn checked(self) -> Result<Self> {
        if u64::from(self.delegation_revision) != 1 {
            return Err(invalid());
        }
        Ok(self)
    }

    pub(super) fn operation(
        self,
        workspace: &Arc<FileWorkspace>,
        id: Option<Uuid>,
        action: Action,
    ) -> ReviewThreadRequest {
        let side = match self.side {
            Side::Inbox => SessionReviewSide::Inbox,
            Side::Outbox => SessionReviewSide::Outbox,
        };
        let selection = Selection {
            task_id: self.task_id,
            task_revision: self.task_revision,
            peer_id: self.peer_id,
        };
        let op = Operation {
            workspace: Arc::clone(workspace),
            selection,
            id,
            action,
        };
        ReviewThreadRequest {
            side,
            id: self.delegation_id,
            revision: self.delegation_revision,
            action: ReviewThreadAction::Files(Box::new(op)),
        }
    }
}

pub(super) enum Step {
    Reply,
    Upload(u32),
    Progress(u32),
    Publish,
    Manifest,
    Chunk(u32),
}

pub(super) struct Command {
    pub thread: Thread,
    pub id: Option<Uuid>,
    pub action: Action,
    pub step: Step,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Card {
    thread: MapOnly<Thread>,
    snapshot_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Send {
    thread: MapOnly<Thread>,
    snapshot_id: String,
    confirm: bool,
    snapshot: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reserve {
    thread: MapOnly<Thread>,
    snapshot_id: String,
    confirm: bool,
    sha256: Sha256Digest,
    chunk_sha256: Vec<Sha256Digest>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OriginalRequest {
    thread: MapOnly<Thread>,
    snapshot_id: String,
    sha256: Sha256Digest,
    confirm: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Block {
    thread: MapOnly<Thread>,
    snapshot_id: String,
    sha256: Sha256Digest,
    confirm: bool,
    index: u32,
}

fn card(value: &str, confirmed: bool) -> Result<Uuid> {
    let id = Uuid::parse_str(value).map_err(|_| invalid())?;
    if !confirmed
        || id.to_string() != value
        || id.get_version() != Some(uuid::Version::Random)
        || id.get_variant() != uuid::Variant::RFC4122
    {
        return Err(invalid());
    }
    Ok(id)
}

pub(super) fn decode(route: &str, bytes: &[u8]) -> Result<Command> {
    let (thread, id, action, step) = match route {
        "list" => {
            return Ok(Command {
                thread: parse::<Thread>(bytes)?.checked()?,
                id: None,
                action: Action::List,
                step: Step::Reply,
            })
        }
        "send" => {
            let item: Send = parse(bytes)?;
            let document = ThreadSnapshot::parse(&item.snapshot).map_err(|_| invalid())?;
            (
                item.thread.0,
                card(&item.snapshot_id, item.confirm)?,
                Action::Send(document),
                Step::Reply,
            )
        }
        "status" => {
            let item: Card = parse(bytes)?;
            (
                item.thread.0,
                card(&item.snapshot_id, true)?,
                Action::Status,
                Step::Reply,
            )
        }
        "reserve" => {
            let item: Reserve = parse(bytes)?;
            if item.chunk_sha256.len() > MAX_FILE_TRANSFER_CHUNKS {
                return Err(invalid());
            }
            (
                item.thread.0,
                card(&item.snapshot_id, item.confirm)?,
                Action::Reserve(item.sha256, item.chunk_sha256),
                Step::Reply,
            )
        }
        "upload" | "progress" | "chunk" => {
            let item: Block = parse(bytes)?;
            if item.index as usize >= MAX_FILE_TRANSFER_CHUNKS {
                return Err(invalid());
            }
            let (action, step) = match route {
                "upload" => (Action::Stage(item.sha256), Step::Upload(item.index)),
                "progress" => (Action::Stage(item.sha256), Step::Progress(item.index)),
                _ => (Action::Receive(item.sha256), Step::Chunk(item.index)),
            };
            (
                item.thread.0,
                card(&item.snapshot_id, item.confirm)?,
                action,
                step,
            )
        }
        "publish" | "allow" | "revoke" | "manifest" => {
            let item: OriginalRequest = parse(bytes)?;
            let (action, step) = match route {
                "publish" => (Action::Publish(item.sha256), Step::Publish),
                "allow" => (Action::Allow(item.sha256), Step::Reply),
                "revoke" => (Action::Revoke(item.sha256), Step::Reply),
                _ => (Action::Receive(item.sha256), Step::Manifest),
            };
            (
                item.thread.0,
                card(&item.snapshot_id, item.confirm)?,
                action,
                step,
            )
        }
        _ => return Err(absent()),
    };
    Ok(Command {
        thread: thread.checked()?,
        id: Some(id),
        action,
        step,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn thread() -> Value {
        json!({"schema_version":1,"box":"inbox","delegation_id":Uuid::new_v4(),
            "delegation_revision":1,"task_id":Uuid::new_v4(),"task_revision":1,
            "peer_id":Uuid::new_v4()})
    }
    fn command() -> Value {
        json!({"thread":thread(),"snapshot_id":Uuid::new_v4(),
            "sha256":"a".repeat(64),"confirm":true})
    }
    fn accepts(route: &str, value: &Value) -> bool {
        decode(route, &serde_json::to_vec(value).unwrap()).is_ok()
    }

    #[test]
    fn strict_thread_wire_has_no_ambient_selectors() {
        let mut item = thread();
        assert!(accepts("list", &item));
        for (field, invalid) in [
            ("schema_version", json!(2)),
            ("box", json!({"inbox":null})),
            ("delegation_revision", json!(0)),
            ("delegation_revision", json!(2)),
            ("task_revision", json!(-1)),
            ("peer_id", json!(Uuid::nil())),
            ("path", json!("/private")),
            ("grant_id", json!(Uuid::new_v4())),
            ("issuer", json!(Uuid::new_v4())),
        ] {
            item[field] = invalid;
            assert!(!accepts("list", &item), "{field}");
            item = thread();
        }
        let raw = serde_json::to_string(&item)
            .unwrap()
            .replacen('{', r#"{"task_revision":1,"#, 1);
        assert!(decode("list", raw.as_bytes()).is_err());
    }

    #[test]
    fn every_original_action_requires_explicit_confirmation() {
        for route in [
            "allow", "revoke", "publish", "manifest", "reserve", "chunk", "upload", "progress",
        ] {
            let mut c = command();
            match route {
                "reserve" => c["chunk_sha256"] = json!(["a".repeat(64)]),
                "chunk" | "upload" | "progress" => c["index"] = json!(0),
                _ => (),
            }
            assert!(accepts(route, &c), "{route}");
            for bad in [json!(false), Value::Null, json!("true"), json!(1)] {
                c["confirm"] = bad;
                assert!(!accepts(route, &c), "{route}");
            }
            c.as_object_mut().unwrap().remove("confirm");
            assert!(!accepts(route, &c), "{route}");
            c["confirm"] = json!(true);
            let raw = serde_json::to_string(&c)
                .unwrap()
                .replacen('{', r#"{"confirm":true,"#, 1);
            assert!(decode(route, raw.as_bytes()).is_err());
            c["thread"] = json!([]);
            assert!(!accepts(route, &c), "{route}");
        }
    }

    #[test]
    fn block_coordinates_are_bounded_and_card_ids_are_canonical() {
        let mut c = command();
        for route in ["chunk", "upload", "progress"] {
            c["index"] = json!(MAX_FILE_TRANSFER_CHUNKS - 1);
            assert!(accepts(route, &c));
            for bad in [
                json!(-1),
                json!(MAX_FILE_TRANSFER_CHUNKS),
                json!(0.5),
                json!("0"),
            ] {
                c["index"] = bad;
                assert!(!accepts(route, &c));
            }
        }
        let mut c = command();
        for id in [
            Uuid::nil().to_string(),
            Uuid::new_v4().simple().to_string(),
            "ffffffff-ffff-4fff-ffff-ffffffffffff".into(),
            "AAAAAAAA-AAAA-4AAA-BAAA-AAAAAAAAAAAA".into(),
        ] {
            c["snapshot_id"] = json!(id);
            assert!(!accepts("manifest", &c));
        }
    }
}
