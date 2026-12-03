use super::{
    decode_attempt, sanitize_username, select_attempts, sqlx, Arc, LabAttempt, LearningStore, Utc,
};

impl LearningStore {
    pub async fn attempt_for_user(
        &self,
        username: &str,
        attempt_id: &str,
    ) -> Result<Option<LabAttempt>, String> {
        let Some(username) = sanitize_username(username) else {
            return Ok(None);
        };
        if let Some(pool) = self.active_pool() {
            // A resume must report an unavailable record store, not silently serve an older fallback.
            self.ensure_schema()
                .await
                .map_err(|error| error.to_string())?;
            return sqlx::query(&format!(
                "{} WHERE username = $1 AND id = $2",
                select_attempts(3)
            ))
            .bind(&username)
            .bind(attempt_id)
            .bind(chrono::DateTime::<Utc>::MAX_UTC)
            .fetch_optional(pool)
            .await
            .map_err(|error| error.to_string())
            .and_then(|row| row.map(decode_attempt).transpose());
        }
        self.load_memory().await?;
        let snapshot = self.in_memory.read().await.clone();
        Ok(snapshot
            .iter()
            .map(Arc::as_ref)
            .find(|row| row.username == username && row.id == attempt_id)
            .cloned())
    }
}
