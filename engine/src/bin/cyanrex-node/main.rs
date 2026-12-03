//! Explicit local-only node identity command, not discovery, pairing or an application host.
#[cfg(target_os = "linux")]
mod arguments;

fn fail(code: i32, message: &str) -> ! {
    use std::io::Write;
    // A closed diagnostic pipe must not replace the fixed exit code with a panic.
    let _ = writeln!(std::io::stderr().lock(), "{message}");
    std::process::exit(code);
}

#[cfg(target_os = "linux")]
fn run(options: arguments::Options) -> Result<Vec<u8>, (i32, &'static str)> {
    use cyanrex_engine::{
        platform_host::prepare_platform_process,
        services::federation_identity::{create_node_identity, read_node_identity},
    };
    let process_error = (
        77,
        "node identity process check failed; no public identity emitted",
    );
    let storage_error = (74, "node identity operation failed; creation may already be durable; do not retry automatically");
    let checked = prepare_platform_process(&options.identity).map_err(|_| process_error)?;
    checked.verify_before_runtime().map_err(|_| process_error)?;
    let result = match options.mode {
        arguments::Mode::Init => create_node_identity(&options.directory),
        arguments::Mode::Show => read_node_identity(&options.directory),
    };
    // Verify after both success and failure before exposing even public metadata. These adjacent
    // checks do not make persistence, process state and stdout delivery one atomic operation.
    checked.verify_before_runtime().map_err(|_| process_error)?;
    let identity = result.map_err(|_| storage_error)?;
    let alphabet = b"0123456789abcdef";
    let mut public_key = String::with_capacity(64);
    for byte in identity.public_key() {
        public_key.push(char::from(alphabet[usize::from(byte >> 4)]));
        public_key.push(char::from(alphabet[usize::from(byte & 15)]));
    }
    let mut bytes = serde_json::to_vec(&serde_json::json!({
        "schema_version": 1, "algorithm": "ed25519", "public_key": public_key,
        "node_fingerprint": identity.fingerprint().as_str(), "local_only": true, "paired": false,
    }))
    .map_err(|_| storage_error)?;
    bytes.push(b'\n');
    if bytes.len() > 512 {
        return Err(storage_error);
    }
    checked.verify_before_runtime().map_err(|_| process_error)?;
    Ok(bytes)
}

fn main() {
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        let mut args = std::env::args_os().skip(1);
        let first = args.next();
        if first.as_deref() == Some(std::ffi::OsStr::new("--help")) {
            if args.next().is_some() {
                fail(64, arguments::USAGE);
            }
            if writeln!(std::io::stdout().lock(), "{}", arguments::USAGE).is_err() {
                fail(74, "node identity output failed; delivery is not confirmed");
            }
            return;
        }
        let options = match arguments::parse(first.into_iter().chain(args)) {
            Ok(options) => options,
            Err(()) => fail(64, arguments::USAGE),
        };
        let bytes = match run(options) {
            Ok(bytes) => bytes,
            Err((code, message)) => fail(code, message),
        };
        // Failure may follow durable initialization. Never erase, re-create or replay the key.
        if std::io::stdout().lock().write_all(&bytes).is_err() {
            fail(74, "node identity output failed; creation may already be durable; do not retry automatically");
        }
    }
    #[cfg(not(target_os = "linux"))]
    fail(69, "node identity command requires Linux");
}
