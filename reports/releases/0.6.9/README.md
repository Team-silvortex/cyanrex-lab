# 0.6.9 source version validation

Release preparation: **2026-12-02**. Previous release: **v0.6.8**. The public API compatibility
baseline remains **0.3.0**. This patch includes optional private Task creation, first-text saving and
one-item append, EventBus owner isolation/performance tooling and the earlier Quinn/Next security fixes.

## Complete local release gate

`scripts/quality-gate.sh --no-npm-install` passed with **0.6.9** metadata, Node **24.21.0** and
Rust/Cargo **1.95.0**. Cargo used locked cached dependencies offline, zero dev/test debug information
and two jobs. Application database/PostgreSQL variables and Node preloads were removed from its environment.

| Selection | Actual result |
|---|---|
| Common contract/tooling checks | **983 passed**, zero failures |
| Rust default tests and documentation | **2,220 passed**, **1,133 opt-in ignored**, 179 result groups; zero failures or compiler warnings |
| Frontend | Next.js **15.5.29** production build and TypeScript passed; **344 tests passed** |
| SDK | Build, runtime, type and package-consumer checks passed; **42 tests passed** |
| Production npm audits | Frontend and SDK each reported **zero vulnerabilities**, without exceptions |

Ignored tests are not passes. This is the default gate, not a new live RustSec audit or package/deployment
acceptance. A final common/format pass also succeeded after completing this report. The version
bump changes only root-package versions in the lockfiles and the public
OpenAPI `info.version`; the **0.3.0** compatibility baseline and dependency graph remain unchanged.

## Five fresh real SQL/browser selections

The **0.6.9** host separately passed the exact create, first-text and append runners: **5 passed,
0 failed, 0 ignored**, each selected once. PostgreSQL **16.15**, Google Chrome **158.0.8127.36** and
Playwright **1.62.1** used a new owned socket-only cluster, natural password/TOTP/Cookies and the real
unprivileged plain-loopback host, without request fulfillment, Cookie injection or trust bypass.

- Empty creation: Cancel/no writes, confirmed owner-private empty Task/outbox, explicit GET before
  editing, unchanged Artifacts and revoked-Session refusal.
- First text: one original-baseline POST/201, then independently confirmed PUT/200; revoking the
  pending PUT preserves the new Artifact and leaves the empty Task unchanged.
- Append: only the new final text is published; old labels, bytes, order, exact pins and files stay
  unchanged. The separate Session-revoked PUT case retains the new Artifact and original Task.

Actual SQL queues separate confirmed Artifact publication from pending Task replacement. Existing
grants/profile/catalog and immutable unrelated resources remain checked. These cases are plain-loopback,
not browser-TLS, physical Android, late-ACK/BFCache, protected-LAN, federation or durable recovery acceptance.

The initial sandbox refused PostgreSQL's Unix bind before any selector ran; permission was then
granted for the owned local fixture. No test was retried or assertion relaxed. The cluster stopped
normally and its **55 MiB** generated data was removed; logs remain. The pre-stop `other_clients=5`
field counted all other PostgreSQL backends, including background processes, not only clients; it
does not establish five leaked clients or zero clients. Only the three initial databases/admin role,
zero waiting locks/prepared transactions and disabled TCP were observed before shutdown.

## Historical evidence and remaining boundaries

Earlier [empty creation](../../acceptance/2026-12-02-platform-empty-task-create/validation.json),
[first-text](../../acceptance/2026-12-02-platform-first-task-text/validation.json),
[append](../../acceptance/2026-12-02-platform-task-text-append/validation.json) and
[EventBus benchmark](../../benchmarks/2026-12-02-event-bus-owner-shards/validation.json) records retain
their original candidate versions, source hashes, exact selections and limits. They are not rewritten
as release-version or deployed acceptance.

The prior append candidate's **87 mocked-API Chrome cases** remain distinct from the fresh SQL cases;
all 17 recorded UI assets/shared-planner source files still match their prior hashes. The benchmark
records cover same-host memory-only EventBus measurements, not SQL/WebSocket/platform latency, and
were not rerun for this metadata bump. Earlier federation/netns and TLS evidence was not rerun here.

The private UI remains explicitly dual-flag and separate from the normal Next.js local draft and
public SDK. Code and Run are optional; no sharing/reviewer grants, arbitrary deletion/reordering,
automatic retry/recovery, live federation responder, pairing, traversal or relay is added.

Machine-readable scoped results and local evidence hashes are in [validation.json](validation.json).
Remote CI, offline image/package builds, extracted-package/kernel smoke and installed-service
upgrades have separate acceptance boundaries. Publishing an annotated source tag does not create a
GitHub Release, publish npm packages or deploy a service. No application database, host account,
HOME/NSS configuration, system trust or host LAN was changed.
