//! One explicit, finite run for the Linux LAN panel. No listener, command channel or restart.
#[cfg(target_os = "linux")]
#[path = "../cyanrex-discovery/duration.rs"]
mod duration;
#[cfg(target_os = "linux")]
mod owner;
// Share the unchanged watch schema, parser and execution gates. These modules
// also expose helpers used solely by the standalone discovery command.
#[cfg(target_os = "linux")]
#[allow(dead_code)]
#[path = "../cyanrex-discovery/output.rs"]
mod output;
#[cfg(target_os = "linux")]
#[allow(dead_code)]
#[path = "../cyanrex-discovery/probe_arguments.rs"]
mod probe_arguments;
#[cfg(target_os = "linux")]
#[allow(dead_code)]
#[path = "../cyanrex-discovery/watch.rs"]
mod watch;
#[cfg(target_os = "linux")]
#[path = "../cyanrex-discovery/watch_output.rs"]
mod watch_output;

#[cfg(target_os = "linux")]
fn run() -> Result<(), (i32, &'static str)> {
    let (options, duration) = duration::parse_watch(std::env::args_os().skip(1))
        .map_err(|()| (64, "invalid LAN panel arguments"))?;
    let mut output = owner::open().map_err(|()| (74, "LAN panel pipes unavailable"))?;
    watch::run_controlled(
        options,
        duration,
        std::time::Duration::from_millis(50),
        owner::stop_requested,
        |line| owner::write_line(&mut output, line),
    )
}

#[cfg(not(target_os = "linux"))]
fn run() -> Result<(), (i32, &'static str)> {
    Err((74, "LAN panel requires Linux"))
}

fn main() -> std::process::ExitCode {
    use std::io::Write;
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err((code, message)) => {
            let _ = writeln!(std::io::stderr().lock(), "{message}");
            std::process::ExitCode::from(code as u8)
        }
    }
}
