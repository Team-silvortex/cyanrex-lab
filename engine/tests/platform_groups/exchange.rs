use super::fixture::*;

#[test]
fn signatures_without_an_opted_in_contact_cannot_publish_as_another_group() {
    let (mut service, db) = trio();
    let old = db.0.lock().unwrap().clone();
    let room = view(&mut service, 1, 1).unwrap();
    assert!(room.get("exchange").is_none());
    for (who, term) in [(1, 1), (2, 4)] {
        let probe = json!({"kind":"exchange","group":id(1),"term":id(term),"audience":3,
            "viewer":id(100),"step":{"type":"view"}});
        assert_eq!(raw(&mut service, who, probe.clone()), Err(Error::Denied));
        let mut injected = probe;
        injected["step"]["endpoint"] = json!("127.0.0.1:12000");
        assert_eq!(raw(&mut service, who, injected), Err(Error::Invalid));
        let quote = json!({"type":"quote","source":{
            "authority":id(40),"group":id(41),"message":id(42)
        },"text":"Minutes","viewer":id(100),"version":id(101)});
        assert_eq!(
            edit(&mut service, who, 123, 1, term, 3, quote),
            Err(Error::Denied)
        );
    }
    assert!(*db.0.lock().unwrap() == old);
    assert_eq!(view(&mut service, 1, 1).unwrap(), room);
}

use cyanrex_engine::services::work_groups::exchange::Contact;

fn contact() -> Value {
    json!({
        "group":id(1),"owner":key(1),"peer_authority":id(21),"peer_group":id(1),"peer_owner":key(8),
        "label":"Editorial", "directory":"/not-used/node","local_node":"ab".repeat(32),
        "peer_node":"01".repeat(32),"revision":1,"protocol":3,
        "endpoint":{"role":"connect","local_ip":"127.0.0.1","peer_ip":"127.0.0.1",
            "port":17900,"ca":"/not-used/root.pem"}
    })
}

#[test]
fn a_fixed_local_counterpart_or_an_explicit_private_lan_is_required() {
    let valid = |v| {
        serde_json::from_value::<Contact>(v).is_ok_and(|c| c.validate(config().authority).is_ok())
    };
    assert!(valid(contact()));
    for (key, value) in [
        ("peer_authority", json!(AUTHORITY)),
        ("peer_owner", json!("unverified")),
        ("peer_node", json!("ab".repeat(32))),
        ("revision", json!(0)),
        ("protocol", json!(0)),
        ("directory", json!("../node")),
        ("label", json!(" \n")),
        ("auto_connect", json!(true)),
    ] {
        let mut c = contact();
        c[key] = value;
        assert!(!valid(c), "{key}");
    }
    for (key, value) in [
        ("role", json!("auto")),
        ("local_ip", json!("0.0.0.0")),
        ("peer_ip", json!("localhost")),
        ("peer_ip", json!("127.0.0.2")),
        ("ca", json!("relative")),
        ("cert", json!("/tmp/cert")),
        ("port", json!(80)),
        ("interface", json!("lo")),
    ] {
        let mut c = contact();
        c["endpoint"][key] = value;
        assert!(!valid(c), "{key}");
    }
    let mut c = contact();
    let ep = &mut c["endpoint"];
    ep["local_ip"] = json!("192.168.3.9");
    ep["peer_ip"] = json!("192.168.3.10");
    assert!(!valid(c.clone()));
    c["endpoint"]["interface"] = json!("test0");
    assert!(valid(c.clone()));
    for value in [
        "192.168.3.9",
        "127.0.0.1",
        "203.0.113.1",
        "169.254.3.1",
        "ff02::1",
    ] {
        c["endpoint"]["peer_ip"] = json!(value);
        assert!(!valid(c.clone()));
    }
}

#[test]
fn a_contact_does_not_authorize_a_coworker_another_room_or_a_pending_handover() {
    let (mut service, db) = trio();
    create(&mut service, 6);
    service
        .enable_exchange(serde_json::from_value(contact()).unwrap(), |_| {
            panic!("no TLS on view")
        })
        .unwrap();
    assert!(service.take_exchange_job().is_none());
    assert_eq!(view(&mut service, 1, 1).unwrap()["exchange"], true);
    for (who, room) in [(2, 1), (1, 6)] {
        assert!(view(&mut service, who, room)
            .unwrap()
            .get("exchange")
            .is_none());
    }
    let query = |term, audience, step| json!({"kind":"exchange","group":id(1),"term":id(term),"audience":audience,"viewer":id(25),"step":step});
    let viewstep = json!({"type":"view"});
    let info = raw(&mut service, 1, query(1, 3, viewstep.clone())).unwrap();
    assert_eq!(info["phase"], "idle");
    assert!(!info.to_string().contains("not-used"));
    assert!(info.get("endpoint").is_none());
    assert_eq!(
        raw(&mut service, 2, query(4, 3, viewstep.clone())),
        Err(Error::Denied)
    );
    assert_eq!(
        raw(&mut service, 1, query(1, 2, viewstep.clone())),
        Err(Error::Stale)
    );
    assert_eq!(
        raw(&mut service, 1, query(4, 3, viewstep.clone())),
        Err(Error::Stale)
    );
    let bytes = db.0.lock().unwrap().clone();
    let step = json!({"type":"offer","message":id(1),"version":info["version"]});
    assert_eq!(raw(&mut service, 1, query(1, 3, step)), Err(Error::Denied));
    let action = json!({"type":"quote","source":{"authority":id(21),"group":id(1),"message":id(24)},
        "text":"Not previewed","viewer":id(25),"version":info["version"]});
    assert_eq!(
        edit(&mut service, 1, 10, 1, 1, 3, action),
        Err(Error::Stale)
    );
    assert!(*db.0.lock().unwrap() == bytes);
    edit(
        &mut service,
        1,
        11,
        1,
        1,
        3,
        json!({"type":"offer","target":id(4),"archives":[]}),
    )
    .unwrap();
    assert!(view(&mut service, 1, 1).unwrap().get("exchange").is_none());
    assert_eq!(
        raw(&mut service, 1, query(1, 3, viewstep)),
        Err(Error::Denied)
    );
    assert!(service.take_exchange_job().is_none());
}
