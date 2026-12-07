# Runner Agent Guide

Here, Agent means a signed remote compute worker, not an autonomous AI collaborator. It does not
consume generic Task payloads or implement the proposed durable Run orchestrator. Existing live jobs
and the general platform's work model remain separate; see [concepts](concepts.md) and
[current status](project-status.md) before extending this protocol.

The standalone `cyanrex-runner-agent` connects a trusted Linux, WSL2, or container node to the
Engine control plane. Version 0.7.3 executes built-in `control_probe` jobs and can optionally run
compile-only `ebpf_compile_check` jobs. Compile checking is disabled by default. Neither mode
accepts shell commands or arbitrary executable payloads, and neither needs root or Linux
capabilities. A compile job never loads eBPF or returns its object file.

Source 0.7.2 includes the owned-time slices for Classroom invitations, prepared OTP, local Runner
leases and the Agent registry. The `Unreleased` headings below retain their implementation-stage
meaning. At that checkpoint, remote job queue, executor and signature clocks remained separate
follow-ups; source inclusion was not complete Chrono removal or new deployment acceptance.

Source 0.7.3 includes the separate job-time and signature-time slices below, retaining their original
execution and authentication policies. Their `Unreleased` headings record the implementation stage,
not pending source inclusion. Normal Chrono/SQLx feature cleanup remains separate; the 0.7.2
statement retains its released scope and test oracles are not removed. Neither inclusion adds schema,
transport, isolation or deployment acceptance.

## Engine Preparation

For an external Agent, set a random bootstrap token of 32–512 characters on the Engine and restart
the Docker stack:

```bash
openssl rand -hex 32
# Store the output as CYANREX_RUNNER_AGENT_TOKEN in docker/.env.
./start.sh stop && ./start.sh start --mode docker
```

Keep this token off command lines, source control, screenshots, and frontend configuration. The
Agent uses it only to register. Registration returns a per-node credential that stays in process
memory; restarting the Agent registers again and rotates that credential.

Engine and Agent clocks must be synchronized because signed requests expire after 60 seconds by
default. Use TLS for traffic between hosts. Plain HTTP to a non-loopback address is rejected unless
the explicit lab-only override is enabled.

## Managed Docker Agent

The source tree and distribution package include an optional `runner-agent` Compose profile. It is
disabled during a normal stack start. After the main stack is configured, start it with:

```bash
./scripts/runner-agent.sh start
./scripts/runner-agent-smoke.sh
```

In a distribution package, use `./runner-agent.sh` and `./runner-agent-smoke.sh` from the package
root. The manager generates a token only when the control plane is not configured, stores it in the
private runtime environment, copies it to a mode-0600 Docker Secret, and recreates Engine once to
apply it. It never prints the token. Use `status`, `logs`, and `stop` actions for lifecycle control.

The managed Agent is a read-only, unprivileged container with all Linux capabilities dropped, no
published ports, a PID limit, and CPU/memory limits. Its writable `/tmp` is a small `noexec` tmpfs.
An internal control-only network connects it to Engine without access to the default PostgreSQL and
frontend network or external networks. It reports `container` isolation and enables compile-only
diagnostics; `/ebpf/run` remains local.
CI runs the same Agent client against a real loopback Engine and Linux Clang, while also validating
both source and distribution Compose profiles.

## Linux or WSL2

Build the Agent as an unprivileged user:

```bash
cargo build --release --locked \
  --manifest-path engine/Cargo.toml \
  --bin cyanrex-runner-agent
```

Create a token file readable only by the Agent account:

```bash
install -m 600 /dev/null ~/.cyanrex-agent-token
# Paste only the bootstrap token into that file.
```

Run it:

```bash
CYANREX_AGENT_ENGINE_URL=https://engine.lab.example \
CYANREX_AGENT_BOOTSTRAP_TOKEN_FILE="$HOME/.cyanrex-agent-token" \
CYANREX_AGENT_ID=lab-vm-01 \
CYANREX_AGENT_ISOLATION=virtual_machine \
./engine/target/release/cyanrex-runner-agent
```

