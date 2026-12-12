//! Explicit LAN discovery, probing and bounded announcements. No pairing authority.
#[cfg(target_os = "linux")]
mod announce;
#[cfg(target_os = "linux")]
mod announce_output;
#[cfg(target_os = "linux")]
mod arguments;
#[cfg(target_os = "linux")]
mod output;
#[cfg(target_os = "linux")]
mod presence_output;
#[cfg(target_os = "linux")]
mod probe;
#[cfg(target_os = "linux")]
mod probe_arguments;
#[cfg(target_os = "linux")]
mod probe_output;
#[cfg(target_os = "linux")]
mod watch;
#[cfg(target_os = "linux")]
mod watch_output;

#[cfg(target_os = "linux")]
const HELP: &str = concat!(
    "usage: cyanrex-discovery MODE --uid N --gid N --groups CSV|none --interface IFACE --address RFC1918 ARGS\n",
    "browse-lan: --local-node SHA64 --protocol MIN:MAX --timeout-ms 1..5000 --capabilities CSV|none --require CSV|none\n",
    "probe-lan: --timeout-ms 1000..2000 --instance LABEL --host LABEL --port N --ttl 1..120 --advertisement F0_JSON\n",
    "announce-lan: <probe-lan args> --duration-seconds 3..30 (TTL>=duration)\n",
    "presence-lan | watch-lan: <probe-lan args> --duration-seconds 4..120 (TTL>=duration)"
);

fn fail(code: i32, message: &str) -> ! {
    use std::io::Write;
    // A closed diagnostic pipe must not replace a fixed exit code with a formatting panic.
    let _ = writeln!(std::io::stderr().lock(), "{message}");
    std::process::exit(code);
}

#[cfg(target_os = "linux")]
fn browse(options: arguments::Options) -> Result<Vec<u8>, (i32, &'static str)> {
    use cyanrex_engine::{
        platform_host::prepare_platform_process, services::federation_mdns::discover_once,
    };
    let unsafe_process = (77, "discovery process check failed; no snapshot emitted");
    let checked = prepare_platform_process(&options.identity).map_err(|_| unsafe_process)?;
    checked
        .verify_before_runtime()
        .map_err(|_| unsafe_process)?;
    // No handler, worker or child is installed. Normal OS signal termination closes the process's
    // one owned socket; an interrupted CLI response must never be consumed as a successful snapshot.
    let peers = discover_once(
        &options.config,
        options.policy,
        &std::sync::atomic::AtomicBool::new(false),
    )
    .map_err(|_| (74, "LAN discovery failed; no snapshot emitted"))?;
    checked
        .verify_current_thread()
        .map_err(|_| unsafe_process)?;
    let bytes = output::encode(&peers)
        .map_err(|_| (74, "discovery output rejected; no snapshot emitted"))?;
    checked
        .verify_current_thread()
        .map_err(|_| unsafe_process)?;
    Ok(bytes)
}

fn main() {
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        let mut args = std::env::args_os().skip(1);
        let first = args.next();
        if first.as_deref() == Some(std::ffi::OsStr::new("--help")) {
            if args.next().is_none() {
                if writeln!(std::io::stdout().lock(), "{HELP}").is_err() {
                    fail(74, "discovery output failed; snapshot not confirmed");
                }
                return;
            }
            fail(64, arguments::USAGE);
        }
        let (result, write_failure) = if first.as_deref() == Some(std::ffi::OsStr::new("probe-lan"))
        {
            let options = match probe_arguments::parse(first.into_iter().chain(args)) {
                Ok(options) => options,
                Err(()) => fail(64, probe_arguments::USAGE),
            };
            (
                probe::run(options),
                "probe output failed; observation not confirmed",
            )
        } else if first.as_deref() == Some(std::ffi::OsStr::new("watch-lan")) {
            let (options, duration) = match announce::parse_watch(first.into_iter().chain(args)) {
                Ok(parsed) => parsed,
                Err(()) => fail(64, HELP),
            };
            // Let run drop its managed worker before fail exits the process.
            if let Err((code, message)) = watch::run(options, duration) {
                fail(code, message);
            }
            return;
        } else if let Some(mode) = first.as_deref().and_then(announce::Mode::from_arg) {
            let (options, duration) = match announce::parse(mode, first.into_iter().chain(args)) {
                Ok(parsed) => parsed,
                Err(()) => fail(64, HELP),
            };
            (
                announce::run(mode, options, duration),
                "announcement output failed; result not confirmed",
            )
        } else {
            let options = match arguments::parse(first.into_iter().chain(args)) {
                Ok(options) => options,
                Err(()) => fail(64, arguments::USAGE),
            };
            (
                browse(options),
                "discovery output failed; snapshot not confirmed",
            )
        };
        let bytes = match result {
            Ok(bytes) => bytes,
            Err((code, message)) => {
                fail(code, message);
            }
        };
        // Bound bytes before the first write; stdout backpressure is not part of the network
        // deadline. A write error may leave a truncated stream, never a successful process result.
        if std::io::stdout().lock().write_all(&bytes).is_err() {
            fail(74, write_failure);
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        fail(69, "LAN discovery command requires Linux");
    }
}
