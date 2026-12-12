//! Trusted provisioning for the same owner and one or more independent exact pairs.
//! Neither labels nor public principal selectors can supply an account incarnation.
use super::{ConfigError, ReviewParticipantRef};
use crate::{models::collaboration::PrincipalId, services::review_delegation_store::MAX_REVIEWERS};

#[derive(Clone, PartialEq, Eq)]
pub struct PlatformReviewRoster {
    owner: ReviewParticipantRef,
    reviewers: Vec<ReviewParticipantRef>,
    // None preserves the legacy pair's wire contract, even for a one-entry named roster.
    labels: Option<Vec<String>>,
}

impl PlatformReviewRoster {
    /// Host labels are visible to the authenticated owner. Supply short, distinct display
    /// names, never account identifiers, credentials or contact details.
    pub fn new(
        owner: ReviewParticipantRef,
        entries: Vec<(ReviewParticipantRef, String)>,
    ) -> Result<Self, ConfigError> {
        if !(1..=MAX_REVIEWERS).contains(&entries.len()) {
            return Err(ConfigError::InvalidConfig);
        }
        for (index, (reviewer, label)) in entries.iter().enumerate() {
            if !distinct(owner, *reviewer)
                || !valid_label(label)
                || entries[..index]
                    .iter()
                    .any(|(other, name)| !distinct(*other, *reviewer) || name == label)
            {
                return Err(ConfigError::InvalidConfig);
            }
        }
        let (reviewers, labels) = entries.into_iter().unzip();
        Ok(Self {
            owner,
            reviewers,
            labels: Some(labels),
        })
    }

    pub(crate) fn pair(
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
    ) -> Result<Self, ConfigError> {
        if !distinct(owner, reviewer) {
            return Err(ConfigError::InvalidConfig);
        }
        Ok(Self {
            owner,
            reviewers: vec![reviewer],
            labels: None,
        })
    }

    pub(crate) fn owner(&self) -> ReviewParticipantRef {
        self.owner
    }
    pub(crate) fn reviewers(&self) -> &[ReviewParticipantRef] {
        &self.reviewers
    }
    pub(crate) fn is_listed(&self) -> bool {
        self.labels.is_some()
    }

    pub(crate) fn lookup(&self, id: PrincipalId) -> Option<ReviewParticipantRef> {
        self.reviewers
            .iter()
            .copied()
            .find(|r| r.principal().principal_id == id)
    }

    pub(crate) fn label(&self, reviewer: ReviewParticipantRef) -> Option<&str> {
        let index = self.reviewers.iter().position(|r| *r == reviewer)?;
        self.labels.as_ref()?.get(index).map(String::as_str)
    }
}

fn distinct(a: ReviewParticipantRef, b: ReviewParticipantRef) -> bool {
    a.principal().authority_id == b.principal().authority_id
        && a.principal() != b.principal()
        && a.account_id() != b.account_id()
}

fn valid_label(label: &str) -> bool {
    (1..=64).contains(&label.len()) && label.trim() == label
        && !label.chars().any(|c| c.is_control() || matches!(c,
            '\u{061c}' | '\u{200e}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}'
        ))
}