To enable compile-only checks on an isolated node, install Clang with a BPF target and add:

```bash
CYANREX_AGENT_ENABLE_COMPILE_CHECK=true \
CYANREX_AGENT_CLANG_PATH=/usr/bin/clang \
CYANREX_AGENT_ISOLATION=virtual_machine \
./engine/target/release/cyanrex-runner-agent
```

Use `shared_kernel`, `container`, `virtual_machine`, or `dedicated_host` only when that value
truthfully describes the node boundary. The label is displayed to teachers; it does not
create isolation.

## External Container

The Engine image also contains `/usr/local/bin/cyanrex-runner-agent` and Clang. Run it without
`--privileged`, host PID mode, kernel mounts, or added capabilities:

```bash
docker run --rm --name cyanrex-runner-agent \
  --user "$(id -u):$(id -g)" \
  --read-only --security-opt no-new-privileges \
  --pids-limit 64 --memory 1536m --cpus 1 \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m \
  --entrypoint cyanrex-runner-agent \
  --env-file ./runner-agent.env \
  --mount type=bind,src="$PWD/agent-token",dst=/run/secrets/cyanrex-agent-token,ro \
  cyanrex/cyanrex-engine:0.7.3
```

Start from [`docker/runner-agent.env.example`](../../docker/runner-agent.env.example). Rebuild the
Engine image after updating the source. The Agent remains unprivileged even though the same image
can run the privileged Engine service. Set `CYANREX_AGENT_ISOLATION=container` when this container
is the real boundary. Compile checking is rejected when the Agent reports `shared_kernel`.

## Configuration

| Variable | Default | Meaning |
|---|---:|---|
| `CYANREX_AGENT_ENGINE_URL` | `http://127.0.0.1:8080` | Engine base URL without a path |
| `CYANREX_AGENT_BOOTSTRAP_TOKEN` | none | Direct bootstrap secret; prefer the file variant |
| `CYANREX_AGENT_BOOTSTRAP_TOKEN_FILE` | none | File containing only the bootstrap secret |
| `CYANREX_AGENT_ID` | `$HOSTNAME` | Stable 3–64 character node ID |
| `CYANREX_AGENT_ISOLATION` | `shared_kernel` | Truthful isolation descriptor |
| `CYANREX_AGENT_MAX_CONCURRENT` | `1` | Advertised capacity, range 1–32 |
| `CYANREX_AGENT_CAPABILITIES` | `control_probe` | Comma-separated capabilities; probe support is required |
| `CYANREX_AGENT_ENABLE_COMPILE_CHECK` | `false` | Opt in to bounded compile-only jobs; adds `clang_check` |
| `CYANREX_AGENT_CLANG_PATH` | `/usr/bin/clang` | Absolute Clang executable used without a shell |
| `CYANREX_AGENT_COMPILE_WORK_DIR` | system temp + `cyanrex-runner-agent` | Private disposable compiler work root |
| `CYANREX_AGENT_POLL_SECS` | `5` | Heartbeat and claim interval, range 1–30 |
| `CYANREX_AGENT_REQUEST_TIMEOUT_SECS` | `10` | HTTP timeout, range 2–60 |
| `CYANREX_AGENT_ALLOW_INSECURE_HTTP` | `false` | Permit non-loopback HTTP on an explicitly trusted lab network |
| `CYANREX_AGENT_ONCE` | `false` | Complete one successful poll cycle and exit |

Do not configure both token variables. The client disables redirects and environment HTTP proxies
so registration credentials cannot be forwarded to another endpoint accidentally.

## Expected Lifecycle

1. Register using the bootstrap token and receive a per-node HMAC credential.
2. Send signed health/capacity heartbeat.
3. Claim at most the advertised free capacity.
4. Synchronize the job lease to observe cancellation or loss; never start a job whose lease is lost.
5. Execute a built-in probe, or invoke Clang with fixed arguments for an enabled compile check.
6. For compilation, enforce resource and output limits, hash the object, then delete the workspace
   without loading or returning the object.
