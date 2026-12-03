//! Pure metadata projection only: no SQL, current-Session or stable-page claim.
use super::*;
use crate::{models::collaboration::WorkspaceRef, timestamp::UtcTimestamp};
use serde_json::json;

fn reference(id: &str) -> TaskRef {
    TaskRef {
        workspace: WorkspaceRef {
            authority_id: "00000000-0000-0000-0000-000000000001".parse().unwrap(),
            workspace_id: "00000000-0000-0000-0000-000000000002".parse().unwrap(),
        },
        task_id: id.parse().unwrap(),
    }
}

fn entry(reference: TaskRef, updated_at: UtcTimestamp) -> TaskContentIndexEntry {
    TaskContentIndexEntry {
        reference,
        revision: 7.try_into().unwrap(),
        title: "Notes, not a required code payload".into(),
        status: TaskStatus::Draft,
        definition_ref: None,
        updated_at,
        payload_items: 1,
    }
}

// Requires the private response projection itself, not just its serialization, to own time.
fn owned_projection_time(entry: &IndexEntry) -> UtcTimestamp {
    entry.updated_at
}

#[test]
fn index_owned_time_projection_keeps_legacy_autosi_offsets_nanos_and_raw_leaps() {
    let reference = reference("00000000-0000-0000-0000-000000000003");
    for (input, canonical) in [
        ("1970-01-01T01:00:00+01:00", "1970-01-01T00:00:00Z"),
        ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
        (
            "1970-01-01T00:00:01.123400000Z",
            "1970-01-01T00:00:01.123400Z",
        ),
        (
            "1969-12-31T23:59:59.999999999Z",
            "1969-12-31T23:59:59.999999999Z",
        ),
        ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
        ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999999999Z",
        ),
        (
            "2016-12-31T23:59:60.123456789Z",
            "2016-12-31T23:59:60.123456789Z",
        ),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
    ] {
        let time = UtcTimestamp::parse_wire(input).unwrap();
        let projected = IndexEntry::from(entry(reference, time));
        assert_eq!(owned_projection_time(&projected), time);
        assert_eq!(
            serde_json::to_value(projected).unwrap(),
            json!({
                "reference": reference, "revision":7,
                "title":"Notes, not a required code payload", "status":"draft",
                "definition_ref":null, "updated_at":canonical, "payload_items":1
            }),
            "all existing metadata keys and explicit nulls stay exact: {input}"
        );
    }
}

#[test]
fn index_time_cutover_preserves_given_task_id_page_order_and_explicit_cursor() {
    let first = reference("00000000-0000-0000-0000-000000000003");
    let second = reference("00000000-0000-0000-0000-000000000004");
    let future = UtcTimestamp::parse_wire("+262142-12-31T23:59:60.999999999Z").unwrap();
    let past = UtcTimestamp::parse_wire("-262143-01-01T00:00:00Z").unwrap();
    for next_after in [None, Some(second)] {
        let page = IndexResponse::from(TaskContentIndexPage {
            entries: vec![entry(first, future), entry(second, past)],
            next_after,
        });
        assert_eq!(page.entries[0].reference, first);
        assert_eq!(page.entries[1].reference, second);
        assert_eq!(owned_projection_time(&page.entries[0]), future);
        assert_eq!(owned_projection_time(&page.entries[1]), past);
        let wire = serde_json::to_value(page).unwrap();
        assert_eq!(wire["schema_version"], 1);
        assert_eq!(wire["entries"][0]["reference"], json!(first));
        assert_eq!(wire["entries"][1]["reference"], json!(second));
        assert_eq!(wire["next_after"], json!(next_after));
        assert_eq!(wire.as_object().unwrap().len(), 3);
        assert_eq!(wire["entries"][0].as_object().unwrap().len(), 7);
    }
}
