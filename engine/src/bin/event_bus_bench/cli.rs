//! Pure input validation; this module never opens a database or changes the environment.
use std::collections::HashSet;
use std::ffi::OsStr;

#[derive(Debug, Clone)]
pub(crate) struct BenchConfig {
    pub total_events: usize,
    pub users: usize,
    pub concurrency: usize,
    pub payload_size: usize,
    pub max_records: usize,
    pub policy: String,
    pub database_url: Option<String>,
    pub broadcast_buffer: usize,
    pub verify: bool,
    pub verify_timeout_secs: u64,
    pub output_json: bool,
    pub label: Option<String>,
    pub prefill_per_user: usize,
    pub warmup_events: usize,
    pub backend: &'static str,
}

impl BenchConfig {
    pub(crate) fn parse_args(
        args: impl IntoIterator<Item = String>,
        database_env: Option<&OsStr>,
    ) -> Result<Self, String> {
        let args = args.into_iter().collect::<Vec<_>>();
        // Check before setting DATABASE_URL or constructing EventBus. In particular, a
        // malformed/private URL must not trigger connect_lazy or appear in an error.
        if args.iter().any(|arg| arg == "--require-memory")
            && (args.iter().any(|arg| arg == "--database-url")
                || database_env.is_some_and(|value| !value.is_empty()))
        {
            return Err("--require-memory refuses DATABASE_URL and --database-url".to_string());
        }
        let environment_database = database_env
            .map(|value| value.to_str().ok_or("DATABASE_URL is not valid Unicode"))
            .transpose()?
            .is_some_and(|value| !value.trim().is_empty());
        let mut config = Self {
            total_events: 200_000,
            users: 8,
            concurrency: 32,
            payload_size: 128,
            max_records: 20_000,
            policy: "drop_oldest".to_string(),
            database_url: None,
            broadcast_buffer: 1024,
            verify: false,
            verify_timeout_secs: 30,
            output_json: false,
            label: None,
            prefill_per_user: 0,
            warmup_events: 0,
            backend: if environment_database {
                "postgres"
            } else {
                "memory"
            },
        };
        let mut seen = HashSet::new();
        let mut args = args.into_iter();
        while let Some(name) = args.next() {
            if !seen.insert(name.clone()) {
                return Err("duplicate benchmark option".to_string());
            }
            match name.as_str() {
                "--events" => config.total_events = number(&mut args, &name)?,
                "--users" => config.users = number(&mut args, &name)?,
                "--concurrency" => config.concurrency = number(&mut args, &name)?,
                "--payload-size" => config.payload_size = number(&mut args, &name)?,
                "--max-records" => config.max_records = number(&mut args, &name)?,
                "--broadcast-buffer" => config.broadcast_buffer = number(&mut args, &name)?,
                "--verify-timeout" => config.verify_timeout_secs = number(&mut args, &name)?,
                "--prefill" => config.prefill_per_user = number(&mut args, &name)?,
                "--warmup-events" => config.warmup_events = number(&mut args, &name)?,
                "--policy" => {
                    config.policy = value(&mut args, &name)?;
                    if !matches!(config.policy.as_str(), "drop_oldest" | "drop_new") {
                        return Err("--policy must be drop_oldest or drop_new".to_string());
                    }
                }
                "--database-url" => {
                    let url = value(&mut args, &name)?;
                    if url.trim().is_empty() {
                        return Err("--database-url must not be empty".to_string());
                    }
                    config.database_url = Some(url);
                    config.backend = "postgres";
                }
                "--label" => config.label = Some(value(&mut args, &name)?),
                "--verify" => config.verify = true,
                "--json" => config.output_json = true,
                "--require-memory" => {}
                _ => return Err("unrecognized benchmark option".to_string()),
            }
        }
        for (name, count) in [
            ("--events", config.total_events),
            ("--users", config.users),
            ("--concurrency", config.concurrency),
            ("--max-records", config.max_records),
            ("--broadcast-buffer", config.broadcast_buffer),
        ] {
            if count == 0 {
                return Err(format!("{name} must be greater than zero"));
            }
        }
        if config.verify_timeout_secs == 0 {
            return Err("--verify-timeout must be greater than zero".to_string());
        }
        config
            .prefill_per_user
            .checked_mul(config.users)
            .and_then(|count| count.checked_add(config.warmup_events))
            .and_then(|count| count.checked_add(config.total_events))
            .ok_or("benchmark phase event count overflow")?;
        Ok(config)
    }
}

fn value(args: &mut impl Iterator<Item = String>, name: &str) -> Result<String, String> {
    args.next()
        .filter(|value| !value.starts_with("--"))
        .ok_or_else(|| format!("{name} requires a value"))
}

fn number<T: std::str::FromStr>(
    args: &mut impl Iterator<Item = String>,
    name: &str,
) -> Result<T, String> {
    value(args, name)?
        .parse()
        .map_err(|_| format!("{name} requires a valid nonnegative integer"))
}

#[cfg(test)]
#[path = "cli_tests.rs"]
mod tests;