7. Re-register automatically when the Engine loses in-memory Agent state.
8. Send a best-effort `draining` heartbeat on Ctrl-C.

Claim capacity uses the heartbeat's `active_jobs + available_slots`, capped by registration validation;
the queue counts claimed and cancellation-pending leases against that total exactly once. Free slots
already exclude reported active work. Intentionally reserved capacity is not taken from the registered
maximum, and a stale heartbeat cannot bypass the queue's outstanding-lease count. The bundled client
still processes one job at a time; this fix does not add client-side parallel execution.

If synchronization lists this job in `lost_job_ids`, the bundled Agent discards it before execution or
result submission, even if it also appears in `cancel_job_ids`. That job is treated as a retryable
conflict so the polling loop can continue. Valid cancellations still acknowledge without execution.
This is a pre-execution check, not continuous lease monitoring or immediate interruption of Clang.

Engine response bodies are checked incrementally while receiving data, including chunked responses and
error responses without `Content-Length`. The client rejects as soon as the retained body would exceed
640 KiB, without waiting for the sender to finish; exactly 640 KiB remains valid input. Existing request
timeouts still apply. This bounds response buffering, not all transport or process memory.

### Unreleased local Runner lease time

The separate local `RunnerManager` uses `UtcTimestamp` for public `RunnerLeaseView` and private
`ActiveLease` `started_at`/`deadline` values. This Rust source-type change keeps their existing JSON
timestamp bytes. The original single native wall-clock sample still supplies `started_at`; adding
the configured execution duration supplies the displayed deadline, without a second wall-clock sample.

Actual `RunnerLease` execution limits still use standard `Instant` and its saturating remaining
duration, not the displayed UTC deadline. This does not turn wall time into a timeout clock, add a
public clock override or supplied-time acquisition API, or change capacity/lease ownership.
Remote job queue, executor and signature clocks are covered by separate Unreleased slices below,
not this local lease boundary. No SQL persistence, scheduler, VM isolation, new authority or deployment acceptance is added.

Focused regression entries are `runner_lease_timestamp_tdd`, private `runner_manager::timestamp_tests`,
the `routes_tdd` `runner_` selection and `scripts/tests/runnerLeaseTimestampMigration.test.mjs`.
The route checks use in-process HTTP route requests and an active local lease without executing the kernel;
these selections do not establish SQL, remote-Agent or deployed-environment acceptance.

### Unreleased Agent registry time

The separate Agent registry slice uses `UtcTimestamp` for `RunnerAgentView.registered_at`,
`last_seen_at` and `expires_at`, `RunnerAgentInventory.generated_at`, and the private record's
registration/last-seen values. It keeps five original native clock sites, one sample per method,
and both complete standard duration-to-span conversions, including fractional precision. DTOs retain Serialize/Deserialize,
the flattened registration response and client decoding grammar; JSON bytes, required/duplicate/
unknown-field behavior and field/inventory ordering remain compatible.

An Agent becomes offline only when `now > expires_at`; equality preserves its recorded state.
Retention still keeps `now - last_seen_at <= retention`, including negative ages, rather than
rewriting pruning as a last-seen-plus-retention deadline. Environment defaults/clamps remain a
30-second TTL (10–300 seconds) and 300-second retention (TTL–3600 seconds). The 256-node cap,
lock/sample ordering, token/HMAC handling, signature replay checks and permissions are unchanged.

The registry slice excludes job/executor/signature clocks covered below, and adds no public
clock override, SQL path, scheduler or isolation boundary. In-process route checks are not actual
TCP, kernel or deployed-environment acceptance; the local lease's `Instant` execution limit above
also remains independent.

