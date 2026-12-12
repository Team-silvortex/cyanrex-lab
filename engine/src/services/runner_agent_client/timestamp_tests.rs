//! Actual signed client bytes and native floor seconds; this is not a production clock override.
//! Fixtures bind only their own loopback listener and never print credentials, headers or bodies.
use super::*;
use data_encoding::HEXLOWER;
use futures_util::FutureExt;
use hmac::{Hmac, Mac};
use serde::{ser::Error as _, Serializer};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::SystemTime,
};
use time::OffsetDateTime;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
};

const CREDENTIAL: &str = "synthetic-client-time-credential-at-least-32-bytes";
const HEARTBEAT_PATH: &str = "/runner/agent/heartbeat";

fn client(url: String, credential: Option<&str>) -> RunnerAgentClient {
    let mut client = RunnerAgentClient::new(RunnerAgentClientConfig {
        engine_url: url,
        bootstrap_token: "synthetic-unused-bootstrap-at-least-32-bytes".into(),
        agent_id: "synthetic-agent".into(),
        isolation: RunnerAgentIsolation::Container,
        max_concurrent: 3,
        capabilities: vec!["control_probe".into()],
        compile_check: None,
        labels: BTreeMap::new(),
        poll_interval: Duration::from_secs(1),
        request_timeout: Duration::from_secs(5),
        run_once: true,
    })
    .unwrap();
    client.credential = credential.map(str::to_owned);
    client
}

async fn listener() -> (TcpListener, String) {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("synthetic loopback bind");
    let address = listener.local_addr().expect("synthetic listener address");
    (listener, format!("http://{address}"))
}

struct CapturedRequest {
    method: String,
    path: String,
    version: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

struct SingleServer {
    url: String,
    task: Option<tokio::task::JoinHandle<CapturedRequest>>,
}

impl SingleServer {
    async fn start() -> Self {
        let (listener, url) = listener().await;
        let task = tokio::spawn(async move {
            tokio::time::timeout(Duration::from_secs(10), async move {
                let (stream, _) = listener.accept().await.expect("synthetic single accept");
                drop(listener);
                capture_and_reply(stream).await
            })
            .await
            .expect("synthetic single request completed within fixture bound")
        });
        Self {
            url,
            task: Some(task),
        }
    }

