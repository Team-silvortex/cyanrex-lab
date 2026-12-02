#[derive(Default)]
pub(crate) struct WorkerResult {
    pub published: u64,
    pub total_latency_nanos: u64,
    pub max_latency_nanos: u64,
    pub latencies: Vec<u64>,
}

impl WorkerResult {
    pub(crate) fn combine(
        results: Vec<Self>,
        expected: usize,
        measured: bool,
    ) -> Result<Self, String> {
        let mut combined = Self::default();
        for result in results {
            if (measured && result.latencies.len() as u64 != result.published)
                || (!measured && !result.latencies.is_empty())
            {
                return Err("benchmark worker latency sample count mismatch".to_string());
            }
            combined.published = combined
                .published
                .checked_add(result.published)
                .ok_or("benchmark publication count overflow")?;
            combined.total_latency_nanos = combined
                .total_latency_nanos
                .checked_add(result.total_latency_nanos)
                .ok_or("benchmark latency sum overflow")?;
            combined.max_latency_nanos = combined.max_latency_nanos.max(result.max_latency_nanos);
            combined.latencies.extend(result.latencies);
        }
        if combined.published != expected as u64 {
            return Err("benchmark published event count mismatch".to_string());
        }
        Ok(combined)
    }
}

pub(crate) fn percentile_ms(samples: &mut [u64], quantile: f64) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort_unstable();
    if quantile <= 0.0 {
        return samples[0] as f64 / 1_000_000.0;
    }
    if quantile >= 1.0 {
        return samples[samples.len() - 1] as f64 / 1_000_000.0;
    }
    let index = ((samples.len() as f64 - 1.0) * quantile).round() as usize;
    samples[index] as f64 / 1_000_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn worker(published: u64, latencies: Vec<u64>) -> WorkerResult {
        WorkerResult {
            published,
            total_latency_nanos: latencies.iter().sum(),
            max_latency_nanos: latencies.iter().copied().max().unwrap_or_default(),
            latencies,
        }
    }

    #[test]
    fn percentile_boundaries_sort_unsorted_samples_too() {
        assert_eq!(
            percentile_ms(&mut [9_000_000, 1_000_000, 5_000_000], 0.0),
            1.0
        );
        assert_eq!(
            percentile_ms(&mut [9_000_000, 1_000_000, 5_000_000], 1.0),
            9.0
        );
        assert_eq!(
            percentile_ms(&mut [9_000_000, 1_000_000, 5_000_000], 0.5),
            5.0
        );
        assert_eq!(percentile_ms(&mut [], 0.5), 0.0);
    }

    #[test]
    fn combined_statistics_require_every_measured_publication_and_sample() {
        let result =
            WorkerResult::combine(vec![worker(2, vec![10, 30]), worker(1, vec![20])], 3, true)
                .unwrap();
        assert_eq!(result.published, 3);
        assert_eq!(result.total_latency_nanos, 60);
        assert_eq!(result.max_latency_nanos, 30);
        assert_eq!(result.latencies.len(), 3);
        assert!(WorkerResult::combine(vec![worker(2, vec![10, 30])], 3, true).is_err());
        assert!(WorkerResult::combine(vec![worker(3, vec![10, 30])], 3, true).is_err());
    }

    #[test]
    fn warmup_is_validated_but_contributes_no_latency_samples() {
        let result =
            WorkerResult::combine(vec![worker(2, vec![]), worker(1, vec![])], 3, false).unwrap();
        assert_eq!(result.published, 3);
        assert!(result.latencies.is_empty());
        assert!(WorkerResult::combine(vec![worker(2, vec![])], 3, false).is_err());
        assert!(WorkerResult::combine(vec![worker(3, vec![10, 20, 30])], 3, false).is_err());
    }
}