Select `runner_agent_timestamp_tdd`, private `runner_agent_registry::timestamp_tests`,
`scripts/tests/runnerAgentTimestampMigration.test.mjs` and the existing `routes_tdd` case
`runner_agent_can_register_heartbeat_and_appear_in_admin_inventory` for DTO/registry/source and
typed registration, signed-heartbeat and inventory coverage. Keep the adjacent signature/permission tests.
The separate opt-in `runner_agent_client_tdd` case
`runner_agent_client_completes_signed_probe_and_compile_jobs_over_http` requires a loopback TCP
listener and Linux Clang with the BPF target; it exercises actual HTTP and compile-only work, not
kernel loading, real container/VM isolation or deployment acceptance. See the [explicit test selection](testing-guide.md).

### Unreleased remote job time

`RunnerJobClaim` (two fields), `RunnerJobView` (four) and `RunnerJobInventory` (one) now use
`UtcTimestamp`, retaining serde input grammar, JSON bytes and optional missing/null behavior.
Private queue records use the same values at the original eight native clock sites, before locking;
the two fixed timeout/retention spans and each claim's configured whole-second timeout keep their arithmetic.
User-owned queued work expires at signed age **>= 35 seconds**; unowned staff-managed work does not
gain an implicit queue deadline. Claimed/cancel-pending work expires only **after**, not at, its deadline.
Completed records remain while signed age **<= 900 seconds**, including future completion values;
absence remains absence. The first observed expiry records that sweep's time and drops source,
without refreshing completion on later sweeps or changing lease identity, quotas or raw-time sorting.

The executor retains its two native samples: probe `observed_at` and compile deadline admission.
After existing config/source checks, signed remaining time is truncated toward zero to milliseconds;
zero or negative milliseconds fail before workspace/Clang work. A positive sub-millisecond fraction
therefore still fails. The existing 60-second clamp, `Instant` report duration, Tokio timeout and
process-group cleanup remain separate monotonic execution limits, not queue UTC comparisons.
This job-time slice leaves client decoding and credential/lease authorization unchanged; signature
clock migration is the independent slice below.
This adds no SQL persistence, retry/recovery, generic scheduler, public clock input or isolation boundary.

Select `runner_job_timestamp_tdd`, private `runner_job_queue::timestamp_tests` and
`runner_agent_executor::timestamp_tests`, `runnerJobTimestampMigration` guards and the existing
`routes_tdd` Runner selection. Fixed-sample/serde and synthetic no-dispatch tests are not actual
HTTP or kernel acceptance; the separate opt-in HTTP/Clang selector above retains its own scope.

### Unreleased signature floor-second clocks

The verifier and client now each use one original native `UtcTimestamp` sample and its floor Unix
seconds. The verifier still samples after field validation and `parse::<i64>()`, before freshness
and credential locking. It compares symmetric past/future distance with the original strict `>`
whole-second window; environment defaults remain 60 seconds clamped to 15–300. Request timestamp
grammar and original signed text are separate: leading `+` and zeros may parse, but HMAC still
authenticates those exact bytes, not a reformatted integer, RFC3339 value or millisecond timestamp.

Only a valid HMAC reaches nonce cleanup. Nonces retain observed verification seconds, not supplied
request time; cleanup keeps `observed_at >= now - window`, then checks replay before the 1024-entry
limit. Credential capacity, active-ID pruning, rotation, fixed failures and canonical field order stay
unchanged. The client checks credentials and serializes once before sampling, creates the original
UUID nonce and signs the exact body bytes sent with the same timestamp header; no clock input,
retry/recovery, TLS relaxation, new authorization or schema is added.

Select private `runner_agent_authenticator::timestamp_tests`, `runner_agent_client::timestamp_tests`
and `runnerSignatureTimestampMigration` guards. Independent Chrono floor/decimal comparisons,
fixed canonical/HMAC vectors, real verifier state tests and a bounded single-request loopback
heartbeat fixture cover compatibility. Preflight failures assert no request dispatch. The fixture
uses synthetic credentials without logging captured data; it is not registration, Clang, kernel,
isolation or deployment acceptance. The independent full HTTP/Clang selector remains separate.
Normal Chrono and SQLx's Chrono feature remain configured; this is not dependency removal or a
clean advisory audit, and existing test/SQL oracles are retained for the separate cleanup.