    async fn captured(&mut self) -> CapturedRequest {
        self.task
            .take()
            .expect("synthetic capture is consumed once")
            .await
            .expect("synthetic capture task completed")
    }
}

impl Drop for SingleServer {
    fn drop(&mut self) {
        if let Some(task) = &self.task {
            task.abort();
        }
    }
}

async fn capture_and_reply(mut stream: TcpStream) -> CapturedRequest {
    let mut bytes = Vec::new();
    let header_end = loop {
        if let Some(index) = bytes.windows(4).position(|part| part == b"\r\n\r\n") {
            break index + 4;
        }
        assert!(
            bytes.len() < 16 * 1024,
            "synthetic request headers are bounded"
        );
        let mut chunk = [0; 1024];
        let count = stream
            .read(&mut chunk)
            .await
            .expect("synthetic header read");
        assert!(count > 0, "synthetic request includes complete headers");
        bytes.extend_from_slice(&chunk[..count]);
    };
    let header_text = std::str::from_utf8(&bytes[..header_end])
        .unwrap_or_else(|_| panic!("synthetic header framing uses UTF-8"));
    let mut lines = header_text.split("\r\n");
    let request_line = lines
        .next()
        .expect("synthetic request line")
        .split(' ')
        .collect::<Vec<_>>();
    assert!(
        request_line.len() == 3,
        "synthetic request line has three components"
    );
    let (method, path, version) = (
        request_line[0].to_owned(),
        request_line[1].to_owned(),
        request_line[2].to_owned(),
    );
    let mut headers = HashMap::new();
    for line in lines.filter(|line| !line.is_empty()) {
        let (name, value) = line
            .split_once(':')
            .unwrap_or_else(|| panic!("synthetic header framing"));
        assert!(
            headers
                .insert(name.to_ascii_lowercase(), value.trim().to_owned())
                .is_none(),
            "synthetic fixture rejects duplicate header names"
        );
    }
    let length = headers
        .get("content-length")
        .expect("synthetic body has a length")
        .parse::<usize>()
        .unwrap_or_else(|_| panic!("synthetic content length is numeric"));
    assert!(length <= 8192, "synthetic heartbeat body is bounded");
    while bytes.len() - header_end < length {
        let mut chunk = [0; 1024];
        let count = stream.read(&mut chunk).await.expect("synthetic body read");
        assert!(count > 0, "synthetic request includes complete body");
        bytes.extend_from_slice(&chunk[..count]);
    }
    assert!(
        bytes.len() - header_end == length,
        "synthetic connection carries one body only"
    );
    let body = bytes[header_end..].to_vec();
    let response = serde_json::to_vec(&json!({
        "agent_id": "synthetic-agent", "protocol_version": 1, "agent_version": "synthetic-v1",
        "isolation": "container", "state": "degraded", "max_concurrent": 3,
        "active_jobs": 2, "available_slots": 1, "capabilities": ["control_probe"], "labels": {},
        "kernel_release": null, "message": null, "registered_at": "2000-01-01T00:00:00Z",
        "last_seen_at": "2000-01-01T00:00:00Z", "expires_at": "2000-01-01T00:00:30Z"
    }))
    .expect("synthetic JSON response serialization");
    let framing = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", response.len());
    stream
        .write_all(framing.as_bytes())
        .await
        .expect("synthetic response framing write");
    stream
        .write_all(&response)
        .await
        .expect("synthetic response body write");
    stream
        .shutdown()
        .await
        .expect("synthetic connection shutdown");
    CapturedRequest {
        method,
        path,
        version,
        headers,
        body,
    }
}

fn header<'a>(request: &'a CapturedRequest, name: &str) -> &'a str {
    request
        .headers
        .get(name)
        .map(String::as_str)
        .expect("required signed header exists")
}

#[tokio::test]
async fn actual_heartbeat_signs_exact_raw_body_with_native_floor_seconds_and_original_headers() {
    let mut server = SingleServer::start().await;
    let client = client(server.url.clone(), Some(CREDENTIAL));
    let expected = serde_json::to_vec(&RunnerAgentHeartbeatRequest {
        agent_id: "synthetic-agent".into(),
        state: RunnerAgentState::Degraded,
        active_jobs: 2,
        available_slots: 1,
        kernel_release: kernel_release(),
        message: None,
    })
    .expect("synthetic expected body serialization");
    let before: OffsetDateTime = SystemTime::now().into();
    let result = client.heartbeat(RunnerAgentState::Degraded, 2).await;
    let after: OffsetDateTime = SystemTime::now().into();
    assert!(result.is_ok(), "synthetic signed heartbeat succeeds");
    let returned = result.unwrap();
    assert!(
        returned.agent_id == "synthetic-agent",
        "synthetic response identity retained"
    );
    let request = server.captured().await;
    assert!(
        request.method == "POST" && request.path == HEARTBEAT_PATH && request.version == "HTTP/1.1",
        "original method, path and HTTP framing retained"
    );
    assert!(
        request.body == expected,
        "exact serde heartbeat bytes are sent without rewriting"
    );
    assert!(
        header(&request, "content-type") == "application/json",
        "original content type retained"
    );
    assert!(
        header(&request, "x-cyanrex-agent-id") == "synthetic-agent",
        "original agent identity header retained"
    );
    assert!(
        !request.headers.contains_key("authorization"),
        "signed heartbeat does not send bootstrap credentials"
    );
    let timestamp = header(&request, "x-cyanrex-agent-timestamp");
    let seconds = timestamp
        .parse::<i64>()
        .unwrap_or_else(|_| panic!("timestamp header uses signed whole seconds"));
    assert!(
        timestamp == seconds.to_string(),
        "timestamp header is canonical decimal seconds"
    );
    assert!(
        before.unix_timestamp() <= seconds && seconds <= after.unix_timestamp(),
        "actual signer samples native floor seconds within the call"
    );
    let nonce = header(&request, "x-cyanrex-agent-nonce");
    let uuid = nonce
        .strip_prefix("nonce-")
        .expect("original nonce prefix retained");
    assert!(
        uuid.len() == 32
            && uuid
                .bytes()
                .all(|value| value.is_ascii_digit() || (b'a'..=b'f').contains(&value)),
        "nonce keeps UUID simple lowercase shape"
    );
    let body_hash = HEXLOWER.encode(&Sha256::digest(&request.body));
    let canonical = format!("CYANREX-RUNNER-V1\nPOST\n{HEARTBEAT_PATH}\nsynthetic-agent\n{timestamp}\n{nonce}\n{body_hash}");
    let signature = HEXLOWER
        .decode(header(&request, "x-cyanrex-agent-signature").as_bytes())
        .unwrap_or_else(|_| panic!("signature header uses lowercase hex"));
    let mut mac =
        Hmac::<Sha256>::new_from_slice(CREDENTIAL.as_bytes()).expect("synthetic HMAC key");
    mac.update(canonical.as_bytes());
    assert!(
        mac.verify_slice(&signature).is_ok(),
        "independent canonical SHA256/HMAC matches the actual client request"
    );
}

