//! Selected SQL rows are complete records or explicit failures, never partial projections.
use super::{feedback::decode_feedback, sqlx, LabAttempt, Row};
use crate::sqlx_compat::postgres::PgRow;

// Callers supply only fixed internal parameter positions, after their original selectors/limit.
pub(super) fn select_attempts(max_parameter: u8) -> String {
    // PostgreSQL's finite lower bound is already within Chrono's range. Its upper range and
    // infinities are not: keep them away from the legacy decoder's unchecked date arithmetic.
    // CASE preserves the selected row as NULL/error; filtering it would invent partial success.
    format!(
        "SELECT id, username, lab_id, template_id, source, source_sha256, run_success, stage,
         attach_expected, attach_verified, completed, feedback,
         CASE WHEN isfinite(created_at) AND created_at <= ${max_parameter}
              THEN created_at END AS created_at,
         teacher_feedback_reviewer, teacher_feedback_comment, teacher_feedback_revision,
         CASE WHEN isfinite(teacher_feedback_updated_at) AND teacher_feedback_updated_at <= ${max_parameter}
              THEN teacher_feedback_updated_at END AS teacher_feedback_updated_at
         FROM learning_attempts"
    )
}

pub(super) fn decode_attempt(row: PgRow) -> Result<LabAttempt, String> {
    let decode = || -> Result<LabAttempt, sqlx::Error> {
        let feedback: String = row.try_get("feedback")?;
        Ok(LabAttempt {
            id: row.try_get("id")?,
            username: row.try_get("username")?,
            lab_id: row.try_get("lab_id")?,
            template_id: row.try_get("template_id")?,
            source: row.try_get("source")?,
            source_sha256: row.try_get("source_sha256")?,
            run_success: row.try_get("run_success")?,
            stage: row.try_get("stage")?,
            attach_expected: row.try_get("attach_expected")?,
            attach_verified: row.try_get("attach_verified")?,
            completed: row.try_get("completed")?,
            feedback: feedback.lines().map(str::to_string).collect(),
            teacher_feedback: decode_feedback(&row)?,
            created_at: row.try_get("created_at")?,
        })
    };
    // Do not retain column errors, stored values or source bodies in this read failure.
    decode().map_err(|_| "invalid learning record".to_string())
}