## Teacher Deployment Operations

Open **Deployment & settings → Runner Agent Operations** with a teacher account. The panel refreshes every
10 seconds and can also be refreshed manually. It distinguishes a disabled control plane from an
enabled control plane with no registered nodes, then shows:

- online and retained Agent counts, healthy free capacity, isolation, version, capabilities, labels,
  kernel release, and the last heartbeat;
- the 12 most recent remote jobs, including state, target or assigned Agent, owner, creation time,
  and the bounded result message;
- explicit health-probe submission for healthy Agents and cancellation for queued or claimed jobs.

The panel never renders job output or source code. Inventory and management routes require teacher
authority, including compatible legacy administrator accounts. Students receive only the sanitized
compiler backend list in the editor; no separate administrator login is needed for teachers.

Teachers submit explicit compile-only jobs with `POST /runner/jobs/compile-check` and inspect
them through `GET /runner/agents` or `GET /runner/jobs`. Authenticated editor users see a sanitized
compiler inventory at `GET /ebpf/check/backends`. After explicitly selecting an Agent, the editor
submits `POST /ebpf/check/remote`, polls `GET /ebpf/check/remote?job_id=...`, and cancels stale work
through `POST /ebpf/check/remote/cancel`. Jobs are bound to the current user, and each user may have
at most two non-terminal remote checks.

The editor's entire remote check has a 35-second active-browser deadline starting when submission is
dispatched, including response bodies and polls; local inline checks use 20 seconds. Changing source,
headers, Engine or target aborts obsolete work and hides stale markers. Cancelled/expired jobs display
`unavailable`, while a completed compiler rejection remains `issues`. Requests use credentials, no-store
and reject redirects; they never automatically retry or switch to local compilation. Known unfinished
job IDs are cancelled best-effort with a separate 10-second request deadline, including late submission
responses after a switch. Unknown IDs remain subject to the server queue/lease policy below. Browser
suspension or navigation does not prove the server stopped, and cancellation is not a rollback guarantee.
The eight-second/24-entry cache belongs to one editor mount; it does not survive navigation or share
requests between editors, and it is not a cross-tab session-revocation mechanism.

User-owned checks that remain unclaimed for 35 seconds expire at the next queue interaction (submission,
claim, status, cancellation, sync, result or inventory). Reaping releases their source and active-user
quota; terminal metadata retains the existing 15-minute retention window. There is no background timer,
so an otherwise idle queue is only cleaned when accessed. This prevents a lost submission response or
failed best-effort cancellation from permanently consuming a user's two slots. The claimed execution
deadline still begins at claim. Staff-managed unowned probe/compile jobs keep their explicit queue/cancel
policy; they are not subject to this new user-check waiting limit. Wire shapes and owner checks are unchanged.

The editor defaults to local checking and never silently falls back when the selected Agent is
unavailable. `/ebpf/run` remains local, so remote loading is still disabled. Inventory records source
size, not source text. This protocol accepts only literal safe system-header includes; quoted,
macro-generated, parent-relative, `include_next`, `embed`, and include-probing forms are rejected.

## Troubleshooting

- `401`: bootstrap token mismatch, rotated node credential, replayed nonce, or clock skew.
- `404` after Engine restart: normal; the Agent re-registers automatically.
- `503`: Agent control plane is disabled or its bounded registry/queue is full.
- non-loopback HTTP rejected: configure HTTPS, or set the insecure override only on a trusted,
  firewalled lab network.
- repeated signature failures: synchronize clocks before rotating credentials.
- user checks expire before claim: confirm Agent health/free capacity and `clang_check`, then explicitly
  retry; no local fallback occurs. Staff-managed jobs can remain queued until claimed/cancelled.
- compile configuration rejected: use `container`, `virtual_machine`, or `dedicated_host`, an
  existing absolute Clang path, and a private disposable work directory.

See [chain-guided bug hunt 02](functional-network-bug-hunt-02.md) for reproductions and test scope.
