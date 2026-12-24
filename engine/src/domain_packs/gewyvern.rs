//! Project one supplied Gewyvern release-gate report into an inert, private review draft.
//! No network, tool invocation, provenance claim, permission, verdict or release action.
//! Wire contract: Team-silvortex/gewyvern, docs/machine-contract.md, validation harness v1.

use super::payload_catalog::{Converter, OutputSlot};
use crate::{
    models::collaboration::ContractError,
    services::task_draft_import::{DraftContent, MapOnly, TaskDraftPublicationPlan},
};
use serde::Deserialize;
use serde_json::Value;

/// Hard ceiling. The active input budget is declared in the embedded catalog.
pub const MAX_REPORT_BYTES: usize = crate::models::collaboration::MAX_TEXT_PAYLOAD_BYTES;
const INVALID: ContractError = ContractError("invalid Gewyvern release-gate report");

pub(super) static CONVERTER: Converter = Converter {
    id: "gewyvern",
    name: "gewyvern.release-gate",
    version: 1,
    max_input_bytes: MAX_REPORT_BYTES,
    title_key: "taskDraft.payloadGewyvern",
    slots: &[OutputSlot::text("release-gate", false)],
    project,
};

fn project(bytes: &[u8]) -> Result<DraftContent, ContractError> {
    ReleaseGateReview::parse_json(bytes)?.content()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Report {
    schema_version: u8,
    command: String,
    #[serde(rename = "name")]
    _name: String,
    ok: bool,
    checks: Vec<String>,
    #[serde(rename = "evidence_dir")]
    _evidence_dir: String,
    extra: MapOnly<Extra>,
}

#[derive(Deserialize)]
struct Extra {
    gate_posture: String,
    ship_signal: String,
    stages: MapOnly<Stages>,
    remote: Value,
}

// Only the six documented stage flags contribute to the count. New ones do not
// silently change the denominator or add names to a recipient's text.
#[derive(Deserialize)]
struct Stages {
    build_packages: bool,
    release_container_check: bool,
    three_module_stack_smoke: bool,
    debugger_cross_validation: bool,
    pathological_container_validation: bool,
    remote_linux_host_validation: bool,
}

/// Only a fixed vocabulary and an aggregate survive parsing. Discard even valid free
/// text, diagnostic paths and any host details before preparing a publication plan.
pub struct ReleaseGateReview {
    ok: bool,
    posture: &'static str,
    signal: &'static str,
    stages_reported: usize,
}

impl ReleaseGateReview {
    pub fn parse_json(bytes: &[u8]) -> Result<Self, ContractError> {
        if bytes.len() > CONVERTER.plugin()?.max_input_bytes {
            return Err(ContractError("Gewyvern report exceeds its byte limit"));
        }
        let MapOnly(report): MapOnly<Report> =
            serde_json::from_slice(bytes).map_err(|_| INVALID)?;
        if report.schema_version != 1 || report.command != "release-gate" {
            return Err(INVALID);
        }
        let extra = report.extra.0;
        let s = extra.stages.0;
        let stages = [
            ("build_packages_in_container", s.build_packages),
            ("release_container_check", s.release_container_check),
            ("three_module_stack_smoke", s.three_module_stack_smoke),
            ("debugger_cross_validation", s.debugger_cross_validation),
            (
                "pathological_container_validation",
                s.pathological_container_validation,
            ),
            (
                "remote_linux_host_validation",
                s.remote_linux_host_validation,
            ),
        ];
        for (check, present) in stages {
            if report.checks.iter().any(|value| value == check) != present {
                return Err(INVALID);
            }
        }
        if !(extra.remote.is_null() || extra.remote.is_object())
            || extra.remote.is_object() != s.remote_linux_host_validation
        {
            return Err(INVALID);
        }
        // These are the producer's labels. Never derive a grant from them or
        // interpolate unrecognized status strings into the shared text.
        let (posture, signal) = [
            ("incomplete", "needs_review"),
            ("local_only", "remote_missing"),
            ("partial", "followup_required"),
            ("watch", "timing_watch"),
            ("blocked_external", "apple_credentials_blocked"),
            ("full", "ready"),
        ]
        .into_iter()
        .find(|&(p, s)| p == extra.gate_posture && s == extra.ship_signal)
        .ok_or(INVALID)?;
        // A build can be reused. The four local checks and the remote validation
        // still have to be present for the producer's "ready" label to make sense.
        let local_checks = s.release_container_check
            && s.three_module_stack_smoke
            && s.debugger_cross_validation
            && s.pathological_container_validation;
        if signal == "ready" && !(report.ok && local_checks && s.remote_linux_host_validation) {
            return Err(INVALID);
        }
        Ok(Self {
            ok: report.ok,
            posture,
            signal,
            stages_reported: stages.iter().filter(|(_, present)| *present).count(),
        })
    }

    fn content(&self) -> Result<DraftContent, ContractError> {
        let text = format!(
            "Gewyvern release-gate v1\nUnverified report for human review.\n\n\
             ok = {}\ngate_posture = {}\nship_signal = {}\nstages reported = {}/6\n\n\
             Review the original evidence separately. This summary grants no approval.",
            self.ok, self.posture, self.signal, self.stages_reported,
        );
        Ok(DraftContent {
            title: "Gewyvern release review".to_owned(),
            items: vec![CONVERTER.plugin()?.text(0, text)],
        })
    }

    /// Browser-compatible local content. The local label never chooses a server identity.
    pub fn portable_draft(&self) -> Result<Vec<u8>, ContractError> {
        Ok(self.content()?.prepare()?.into_bytes())
    }

    /// The host must still authorize each publication step with its own current Session.
    pub fn publication_plan(&self) -> Result<TaskDraftPublicationPlan, ContractError> {
        Ok(self.content()?.prepare()?.into_publication_plan())
    }
}
