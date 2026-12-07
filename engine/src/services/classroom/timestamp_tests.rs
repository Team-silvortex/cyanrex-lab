//! Private invitation state uses synthetic capabilities only; no clock override or database.
use super::*;

const ID: &str = "23d40d83-19de-43d3-85fe-506d86592a70";

fn service() -> ClassroomService {
    ClassroomService::configured(ID, "Synthetic Lab", "https://teacher.example").unwrap()
}

fn view(id: &str, expiry: &str) -> ClassroomInvitationView {
    ClassroomInvitationView {
        invite_id: id.into(),
        username: "student".into(),
        expires_at: expiry.parse().unwrap(),
    }
}

fn join(invitation: &ClassroomInvitation) -> ClassroomJoinRequest {
    let token = invitation
        .join_url
        .split("#invite=")
        .nth(1)
        .unwrap()
        .split('&')
        .next()
        .unwrap();
    ClassroomJoinRequest {
        classroom_id: ID.into(),
        protocol_version: JOIN_PROTOCOL,
        client_version: "0.3.99".into(),
        required_capabilities: vec![CAPABILITY.into()],
        invite_token: token.into(),
        username: invitation.invitation.username.clone(),
        password: "synthetic-student-password".into(),
    }
}

#[test]
fn issue_uses_the_original_native_sample_plus_exactly_six_hundred_seconds() {
    let service = service();
    let before = UtcTimestamp::now();
    let invitation = service.issue("student").unwrap();
    let after = UtcTimestamp::now();
    let ttl = TimestampSpan::seconds(INVITATION_TTL_SECONDS);
    assert_eq!(ttl.num_seconds(), 600);
    let sampled_at = invitation.invitation.expires_at - ttl;
    assert!(before <= sampled_at && sampled_at <= after);
    let inventory = service.inventory().unwrap();
    assert_eq!(inventory.len(), 1);
    assert_eq!(inventory[0].expires_at, invitation.invitation.expires_at);
}

#[test]
fn inventory_prunes_expired_entries_and_keeps_expiry_then_id_order() {
    let service = service();
    {
        let mut entries = service.invitations.lock().unwrap();
        for (key, id, expiry) in [
            (1, "c", "2099-01-01T00:00:01Z"),
            (2, "b", "2099-01-01T00:00:00.000000001Z"),
            (3, "a", "2099-01-01T00:00:00.000000001Z"),
            (4, "expired", "1970-01-01T00:00:00Z"),
        ] {
            entries.insert([key; 32], view(id, expiry));
        }
    }
    let inventory = service.inventory().unwrap();
    assert_eq!(
        inventory
            .iter()
            .map(|entry| entry.invite_id.as_str())
            .collect::<Vec<_>>(),
        ["a", "b", "c"]
    );
    assert_eq!(service.invitations.lock().unwrap().len(), 3);
}

#[test]
fn inventory_retains_raw_leap_order_without_flattening_to_unix_nanoseconds() {
    let service = service();
    {
        let mut entries = service.invitations.lock().unwrap();
        for (key, id, expiry) in [
            (1, "next", "2099-01-01T00:01:00Z"),
            (2, "leap", "2099-01-01T00:00:60.999999999Z"),
            (3, "ordinary", "2099-01-01T00:00:59.999999999Z"),
        ] {
            entries.insert([key; 32], view(id, expiry));
        }
    }
    assert_eq!(
        service
            .inventory()
            .unwrap()
            .iter()
            .map(|entry| entry.invite_id.as_str())
            .collect::<Vec<_>>(),
        ["ordinary", "leap", "next"]
    );
}

#[test]
fn expired_invitation_is_removed_before_redemption_and_cannot_be_replayed() {
    let service = service();
    let invitation = service.issue("student").unwrap();
    let request = join(&invitation);
    let hash = token_hash(&request.invite_token);
    service
        .invitations
        .lock()
        .unwrap()
        .get_mut(&hash)
        .unwrap()
        .expires_at = "1970-01-01T00:00:00Z".parse().unwrap();
    for source in [service.clone(), service.clone()] {
        assert_eq!(
            source.redeem(&request),
            Err(ClassroomError::InvalidInvitation)
        );
        assert!(!source.invitations.lock().unwrap().contains_key(&hash));
    }
}

#[test]
fn successful_or_revoked_invitation_remains_consumed_across_clones() {
    let service = service();
    let invitation = service.issue("student").unwrap();
    let request = join(&invitation);
    assert_eq!(service.clone().redeem(&request), Ok("student".into()));
    assert_eq!(
        service.redeem(&request),
        Err(ClassroomError::InvalidInvitation)
    );
    let revoked = service.issue("student").unwrap();
    let request = join(&revoked);
    service
        .clone()
        .revoke(&revoked.invitation.invite_id)
        .unwrap();
    assert_eq!(
        service.redeem(&request),
        Err(ClassroomError::InvalidInvitation)
    );
    assert!(service.inventory().unwrap().is_empty());
}