struct SerializationProbe {
    calls: Arc<AtomicUsize>,
    fail: bool,
}

impl Serialize for SerializationProbe {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if self.fail {
            Err(S::Error::custom("synthetic serialization rejection"))
        } else {
            serializer.serialize_str("synthetic-not-a-heartbeat")
        }
    }
}

fn assert_no_connection(listener: &TcpListener) {
    assert!(
        listener.accept().now_or_never().is_none(),
        "preflight failure must not dispatch a TCP request"
    );
}

#[tokio::test]
async fn missing_credential_precedes_serialization_and_request_dispatch() {
    let (listener, url) = listener().await;
    let client = client(url, None);
    let calls = Arc::new(AtomicUsize::new(0));
    let probe = SerializationProbe {
        calls: calls.clone(),
        fail: true,
    };
    let result = client.signed_post::<_, Value>(HEARTBEAT_PATH, &probe).await;
    assert!(
        matches!(result, Err(RunnerAgentClientError::Protocol(message)) if message == "Agent is not registered"),
        "missing credential keeps its original preflight error"
    );
    assert!(
        calls.load(Ordering::SeqCst) == 0,
        "missing credentials must not serialize or sign"
    );
    assert_no_connection(&listener);
}

#[tokio::test]
async fn serialization_failure_precedes_signing_and_request_dispatch() {
    let (listener, url) = listener().await;
    // Invalid signing credentials must not replace an earlier serialization failure.
    let client = client(url, Some("synthetic-too-short"));
    let calls = Arc::new(AtomicUsize::new(0));
    let probe = SerializationProbe {
        calls: calls.clone(),
        fail: true,
    };
    let result = client.signed_post::<_, Value>(HEARTBEAT_PATH, &probe).await;
    assert!(
        matches!(result, Err(RunnerAgentClientError::Protocol(message)) if message == "synthetic serialization rejection"),
        "serialization keeps its original preflight error"
    );
    assert!(
        calls.load(Ordering::SeqCst) == 1,
        "request serialization is attempted once"
    );
    assert_no_connection(&listener);
}

#[tokio::test]
async fn signing_failure_keeps_its_fixed_error_after_one_serialization_without_dispatch() {
    let (listener, url) = listener().await;
    let client = client(url, Some("synthetic-too-short"));
    let calls = Arc::new(AtomicUsize::new(0));
    let probe = SerializationProbe {
        calls: calls.clone(),
        fail: false,
    };
    let result = client.signed_post::<_, Value>(HEARTBEAT_PATH, &probe).await;
    assert!(
        matches!(result, Err(RunnerAgentClientError::Protocol(message)) if message == "request signing failed"),
        "signing failure retains its fixed error"
    );
    assert!(
        calls.load(Ordering::SeqCst) == 1,
        "request serialization is attempted once"
    );
    assert_no_connection(&listener);
}
