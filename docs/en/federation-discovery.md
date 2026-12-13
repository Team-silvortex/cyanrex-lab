# Federated nodes and discovery

[简体中文](../zh-CN/federation-discovery.md)

Direction accepted **2026-11-13**, [proposal #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4).
Cyanrex is moving toward a decentralized collaboration and teaching platform: people and organizations
operate their own nodes and workspaces; code remains one optional Task payload. Teaching authority
stays local to its teaching domain, not a global owner of peers or their private resources.

**F0 and F1a in 0.6.6 are pure Rust preparation modules**, not a running federation service.
F1a adds compact TXT data handling and a bounded local candidate cache.
The separate F1b adapter adds an explicitly called Linux IPv4 single-query browser;
it is not mounted in either application. Traversal, relay
transport and cross-authority workspace access remain open.
Included in source 0.6.7, F1c adds a separate explicit `cyanrex-discovery` command, not startup integration.
F1d adds pure announcement/goodbye wire preparation, not a running announcer.
F1e adds pure probe bytes and conservative per-packet claim observation, not name availability.
F1f adds a separate explicit exact-local unicast receiver, not a running probe controller.
F1g adds an explicit bounded three-probe library attempt, not an announcer or ownership permit.
F1h adds finite caller-driven retries with frozen lifetime/interface and conflict cooldown, not publication.
F1i adds a separate original-socket quiet continuation with bounded receive-only review, not announcements.
Included in source 0.6.8, F1j connects explicit controller attempts to that same quiet continuation without renewing original bounds.
Included in source 0.6.8, F1k adds an explicit one-round `probe-lan` diagnostic command; it sends proposals, not service announcements.
Included in source 0.6.8, F1l adds a pure two-announcement timing plan, without a sender or publication permit.
Included in source 0.6.8, F1m adds pure response-conflict comparison against three frozen records, without a listener or sender.
Included in source 0.6.8, F1n adds pure direct-query selection and single-packet known-answer suppression, without a responder.
Included in source 0.6.8, F1o prepares bounded multicast response bytes from fresh private query analysis, without sending them.
**Version 0.7.8** includes F1p and [F1q announcement and withdrawal](#f1q-announcement-and-withdrawal). The isolated tests exercise a UDP round trip.
**Version 0.7.9** adds [short announcements](#f1r-short-lan-announcement), [combined presence and discovery](#f1s-combined-presence-and-discovery), a [live candidate list](#f1t-live-candidate-list) and a [Linux desktop panel](#f1u-linux-desktop-panel). Neither application starts them automatically.
**Source 0.8.0** includes [F2b–F2f node proofs, mutual approval and local pairing](federation-node-identity.md).
**0.8.1 [F2g](federation-node-identity.md#f2g-desktop-pairing-and-key-management)** adds operator-controlled pairing and key management to the desktop panel.
Older F1 `Unreleased` labels below preserve implementation stages and dated evidence.

## Trust and responsibility

The intended connection sequence keeps four separate decisions:

```text
Untrusted discovery hint → protocol/capability selection → node-key proof + explicit pairing
                                                        → separately scoped WorkspaceGrant
```

Discovery can report a compatible candidate without making it trustworthy. A fingerprint in a message
is a claim, not proof that the sender possesses the key. The separate Linux pairing library requires
a TLS-bound proof and both operators' approval before each side can save its local record.
An independently reviewed `WorkspaceGrant` must still authorize each permitted resource operation.
Neither a connection nor a paired node implies membership.

`AuthorityId` identifies an existing resource namespace, not a certificate, network endpoint or node
key. A foreign claimed authority in F0 never bypasses the current Source's same-authority checks.
Existing classroom invites, Cookie Sessions, private Tasks and Runner bootstrap credentials keep
their present meaning. Runner registration is not peer pairing; classroom links are not mDNS.

## F0 contract

Implementation: `engine/src/services/federation_discovery/`. The caller supplies bytes, local policy
and an explicit current time. There is no clock lookup, network, database, filesystem or key generation.

| Value | Meaning |
|---|---|
| `NodeFingerprint` | Canonical 64-lowercase-hex claimed node-key digest; independent of `AuthorityId` |
| `PeerAdvertisement` | Strict bounded schema-1 metadata, decoded through `parse` and serialized through `encode` |
| `ProtocolRange` | Positive inclusive local or advertised version range |
| `DiscoveryPolicy` | Local fingerprint, versions, supported/required capabilities and explicit hint opt-ins |
| `UnverifiedPeerCandidate` | Selected protocol, mutual capabilities and allowed hints; no authority or dispatch method |
| `ConnectionHint` | Canonical IP socket literal or claimed relay name; only selected candidates passed local policy |

The wire fields are `schema_version`, `node_fingerprint`, `authority_id`, `protocol: {min, max}`,
`offered_capabilities`, `required_capabilities`, `issued_at`, `expires_at` and `hints`.
Each hint is either `{kind: "direct", address: "192.168.1.7:4433"}` or
`{kind: "relay", relay_id: "lab.home"}`. Selection retains only operator-approved relay identifiers;
parsing alone approves none and never imports a relay URL. Advertisements carry no workspace names, member lists,
content, credentials or invitation secrets. Unknown and duplicate fields are rejected at every level.

| Bound | F0 rule |
|---|---|
| Encoded announcement | At most 4,096 bytes, including whitespace |
| Connection hints | 1–8 distinct hints; no port zero, DNS, URL, scope/zone or mapped IPv6 |
| Capabilities | Each list at most 16 canonical distinct qualified names; required must be offered |
| Lease | Positive JSON-safe whole Unix seconds, duration 1–300 seconds |
| Freshness | Expiry strictly after caller time; issue time at most 5 seconds ahead |
| Version agreement | Highest intersection; never below the local minimum |
| Capability agreement | Both sides' requirements must be supported; output contains only mutual capabilities |

Parsing and selection reject invalid values, self announcements and incompatible peers with fixed
input-free errors. Freshness is rechecked on selection. A short unsigned lease is not replay protection,
authenticated liveness or a durable registration lease.

[F2a local identity, F2b/F2c key proofs, F2d approval and F2e pairing records](federation-node-identity.md)
use a separate Linux library API. F0 neither generates keys nor verifies possession. None of these steps extends an advertisement lease.

F2f adds the separate `cyanrex-pair` command. For a single LAN pairing, operators select the addresses
on the same private subnet, fingerprints and protocol. `connect-lan` makes a fresh mDNS query to match
that selection before connecting to `accept-lan`. Discovery alone cannot initiate pairing. After TLS
closes, operators compare the complete code independently and exchange approval signatures manually.
Each side saves and confirms its own record. Physical LAN interoperability remains unverified.

`DiscoveryPolicy::new` permits only private direct hints by default. `with_public_direct` explicitly
allows public-address candidates; `with_relays` explicitly allows bounded operator-selected names.
Selection orders private direct hints before public candidates, then approved relay names; order
inside each group is stable. An empty allowed set fails rather than silently changing policy.

The static address filter accepts RFC1918 IPv4 and IPv6 ULA as private hints and rejects loopback,
unspecified, multicast, link-local/metadata, documentation and other excluded special-use ranges.
The optional public class is a conservative literal-address candidate, not proof of assignment,
same-LAN membership, reachability or a complete SSRF defense. A later transport must bind an approved
interface/egress policy and the proven node key before using any hint.

## F1a LAN data ingestion

`federation_discovery::lan` composes the existing F0 parser/selector without adding sockets or a
discovery dependency. `encode_txt` and `decode_txt` handle **one raw DNS-SD TXT RDATA**, not a DNS
packet, PTR/SRV/address resolution, or multiple-record assembly. `MAX_TXT_RECORD_BYTES` is **1,200**;
the envelope uses `v=1`, `c=1..6` and `d0` through `d5` with at most **200** data bytes per chunk.
All non-final chunks have exactly 200 bytes. Fields may arrive in any order, keys are ASCII
case-insensitive, and duplicate/unknown/missing fields fail. Length prefixes include every field;
truncated records and empty chunks fail. Reassembled JSON still passes the complete F0 parser.
An otherwise valid F0 announcement too large for one record fails instead of losing fields or
being split across records. These are application-profile limits, not new limits on F0.

`LanCandidateCache` fixes the local policy, **1–8** approved interface incarnations and **1–64**
entries at construction. `LanSource` identifies a local `interface_epoch` plus an instance alias
of **1–63** lowercase ASCII letters/digits/hyphens, with alphanumeric ends. An epoch is a trusted
adapter-supplied incarnation, not an advertised ID, stable OS ifindex or interface verification.
Aliases are source labels, never identity; the full 64-hex fingerprint cannot fit in one DNS label.

| Cache event | Behavior |
|---|---|
| Same claim from different sources | Keep separate; never merge by fingerprint or authority |
| Exact canonical duplicate at one live source | Report Duplicate without extending either deadline |
| Changed announcement at a live source | SourceConflict; preserve the original entry |
| Full cache | Capacity; do not silently evict a live entry |
| Removal | Remove only the exact local epoch/alias; this is not peer or grant revocation |
| Expiry | Remove at the earlier initial record TTL, F0 expiry or corresponding monotonic deadline |
| Clock rollback | Clear and close permanently with ClockRollback; later operations return Closed |
| Stop | Clear and close; no restart or restoration of that cache |

The caller supplies `CacheTime` (wall and monotonic whole seconds); no actual clock is read.
Every valid time sample advances the watermark, even if admission later fails; overflow cannot undo
observed time or reset the event budget by returning to an older sample.
Record TTL must be **1–120 seconds**; a future adapter must use the minimum relevant record TTL
and map TTL-zero goodbyes to exact-source removal. Observe/remove share **64 events per monotonic
second**, including invalid announcements and absent-source removals; snapshot reads do not consume
that budget. This fixed-window admission limit is not network-ingress, CPU or bandwidth protection.
Snapshots recheck F0 compatibility and both deadlines and return only `UnverifiedPeerCandidate`
values with their source/deadline. A snapshot is not continued validity or permission to connect.

The actual backend must constrain interfaces **before** opening sockets or joining multicast,
bind received records/removals to their verified local source, limit packet parsing/queues and
wait for owned workers to stop. Interface changes or event-stream failure must close its cache.
`mdns-sd` was inspected but not added: its current constructor starts before interface filtering,
so post-start disable/enable is not an atomic pre-start allowlist ([official source](https://docs.rs/mdns-sd/0.21.7/src/mdns_sd/service_daemon.rs.html)).
F1a neither constructs that daemon nor claims live LAN discovery acceptance.

## F1b explicit Linux IPv4 browser

`engine/src/services/federation_mdns/` is separate from the pure F0/F1a modules.
`discover_once(config, policy, cancelled)` owns one socket for one fixed PTR query to the experimental
`_cyanrex._udp.local.` profile and a **1 ms–5 second** receive window. The wait may finish up to one
bounded receive interval later; it is not a real-time execution guarantee. It creates no thread,
registers no local service and connects to no discovered business port. Another call is another
explicit operation, not a scheduler or automatic retry. F1c provides a separate CLI, not UI or host-startup mounting.

`MdnsConfig` requires an exact interface name and RFC1918 local IPv4 address. Before socket creation,
the adapter checks the network-namespace identity, interface index, address, contiguous `/1..30`
netmask, UP/MULTICAST flags and non-loopback host address. Changes fail closed without selecting a
default interface. These are local metadata snapshots, not a proof of physical LAN or atomic immunity
to administrator changes. VPN interfaces may satisfy the same checks.

The socket binds **224.0.0.251:5353**, not wildcard or business ingress. Before joining only the
selected interface it sets `IP_MULTICAST_ALL=0`, `IP_PKTINFO`, `IP_RECVTTL`, the exact multicast output
interface and a hop limit of 255. Every send uses the same pinned interface/source again; arbitrary
payloads are rejected by `send_query`. Receive requires the selected index/local address, destination
group, source port 5353, private same-subnet non-self host and TTL 255; malformed, missing, duplicate
or truncated ancillary data fail. No capability or gateway changes are performed by the adapter.

This strict profile can miss legitimate same-link devices on another subnet. It handles only one
complete PTR → SRV/TXT → IPv4 A chain per instance **within one packet**, standard backward name
compression and bounded unknown records. It does not provide generic cross-packet DNS caching,
IPv6, SRV/A follow-up queries, continuous browsing/known-answer suppression or interoperability
acceptance against arbitrary mDNS implementations. Packets are at most **4,096 bytes**, at most
**64 records / 8 events**; only selected F0 direct hints matching the datagram sender, A and SRV
port can enter the cache. Same-alias goodbyes must also come from that admitted sender.

Before parsing, the receive loop admits at most **64 datagrams per monotonic second / 256 per run**;
invalid datagrams also spend the budget. The cache has its own event limit. Budget exhaustion,
interface change, socket/clock failure or cancellation returns an error, not a partial-success list.
An already-set cancellation flag prevents interface/socket work. In-flight cancellation is checked
around each at-most-50 ms receive and bounded parsing. Every return drops the owned descriptor and
clears the cache; returned snapshots remain unverified, time-limited metadata, never live authority.

Explicit isolated testing uses `scripts/test-federation-mdns-netns.sh`, not the host LAN. It builds
locked/offline and creates anonymous user/network namespaces and disposable virtual links, with no
host attachment or default route. Ordinary UDP cases run with zero effective capabilities; only the
separate interface-removal fixture has authority to alter its own disposable namespace. Lack of
namespace support is a failed precondition, never permission to fall back to the host network.
This is a Linux adapter fixture, not physical-LAN, Android, pairing or decentralized-deployment acceptance.

## F1c explicit discovery command

Build the Linux source tool included in 0.6.7 with
`cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-discovery`, then inspect
`engine/target/debug/cyanrex-discovery --help`. It is not installed into the privileged Engine image
or invoked by either application's startup. F1c does not change existing F0/F1a or F1b behavior.

All policy values are mandatory in fixed order. This synthetic example must not be run unchanged:
use your exact non-root numeric identity/groups, reviewed interface/address and local compatibility
policy. Execution sends one multicast PTR query, not a service announcement. Do not use sudo.

```bash
engine/target/debug/cyanrex-discovery browse-lan \
  --uid 1000 --gid 1000 --groups 27,1000 \
  --interface enp3s0 --address 192.168.1.10 \
  --local-node aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  --protocol 1:1 --timeout-ms 1000 --capabilities none --require none
```

The local fingerprint is a supplied exclusion claim, not a generated/proven key. Protocol is a
positive inclusive discovery range, not the product version. Capability CSVs have at most 16
distinct qualified names; `none` means an empty list and required names must also be supported.
These inputs do not implement a negotiated business capability. Input is exactly 21 arguments,
each at most 2,048 UTF-8 bytes and at most 16,384 bytes in total. Aliases, reordering, duplicates,
unknown flags and environment defaults fail. There are no public/relay, config-file, watch or join options.

Before interface/socket work, `prepare_platform_process` requires exact non-root identity/groups,
zero current capabilities and this process's no-new-privileges restriction. The command does not
drop privileges, read NSS/authentication configuration or access a database. It rechecks the calling
thread after discovery and before output. No Session, membership or resource authority is created.

Success emits complete buffered JSON plus newline, at most **256 KiB / 64 candidates**. The top
level has `schema_version: 1`, `kind: "unverified_lan_snapshot"`, `snapshot_only: true`, `verified: false`
and `candidates`. Items contain an instance, separate claimed node/authority, negotiated protocol,
compatible capabilities and inert IPv4 hints. `advertisement_expires_at` is only the F0 declaration,
not the shorter DNS TTL, liveness, reusable lease or connection permission. Internal epochs/monotonic
deadlines, raw packets/TXT/JSON and transport errors are not exported. Empty success means only that
this window yielded no compatible candidate, not a healthy network or absence of devices.

Exit codes are **0** success, **64** usage, **77** unsafe process, **74** discovery/output failure and
**69** unsupported platform. Failure never becomes empty success. Consumers must require a complete
document and successful exit: signal/write failure can leave truncated stdout. The **1–5,000 ms**
limit covers the network window, not setup, parsing or stdout backpressure. The single-process CLI
installs no worker, child or signal handler and preserves inherited signal dispositions; normal
SIGINT/SIGTERM defaults terminate it and close descriptors ([signal reference](https://man7.org/linux/man-pages/man7/signal.7.html)).

Default tests never discover on the host LAN. Real CLI tests explicitly use
`scripts/test-federation-mdns-netns.sh --with-cli`, with existing `getsubids`/`newuidmap`/`newgidmap`
authorization. Only one already-authorized subordinate UID/GID is mapped in a fresh user namespace;
the child's groups are cleared there before a nested nonzero, capability-free CLI runs in the
disposable network. Missing authorization fails; accounts are not edited and there is no host fallback
([unshare reference](https://man7.org/linux/man-pages/man1/unshare.1.html)).

## F1d pure announcement preparation

`federation_mdns::MdnsAnnouncement` freezes one supplied F0 declaration, instance label, host label,
IPv4 endpoint and requested TTL. Construction and `encode_at(now)` perform no I/O or clock lookup.
The two labels must independently be canonical lowercase ASCII letters/digits/hyphens, 1–63 bytes,
with alphanumeric ends; no suffix, normalization or use of a 64-character fingerprint as one label.
The endpoint must be the declaration's **only** hint: the same nonzero-port RFC1918 IPv4 socket.
Mixed, additional, public, relay or IPv6 hints fail as a whole rather than being silently filtered.
This checks claim consistency, not local interface ownership, name uniqueness or service availability.

Local publication is stricter than F0 reception: the supplied time must satisfy
`issued_at <= now < expires_at`, with a positive JSON-safe Unix second. Requested TTL is **1–120**;
all four record TTLs are `min(requested_ttl, expires_at - now)`. Each `encode_at` rechecks expiry
and rejects time before construction. It does not track successive samples: a later sender still
needs monotonic/rollback controls and fresh interface/time checks immediately before each send.
Neither encoding nor a retained packet refreshes F0 times or becomes a reusable sending lease.

The uncompressed packet has ID zero, flags `0x8400`, zero questions and **four Answer records**:
PTR to `<instance>._cyanrex._udp.local.`, SRV/TXT at that instance, and one A at `<host>.local.`.
PTR is shared IN; SRV/TXT/A carry cache-flush IN. These are only prepared wire fields, not evidence
that the uniqueness checks have run. SRV priority/weight are zero. The full original F0 passes the
existing **1,200-byte** TXT envelope; every packet append is bounded before copying to **4,096 bytes**.
Oversize fails without truncation. This packet cap is **not** a usable UDP payload/MTU guarantee.

`encode_goodbye()` preserves the same frozen owner/type/class/RDATA and order, changing only all
TTLs to zero, including after declaration expiry. It neither proves a previous announcement nor
authorizes removing another node. The current browser maps this to immediate exact-source candidate
removal; it does not implement the general mDNS one-second goodbye grace period.

There is no announce command, probe/conflict/rename state machine, query-response suppression,
schedule, sender, service registration or application startup change. `MdnsSocket::send_query` still
rejects every payload other than the fixed browse query. Actual publication must separately implement
name probing/conflict handling and its lifecycle before transmitting these unique-record assertions
([RFC 6762 §§8–10](https://www.rfc-editor.org/rfc/rfc6762.html#section-8)).
Default pure tests independently inspect fields and combine the bytes with the existing parser/cache;
that is internal-profile compatibility, not Avahi/Bonjour, physical-LAN or decentralized deployment acceptance.

## F1e probe preparation and conservative observation

`MdnsAnnouncement::encode_probe_at(now)` reuses F1d's frozen names, SRV/TXT/A data, time checks and
packet budget. It emits ID/flags zero, **two ANY/QU questions**, zero Answer/Additional records and
**three Authority records**: SRV/TXT at the instance, A at the host. Authority class is IN, without
cache-flush; shared PTR is not proposed for uniqueness. This is a prepared proposal, not a sent probe.

`observe_probe_packet(bytes)` uses a shared private DNS framing decoder, not `parse_response` or
candidate compatibility. It consumes the complete packet before returning a fixed `ProbeObservation`:

| Observation | Exact conservative meaning |
|---|---|
| `ExistingResponse` | An ID-zero response contains any IN record at either protected name, in any RR section |
| `CompetingProbe` | A query's related IN Authority record matches a same-name IN question of ANY or that record's type |
| `NoRelevantClaim` | This one decoded packet contains neither kind of relevant claim; **not** an available/owned name |

Even identical RDATA, unknown record types and TTL-zero responses produce `ExistingResponse`.
Their mere presence blocks an assumption of absence; this is not semantic RDATA validation,
authentication, an active-owner claim or a DNS tiebreak result. Related query Authority records
without a matching question fail. Query Answer known-answer caches and Additional records never
become simultaneous-probe authority; questions alone are not ownership claims.

The decoder retains RR sections and raw QU/cache-flush class bits. Existing backward-compression,
ASCII case-folded label and **4,096-byte / 8-question / 64-record** bounds remain; opaque RDATA is
framed, not interpreted for this observation. Truncation, trailing data, unsupported headers or bounds
fail rather than return `NoRelevantClaim`. The old response-only candidate parser keeps its original
header admission and complete-chain rules; a missing PTR chain cannot hide a claim from this observer.

There is no three-probe timer, initial random delay, retry/backoff, name change or winner/permit API.
The caller of any later live adapter must account for ingress provenance, every relevant response,
clock/expiry and stop behavior. RFC probe timing and conflict resolution remain requirements before
publication ([RFC 6762 §8](https://www.rfc-editor.org/rfc/rfc6762.html#section-8.1)). Crucially, the
current browse socket binds the multicast destination and rejects unicast: it cannot receive all QU
defensive replies and must **not** establish probing success from its timeout. F1f below separately
covers restricted unicast reception/port coexistence; F1g adds a separate bounded attempt below,
not independent interoperability. Neither the CLI nor socket gains a probe send path in F1e.

## F1f explicit receive-only unicast channel

Linux `MdnsUnicastReceiver::open(&VerifiedInterface)` opens a separate receive-only descriptor on
the selected **local RFC1918 IPv4 address:5353**. It does not replace or broaden the existing
multicast socket. It sets neither port-reuse option, joins no multicast group and exposes no send,
connect or raw-descriptor API. An existing same-address or wildcard listener makes opening fail
with `SocketUnavailable`, even if that listener enables reuse. There is no wildcard bind, takeover,
daemon reconfiguration or multicast-only fallback. Distinct exact local addresses and the existing
exact-group socket can coexist; that restricted behavior is not coexistence with every system
mDNS daemon ([RFC 6762 §15.1](https://www.rfc-editor.org/rfc/rfc6762.html#section-15.1)).

The two channels share bounded `recvmsg` framing and unique ancillary validation, but **not** a
union of destinations: the browser still requires 224.0.0.251, the new receiver requires its exact
local address. Both also require selected ingress index, selected `ipi_spec_dst`, TTL 255 and a
non-self RFC1918 same-subnet host on source port 5353. Empty/oversized/truncated packets, missing or
duplicate controls and changed interface/netns/address observations fail. Interface snapshots are
rechecked around open/receive, not an atomic guarantee against administrator changes. Dropping the
receiver releases its descriptor; no worker survives it.

`receive()` waits at most the existing 50 ms socket-timeout interval, subject to scheduling. This is
not a whole-flow deadline, packet-rate quota or admission controller. Returned bytes are not matched
to a sent QU question and do not prove identity, availability or name ownership. The type is not
mounted into `discover_once`, the CLI or either application's startup. F1g separately composes it;
continuous conflict/publication lifecycle and independent interoperability remain separate work.

The opt-in `scripts/test-federation-mdns-netns.sh --with-unicast` adds ten ignored-by-default cases
inside the same two disconnected owned namespaces; combine `--with-cli --with-unicast` to retain
all original discovery/CLI cases too. Coverage includes both open orders, exact-local interfaces,
port collisions/reuse/dual-stack wildcard refusal, malformed datagrams, descriptor/port release,
zero UDP sends/TCP opens and address removal. Synthetic announcement/probe bytes come only from the
owned test peer; no product probe is sent and no real LAN or system service is touched.

## F1g explicit one-attempt probing

`probe_once(config, announcement, cancelled)` is a separate Linux library entry, not a new CLI flag
or startup service. It requires a frozen announcement matching the selected local IPv4 and a
**1–2 second** whole-attempt timeout; prefer two seconds. Setup and scheduling count against it:
a one-second configuration can fail even on a quiet network. Both original exact-group and separate
exclusive exact-local sockets must open before any send; an occupied response port fails with zero
probes, without fallback or system-daemon reconfiguration. Every return drops both descriptors.

Nonblocking kernel entropy chooses a discrete uniform 0–250 ms initial wait, using bounded rejection
sampling with no weak fallback. Three proposals are spaced from actual successful send completion,
with at least 250 ms between sends and another 250 ms after the third; full-precision checks prevent
millisecond rounding from shortening either interval. Late scheduling never causes catch-up sends.
This follows the probe timing target, not a real-time guarantee ([RFC 6762 §8.1](https://www.rfc-editor.org/rfc/rfc6762.html#section-8.1)).

Private two-FD polling rotates first service, consumes at most one packet per channel per batch,
and shares **64 datagrams/monotonic second / 256 per attempt** before parsing, including rejected
packets. Waits are capped by the next timer, remaining timeout/initial lease and 50 ms. Send and final
boundaries drain both queues under the same budget; interrupted/faulted polling is an error, not an
empty queue. Cancellation, interface/netns snapshots, full wall-clock watermark and frozen monotonic
F0 expiry are checked around work. These are adjacent observations, not atomic protection from
administrator changes or cancellation between syscalls.

Packets consumed before the first send are not replies to this attempt. Afterwards, the strict F1e
observer stops on a relevant response or multicast competing proposal; unicast must be a response
matching the round's protected ANY/QU names. The complete attempt is at most two seconds. Rejected
post-send DNS/provenance packets terminate instead of becoming absence. Without kernel arrival
timestamps, a packet queued across the first-send boundary can conservatively cause a false conflict.
This restricted policy is not complete RFC header acceptance, dictionary tiebreak or arbitrary mDNS interoperability.

Only a private typed sender can encode the current proposal. It checks payload + 28 bytes against
the selected interface's current IPv4 MTU and enables kernel do-not-fragment policy; oversized
multi-record packets fail without sending or splitting ([RFC 6762 §17](https://www.rfc-editor.org/rfc/rfc6762.html#section-17)).
The public browser still sends only its fixed PTR query; the public unicast type stays receive-only.

`ProbeRunObservation` is only `NoConflictObserved`, `ExistingResponse` or `CompetingProbe`.
Even completed silence is not availability, identity, continued uniqueness or permission to publish.
No automatic retry, rename, backoff, announcement/goodbye, continuous defense, key proof or grant is
added by this entry. The separate F1h controller below adds bounded conflict cooldown, not publication;
independent calls do not provide a process-wide rate limit. Explicit `--with-probe` in the guarded
namespace test runner is test selection only, not a product command or physical-LAN acceptance.

## F1h finite explicit retry controller

`MdnsProbeController::new(config, announcement)` is pure preparation: it validates the frozen source
and 1–2 second per-attempt bound without clocks, entropy, interface lookup or sockets. The caller
explicitly invokes `attempt(cancelled)`; no thread, automatic retry, sleep or CLI/startup integration
is added. Each successful admission counts toward **at most four attempts**, including subsequent
interface/socket failures. Pre-cancellation, initial expiry and early cooldown rejection do not count.

Only `ExistingResponse` or `CompetingProbe` permits a later attempt, at least **five seconds after
completion**, not after the previous start. `CoolingDown` leaves the count and deadline unchanged,
checks the frozen lifetime but returns before interface, entropy or socket work. This conservative
constant wait follows the permitted always-delay simplification in
[RFC 6762 §8.1](https://www.rfc-editor.org/rfc/rfc6762.html#section-8.1); no lexicographic winner is inferred.
`NoConflictObserved` finishes permanently. Other errors, including cancellation, close permanently;
replacing a cancellation flag cannot revive the controller. The fourth conflict closes without a fifth try.

First actual use fixes a **30-second** monotonic whole-controller limit, absolute F0 expiry, a
full-precision monotonic lease and wall/elapsed watermarks. The first verified interface is pinned;
later attempts neither renew claims nor adopt a renamed/replaced interface. A private callback
rechecks these original bounds around active F1g I/O, not merely at attempt entry/return. These remain
adjacent pre/post observations, not real-time preemption: a bounded poll/syscall can cross a deadline
before the next check rejects its result. Every attempt retains F1g's own timeout and ingress budget;
the 256-packet allowance is per attempt, not one shared allowance across all four attempts.

`state()` is the last observed `Ready`/`CoolingDown`/`Finished`/`Closed` state, not idle expiry
monitoring. `retry_after()` is only a scheduling hint; `Some(Duration::ZERO)` grants nothing and
the next explicit call must pass fresh checks. Every attempt drops both sockets; cooldown and
finished states retain no FD, listener or sender. Drop sends no goodbye because nothing was announced.
Closing/reopening after quiet observation cannot safely bridge into publication; the copyable result
is not a permit. Announcements, continuous defense and withdrawal remain a separate retained-I/O design.

This limit belongs only to this object. Creating another controller or directly calling `probe_once`
bypasses its history; it is **not a process/host/global rate limiter**. No renaming, authentication,
pairing or grant is added. `--with-controller` selects isolated acceptance tests only.

## F1i retained quiet continuation

`probe_retained_once(config, announcement, cancelled)` is a separate explicit one-attempt entry.
It borrows the frozen announcement and uses the same three-probe runtime, not a supplied observation
or a repeated bind. `RetainedProbeOutcome` is `ExistingResponse`, `CompetingProbe` or
`Quiet(MdnsRetainedProbe)`. Only the quiet branch moves the **original two sockets**, their queues,
original start, timeout, lease, clock watermarks and spent ingress counters into the opaque handle.
The original interface snapshot is copied without rediscovery; no socket is closed/reopened at handoff.

The handle is non-`Clone`, with no public constructor, FD export, reconfiguration, renewal or sender.
`review(cancelled)` drains both existing channels nonblockingly, using post-send classification and
the same budgets. A fresh final check is required even after an empty poll. Quiet review is only
historical `NoConflictObserved`; any relevant claim, malformed/provenance-invalid input, cancellation,
interface or time failure permanently closes and drops both channels. Further review returns `Closed`.
`close()` is idempotent local release. Drop sends no fourth probe, announcement or goodbye.

A fixed **250 ms review window** begins at quiet completion; this is an application bound, not an
RFC ownership period. Repeated review never renews it. The original 1–2 second whole-attempt timeout,
full-precision F0 lease/absolute expiry and ingress limits remain active and may expire sooner.
Cancellation is sampled on explicit operations, not watched in the background. An idle expired
handle still owns its descriptors until review, close or Drop; retaining FDs does not retain validity.
Checks are adjacent observations, not real-time preemption or atomic protection against administrator changes.

Existing `probe_once` and F1h `attempt` still drop all sockets before returning; the local F1h guard
does **not** escape into a retained handle. The new independent entry inherits no controller retry
history or 30-second bound. Neither a copied quiet observation nor an old `attempt` result can
manufacture this context. This is not process-wide limiting, a publication permit, a complete responder or an
announcement/defense/withdrawal lifecycle. Those require a separately bounded retained-I/O composition;
this short window cannot serve as an indefinite lease. No CLI/startup/pairing/grant is added.
`--with-retained` selects guarded isolated tests only, not a product networking option.

## F1j explicit controller-to-retained handoff

`MdnsProbeController::attempt_retained(cancelled)` uses the same explicit admission, frozen first
interface, four-attempt limit and five-second conflict cooldown as `attempt`. Conflicts return no
handle; errors close the controller except for unchanged `CoolingDown`. The old `attempt`,
`probe_once` and independent `probe_retained_once` retain their existing behavior.

Only a live quiet branch transfers its original two sockets, queued packets and spent per-attempt
ingress counters into `MdnsRetainedProbe`. A private concrete `ControllerReviewBounds` moves the
original controller lifetime, monotonic origin and final watermark into that handle; its thirty-second
deadline is still measured from first controller use, not quiet completion. The original interface
pin is retained without reopening sockets. No callback, copied observation or caller-supplied bound
can manufacture this context, and no lease or packet allowance is refreshed at handoff.

Every active receive-only `review` checks those controller bounds alongside the unchanged original
1–2 second attempt timeout, absolute/monotonic F0 expiry and fixed 250 ms quiet-review window. A
relevant claim, malformed/provenance-invalid packet, cancellation, interface change or clock/deadline
failure releases both channels permanently. Quiet review, `close` and Drop send nothing.

The returned handle borrows the controller's frozen announcement, preventing another mutable
controller call until the handle is dropped. Quiet completion leaves the controller terminal;
its reported state describes the completed attempt, not continued handle validity or idle monitoring.
Closing/failing/dropping the handle never creates another retry. Idle expired handles still require
review, close or Drop to release descriptors. These remain adjacent checks, not real-time preemption.

Explicit `--with-controller-retained` selects isolated network tests only. This adds no product CLI,
startup listener, announcement/defense/withdrawal lifecycle, publication permit, node proof, pairing
or Workspace grant. Independent controllers still do not share a process-wide rate limit.

## F1k explicit one-round probe command

`cyanrex-discovery probe-lan` makes the existing `probe_once` adapter explicitly callable from the
low-privilege command. It does not call the retry controller or retain a quiet handle. Old
`browse-lan` arguments and snapshot schema remain unchanged. Global `--help` now covers all five
modes within 512 bytes. Each requires an explicit invocation.

The new mode requires exactly **23 arguments**, in this fixed order. This is a template, not a
ready-to-run command: review your exact non-root identity/groups and interface, and supply a fresh
nonsecret original F0 declaration as `REVIEWED_F0_JSON`. Do not run it unchanged or through sudo.

```bash
engine/target/debug/cyanrex-discovery probe-lan \
  --uid 1000 --gid 1000 --groups 27,1000 \
  --interface enp3s0 --address 192.168.1.10 --timeout-ms 2000 \
  --instance node-one --host host-one --port 4433 --ttl 60 \
  --advertisement "$REVIEWED_F0_JSON"
```

This explicit argument is not an environment default or a file/stdin input. Only its F0 JSON value
may occupy **4,096 bytes**; all other arguments stay at **2,048 bytes**, with **16,384 total**. The
parser reads at most one excess argument and rejects non-UTF-8, missing/extra/reordered flags and
aliases. Declaration data is nonsecret and may be visible in the local process argument list: never
put credentials or private Task content there. Diagnostics never reflect that declaration or labels.

The original non-root process gate and before-runtime check precede declaration preparation and
network work. `prepare_at(now)` uses strict original-byte F0 decoding and the existing announcement
profile: canonical labels, TTL 1–120, exactly one RFC1918 IPv4 hint equal to `--address:--port`,
fresh supplied issued/expiry values, and the complete TXT budget. It does not create or refresh a
claim, key or timestamp. Timeout is **1,000–2,000 ms**, counting the existing attempt setup/schedule;
prefer two seconds. Interface/MTU, entropy, exclusive unicast port, timing and ingress checks remain
the existing adapter's responsibility. Setup/output backpressure is not a whole-command hard deadline.

Success buffers one JSON document plus newline, at most **512 bytes**, with `schema_version: 1`,
`kind: "unverified_lan_probe_observation"`, `observation_only: true`, `verified: false`,
`name_ownership_verified: false`, `publication_permitted: false` and `announcement_sent: false`.
`observation` is only `no_conflict_observed`, `existing_response` or `competing_probe`. All three
completed observations exit **0**; that means the diagnostic completed, not that a name is available.
No raw input/packet, peer identity, reusable lease or guaranteed three-send count is returned.

Malformed/expired preparation is **64**, unsafe process **77**, clock/probe/output failure **74**,
unsupported platform **69**. Failures emit no observation; consumers still need complete JSON and
exit 0 because output interruption may truncate stdout. The calling thread is rechecked after the
probe and before output; no worker/child/signal handler, retry, rename, fourth probe, announcement,
goodbye, publication permit, pairing or grant is installed. Independent invocations share no history.

Only `scripts/test-federation-mdns-netns.sh --with-probe-cli` selects the ignored real CLI fixture.
It requires the same pre-existing subordinate-ID mapping as the old CLI fixture, even when selected
without `--with-cli`; that old selector still selects only its original tests. Missing prerequisites
fail instead of editing accounts, relaxing the process gate or falling back to the host LAN.

## F1l pure initial-announcement schedule

`MdnsAnnouncement::initial_schedule(initial_wall, timeout)` prepares a borrowing
`MdnsAnnouncementSchedule<'_>` from the original frozen declaration and caller-supplied `Duration`
values. Construction is pure: no clock, interface, socket, probe observation or retained handle is
read or accepted. The fixed **2–5 second inclusive** timeout is a project planning budget, not an RFC rule or
promise of completion. A shorter remaining F0 lease may validly construct a plan that later expires.

The plan freezes the declaration's original whole-second F0 expiry and preserves the initial wall
sample's fractional part: its monotonic lease is exactly `expiry - initial_wall`. Separate wall and
elapsed watermarks reject either clock moving backwards. Every `step(elapsed, wall, cancelled)`
and `record_completion(elapsed, wall, cancelled)` checks cancellation, clock watermarks, absolute
F0 expiry, frozen monotonic lease and timeout, including the step that would return `Complete`.
These supplied samples do not monitor idle time or preempt work between calls.

`AnnouncementStep` is only `Wait(Duration)`, `Prepare { ordinal: 1 | 2 }` or `Complete`. The first
eligible step requests preparation of ordinal 1. Its caller must explicitly report completion;
the second due time is that reported completion plus **one second**. Late calls never schedule
catch-up or periodic announcements. `Wait` is capped by the minimum remaining time to the next due
step, timeout, monotonic F0 lease and wall-clock F0 expiry. The spacing follows the initial pair in
[RFC 6762 §8.3](https://www.rfc-editor.org/rfc/rfc6762.html#section-8.3), without implementing its sender.

`Prepare` contains no bytes, TTL or sending authority. A caller-reported completion is not a send
receipt or proof that any peer received a packet. Calling `step` while preparation is pending,
completion without a pending preparation, repeated completion or any validation error closes the
plan permanently. After two reported completions, `step` can return `Complete` once; later calls
return `Closed`. `close()` is idempotent local state closure, with no I/O or goodbye.

The schedule's elapsed origin is new and independent of the probe/controller origins. A future
composition must preserve the retained **250 ms**, attempt **1–2 second** and controller **30-second**
bounds; constructing this plan cannot reset or extend them. Actual sending, continued query handling,
[conflict resolution](https://www.rfc-editor.org/rfc/rfc6762.html#section-9) and
[withdrawal](https://www.rfc-editor.org/rfc/rfc6762.html#section-10.1) need a separately reviewed
lifecycle. No CLI, application startup, source version, identity or permission changes in this slice.

## F1m pure response-conflict observation

`MdnsAnnouncement::observe_response_conflict(bytes)` is a pure, clock-free comparison against the
original frozen records. `ResponseConflictObservation` is only `NoConflictingRecord` or
`ConflictingRecord`. This is separate from `observe_probe_packet`: the old probe observer still
reports an identical relevant response as `ExistingResponse`. That conservative probe observation
cannot be substituted for announcement-phase conflict comparison. Identical RDATA is not a conflict;
different RDATA for a protected unique record is, following
[RFC 6762 §6.6](https://www.rfc-editor.org/rfc/rfc6762.html#section-6.6) and
[§9](https://www.rfc-editor.org/rfc/rfc6762.html#section-9).

Only these three frozen IN tuples are compared, in any resource-record section:

| Protected owner/type | RDATA equality |
|---|---|
| Frozen host / A | Exactly four address bytes |
| Frozen instance / SRV | The first six priority/weight/port bytes, then the decoded target name with ASCII case folding |
| Frozen instance / TXT | Exact original bytes, including string-length bytes; no case folding, sorting or F0 decoding |

SRV priority, weight and port accept every `u16` value; candidate-admission restrictions, including
nonzero-port policy, are not receive-side syntax rules. SRV targets can use valid name compression
within the complete packet, as described by [RFC 6762 §18.14](https://www.rfc-editor.org/rfc/rfc6762.html#section-18.14).
Owner and target names retain the existing ASCII/no-control profile, not the broader general mDNS
character handling in [§16](https://www.rfc-editor.org/rfc/rfc6762.html#section-16). TXT is opaque data;
both zero-length TXT RDATA and `[0]` are accepted on reception and differ from the frozen nonempty
TXT. Reception does not apply the local F0 application profile; see
[RFC 6763 §6.1](https://www.rfc-editor.org/rfc/rfc6763.html#section-6.1) and
[§6.5](https://www.rfc-editor.org/rfc/rfc6763.html#section-6.5).

The complete framing is bounded to **4,096 bytes / 8 questions / 64 resource records**. Every IN
A, PTR, TXT and SRV record receives basic RDATA syntax validation, including unrelated owners and
records after an observed difference. Errors take precedence: there is no early conflict return
that could hide a later malformed record. Other types, including CNAME, AAAA and NSEC, retain
bounded opaque RDATA; non-IN records do not receive IN-specific RDATA rules. Identical duplicates
are harmless, while any differing protected record is conflicting. TTL and cache-flush bits are
excluded from equality; a differing TTL-zero record is still conflicting.

This observer applies the receive-side header rules in
[RFC 6762 §18](https://www.rfc-editor.org/rfc/rfc6762.html#section-18): ID and AA/TC/RD/RA/Z/AD/CD
are ignored, with QR 1, OPCODE 0 and RCODE 0 required. Queries, nonzero opcode or nonzero rcode
return an error, never `NoConflictingRecord`. Ignoring TC does not admit truncated data: all declared
records and the final byte boundary must still be complete. These rules do not change old probe
header acceptance or mount this observer into an existing receiver.

`NoConflictingRecord` means only that this packet contained no differing member of those three
tuples. It establishes no name availability, identity, previous send, ownership or permission. Cross-type CNAME
conflicts and opaque-type semantics are not detected. Low-TTL rescue, known-answer suppression,
query responses, probe tiebreaking, automatic renaming and retained continuous listening remain
separate. Actual sending, conflict resolution and withdrawal still need their own reviewed lifecycle.
This pure entry stays separate from I/O, CLI, application startup and the F1l schedule; no version changes.

## F1n pure direct-query plan

`MdnsAnnouncement::plan_query(bytes, source_port, multicast_destination, now)` plans against the
original four frozen records without clocks or I/O. `MdnsQueryPlan` is either
`Multicast { requested, suppressed }` or `RequiresContext(MdnsQueryContext)`. Both record sets are
`MdnsQueryRecordSet`, with public boolean `ptr`, `srv`, `txt` and `a` fields. They contain no TTL,
packet bytes, delivery result, ownership proof or sending permission. Source port and destination
are caller declarations, not verified ingress provenance; source port zero is `InvalidConfig`.

The complete packet retains **4,096-byte / 8-question / 64-record** framing. This query profile
requires QR 0, OPCODE 0 and RCODE 0; ID and AA/RD/RA/Z/AD/CD are ignored under
[RFC 6762 §18](https://www.rfc-editor.org/rfc/rfc6762.html#section-18). TC requests context, never
permission to omit declared bytes. Original F0 freshness and all basic IN A/PTR/TXT/SRV validation
are checked before either context reporting or selection, including unrelated owners and later
records. Unknown types and non-IN RDATA remain bounded opaque data; OPT class fields are not decoded.
An Answer-section IN record of one of those four types with its cache-flush high bit set is an
error in this strict query profile, following [§10.2](https://www.rfc-editor.org/rfc/rfc6762.html#section-10.2).
That rule does not change F1m's response comparison, which still ignores cache-flush in equality.

Any one of these context flags diverts the **whole packet**, even for an unrelated QU question or
Authority record; no partial multicast selection is returned:

| `MdnsQueryContext` field | Meaning |
|---|---|
| `truncated` | TC is set |
| `unicast_question` | Any question has the QU high bit |
| `authority_records` | Any record appears in the Authority section |
| `legacy_port` | The declared source port is not 5353 |
| `direct_unicast` | `multicast_destination` is false |
| `no_questions` | The question section is empty |

These branches require handling beyond one multicast QM packet: see
[RFC 6762 §5.4](https://www.rfc-editor.org/rfc/rfc6762.html#section-5.4),
[§5.5](https://www.rfc-editor.org/rfc/rfc6762.html#section-5.5),
[§6.7](https://www.rfc-editor.org/rfc/rfc6762.html#section-6.7) and
[§7.2](https://www.rfc-editor.org/rfc/rfc6762.html#section-7.2). Returning flags does not implement
unicast routing, legacy replies, probe defense or multipacket known-answer collection.

Without context flags, exact decoded owner/type questions with class IN or ANY select direct
records; qtype ANY selects every matching frozen type, per
[RFC 6762 §6.5](https://www.rfc-editor.org/rfc/rfc6762.html#section-6.5). Repeated questions only set
the same booleans. A service PTR question selects PTR alone; an instance ANY question selects SRV
and TXT, and a host ANY question selects A. PTR does not automatically select SRV/TXT/A additionals;
the additional-record behavior in [RFC 6763 §12](https://www.rfc-editor.org/rfc/rfc6763.html#section-12)
remains separate.

Known-answer suppression uses only equal IN Answer records for the same frozen tuple, following
[RFC 6762 §7.1](https://www.rfc-editor.org/rfc/rfc6762.html#section-7.1). PTR compares its decoded
target to the frozen instance; A/SRV/TXT retain the equality rules above. At this supplied sample,
`local_ttl = min(original_requested_ttl, F0_expiry - now)`; `now` must be at least the original
preparation time and strictly before F0 expiry. A matching answer suppresses its record only when
`2 * u64(known_ttl) >= local_ttl`, so odd local TTLs require the half threshold rounded up. Several
low-TTL duplicates cannot add together; any one equal answer above threshold suffices. Authority
and Additional records never supply suppression. The final `suppressed` set is intersected with
`requested`, so it can contain only requested records.

Empty `requested` means no direct match; nonempty `requested == suppressed` means every selected
direct record passed this suppression test. Neither means that a complete responder needs no
response. NSEC negatives, low-TTL rescue, additionals, rate control, QU routing, multipacket caching
and probe defense are not implemented here. This stateless call records no cross-call clock
watermark and does not keep its snapshot valid after return.

Private `records.rs` shares only basic IN syntax and equality for the four frozen tuples. F1m still
treats differences in only its three unique tuples as conflicts; differing shared PTR data is not
a conflict. Old probe, CLI, wire, retained and schedule behavior stays unchanged. This adds no
receiver, sender, startup path, dependency or version change.

## F1o pure query-response preparation

`MdnsAnnouncement::prepare_query_response(bytes, source_port, multicast_destination, now)` performs
one fresh private analysis of the original query. It does not accept a publicly constructible
`MdnsQueryPlan` as authority to encode. Framing, header, F0 freshness, known IN syntax, strict query
cache-flush rules and whole-packet context checks remain the F1n rules and precede every successful
outcome. Source port and destination remain unverified caller declarations. The same supplied `now`
determines the local TTL and original F0 expiry bound for both analysis and encoding.

`MdnsQueryResponse` has four outcomes:

| Outcome | Meaning |
|---|---|
| `NoMatchingQuestion` | No direct frozen record was requested |
| `AllDirectAnswersSuppressed` | Direct records were requested, but all passed known-answer suppression |
| `RequiresContext(MdnsQueryContext)` | At least one F1n context flag requires processing outside this profile |
| `Packet(Vec<u8>)` | One complete bounded response was prepared from frozen local records |

Let `D` be directly requested records and `K` all four frozen records with an equal known answer
whose TTL satisfies `2 * u64(known_ttl) >= local_ttl`. Unlike F1n's public `suppressed` projection,
this private `K` retains qualifying records even when not directly requested. Direct Answers are
`A = D - K`. Empty `D` returns `NoMatchingQuestion`; empty `A` returns
`AllDirectAnswersSuppressed`. Neither branch creates an Additional-only packet.

Only direct Answers that survive suppression generate dependencies:

| Surviving direct Answer | Dependencies |
|---|---|
| PTR | SRV, TXT and A |
| SRV | A |
| TXT or A | None |

The Additional set is `dependencies - K - A`: known answers suppress additionals too, and an
Answer is not duplicated as an Additional. This dependency/suppression formula is the policy of
this slice, drawing on [RFC 6763 §12](https://www.rfc-editor.org/rfc/rfc6763.html#section-12) and
[RFC 6762 §7.1](https://www.rfc-editor.org/rfc/rfc6762.html#section-7.1). It does not turn a
suppressed PTR into a reason to encode its dependencies alone.

Each section uses fixed PTR, SRV, TXT, A order. The header has ID 0, flags `0x8400`, zero questions
and Authority records, and Answer/Additional counts matching the selected sets. PTR uses IN with
cache-flush clear; SRV/TXT/A use `0x8001` in either section. Every owner, RDATA and TTL comes from
the frozen local declaration and current bounded TTL; no input RDATA is copied into the response.
This is a prepared multicast projection under
[RFC 6762 §6](https://www.rfc-editor.org/rfc/rfc6762.html#section-6) and
[§10.2](https://www.rfc-editor.org/rfc/rfc6762.html#section-10.2), not a transmission. Each unique
RRSet currently has one local member; future multi-member RRSets require review of complete-set
and cache-flush constraints. The complete encoded packet is bounded to **4,096 bytes**, but can
still exceed an actual interface MTU.

`NoMatchingQuestion` and `AllDirectAnswersSuppressed` are limited direct-answer outcomes, not proof
that a complete responder needs no response. Prepared bytes likewise supply no source provenance,
name ownership, sending permission, send timing or rate control. QU/legacy handling, probe defense,
live I/O and a responder lifecycle remain separate. The old CLI, probe and schedule paths do not
call this entry; no application startup, dependency or version changes are added.

## F1p response lifetime

**0.7.8.** Call `MdnsAnnouncement::response_lifetime(initial_wall)` to prepare several
responses against one frozen local declaration. Each instance starts at elapsed zero.
Supply a fresh monotonic elapsed duration and Unix wall time to each `prepare` call.
At each step the effective time is the later of the wall sample and the previous effective
time plus the elapsed increment. A forward wall jump spends the lease immediately.
A stalled wall clock cannot return that time to the budget.

- Closing is local and idempotent. Cancellation, either clock moving backwards, overflow
  or reaching the original expiry ends this instance permanently. Later calls return `Closed`.
- A malformed query still consumes its time sample. The next request can proceed if the
  lifetime remains valid. F1o uses the same effective whole second for the record TTL and
  known-answer suppression. The existing one-shot API still accepts independent samples.
- The caller supplies the clocks. Identical samples cannot detect real time passing.
  The lifetime creates no timer, sends no packets and grants no node identity or workspace access.

Run `cargo test --locked --manifest-path engine/Cargo.toml --test federation_mdns_query_response_tdd lifetime::`
for the offline cases.

## F1q announcement and withdrawal

**0.7.8.** `MdnsAnnouncement::publication_plan(initial_wall, startup_timeout)` coordinates announcements, query replies, conflict checks and withdrawal for one frozen declaration. Every operation on the resulting `MdnsPublicationPlan` takes total elapsed time since construction, current Unix time and cancellation status. All operations share the F1p effective clock and original declaration expiry.

| Operation | Behavior |
|---|---|
| `poll` | Returns the first announcement with ordinal 1. Report completion for each announcement before polling again. The next poll may return a bounded wait. |
| `record_completion` | Records caller progress. The second announcement is due at least one second after the first completion. After both completions, polling returns `Ready` without more announcements. |
| `prepare_query` | Returns `None` until the first completion. Then F1o processes the raw question, preserving known-answer suppression and any request for additional context. |
| `observe_response` | Checks the complete response with F1m. A conflicting unique record stops both announcements and replies, even with completion pending. Identical records and shared PTR differences do not stop the plan. |
| `withdraw` | Ends a live plan. After at least one reported completion it prepares a single matching goodbye with zero TTL. Before then it returns `None`. |

Both announcements must complete within the two-to-five-second startup budget. After that the original declaration expiry still applies. Invalid call order, cancellation, clock rollback, expiry and `close()` permanently stop this instance without a goodbye. Malformed input consumes a clock sample and allows the next operation. Previously returned bytes cannot be recalled.

The plan reads no clock, opens no port and accepts no probe result as permission to publish. Completion records local progress without proving ownership or delivery. An isolated test peer relays real questions and responses. The receiver still checks source and compatibility and produces only an unverified candidate. See the [testing guide](testing-guide.md).

## F1r short LAN announcement

Use `cyanrex-discovery announce-lan` to make one node visible for a short interval on a selected private IPv4 link. Another device can run `browse-lan` during that interval. The command advertises an existing endpoint. It neither starts the service at that endpoint nor checks its reachability. The browser can remove the candidate when it receives the withdrawal.

This Linux template requires all 25 arguments in order. Use your actual non-root identity, groups and interface. Supply a fresh, **nonsecret** F0 declaration with exactly one matching direct address. Both the process arguments and the link can expose the declaration. Keep credentials, invitation secrets and Task data out of it.

```bash
engine/target/debug/cyanrex-discovery announce-lan \
  --uid 1000 --gid 1000 --groups 27,1000 \
  --interface enp3s0 --address 192.168.1.10 --timeout-ms 2000 \
  --instance node-one --host host-one --port 4433 --ttl 30 \
  --advertisement "$REVIEWED_F0_JSON" --duration-seconds 10
```

The probe timeout is 1,000–2,000 ms. The announcement lasts 3–30 whole seconds from the first completed announcement. Set TTL to at least that duration and at most 120 seconds. At entry the declaration must have at least the duration plus three seconds left. Allow extra time for command startup.

1. The process checks precede declaration preparation and networking. `announce_once` runs a fresh three-probe attempt and reviews both original sockets. A previous quiet result cannot skip this step. A conflict can terminate the attempt early.
2. The same pinned sockets and receive budgets continue through publication. The five-second startup budget includes probing and both announcements. The second follows the first completion by at least one second. All sends recheck the interface, MTU and time.
3. One matching multicast question can wait for a randomized 20–120 ms delay. The driver rechecks known answers before sending. It leaves at least one second between positive sends and reserves the final second for withdrawal. A three-second run therefore offers only the initial pair. Allow at least four seconds to test query replies. QU, direct unicast and truncated questions receive no answer. A conflicting record or competing proposal stops the run.
4. Normal completion sends one matching zero-TTL goodbye. Cancellation, expiry, clock rollback, interface changes, rejected packets or exhausted budgets stop the run without a recovery send. There is no retry, rename, lease renewal or permanent listener.

Read `outcome` in the single JSON line (at most 512 bytes). Exit 0 can mean `existing_response` or `competing_probe` before publication, `conflict` during publication, or `withdrawn` after local withdrawal. Only the last reports `withdrawal_sent: true` and a reply count. These observations prove neither delivery nor ownership. Pairing and access decisions remain separate.

The [testing guide](testing-guide.md) describes `--with-publication`. The timing rules draw on [RFC 6762 §6](https://www.rfc-editor.org/rfc/rfc6762.html#section-6) and [§8.3](https://www.rfc-editor.org/rfc/rfc6762.html#section-8.3). This restricted profile still needs physical LAN interoperability testing.

## F1s combined presence and discovery

Run `presence-lan` when a node should both announce itself and look for compatible peers on one link. Use `browse-lan` for discovery alone and `announce-lan` for a short announcement alone. Use `probe-lan` for the name check alone or `watch-lan` for live updates. All five commands require explicit invocation.

Use the [F1r template](#f1r-short-lan-announcement) with the same non-root identity checks and public F0 data. Change the command name and choose a duration of **4–120 seconds**. For example, a 60-second run needs a TTL of at least 60 and at least 63 seconds of actual declaration lifetime remaining at entry. Do not put secrets in the command line.

```bash
engine/target/debug/cyanrex-discovery presence-lan \
  --uid 1000 --gid 1000 --groups 27,1000 \
  --interface enp3s0 --address 192.168.1.10 --timeout-ms 2000 \
  --instance node-one --host host-one --port 4433 --ttl 60 \
  --advertisement "$REVIEWED_F0_JSON" --duration-seconds 60
```

The Rust entry point `presence_once` keeps the original probe sockets, receive quotas and declaration deadline. It answers questions throughout the eligible window after the initial pair. It never renews the declaration. Discovery begins at the first announcement and uses the local declaration's own fingerprint, protocol range and capabilities. The same filters as `browse-lan` bind private IPv4 hints to the packet source and service port. Unicast defenses still count for conflicts but cannot add or remove candidates.

While the cache has live entries the node listens for announcements and withdrawals without polling for more. A silent device may therefore be absent from the result. If the cache is empty, a fixed Cyanrex PTR question becomes eligible 1,020–1,120 ms after the second announcement. The next query waits at least one second, then each interval doubles from the previous actual spacing. The run sends at most seven questions and reserves its last second for withdrawal. This limited strategy follows the spacing guidance in [RFC 6762 §5.2](https://www.rfc-editor.org/rfc/rfc6762.html#section-5.2).

Read the single `unverified_lan_presence` JSON line (up to 256 KiB) after the command exits. Only `outcome: "withdrawn"` includes numeric `queries` and `replies` and a `candidates` array in the `browse-lan` format. It contains up to 64 observations still live at local withdrawal. Repeats never extend the original deadlines. A matching sender can withdraw its own entry. An empty array means the snapshot contains no eligible peers. A conflict returns `null` for all three fields, and cancellation or failure emits no snapshot. No result initiates a connection, proves identity or grants access.

The [isolated tests](testing-guide.md) include the combined mode under `--with-publication`.

## F1t live candidate list

To see peers during a run, replace `presence-lan` in the [F1s example](#f1s-combined-presence-and-discovery) with `watch-lan`. Keep the same arguments and order. The same 4–120 second limit, TTL, declaration lifetime, interface and packet limits apply. This mode also announces the local node. Use `browse-lan` for discovery alone.

Read one JSON object per line (NDJSON, at most 256 KiB per line including the newline). Each `unverified_lan_watch` row has `schema_version: 1`, `snapshot_only: true`, `verified: false` and `name_ownership_verified: false`. Use the latest `revision` within this run only. Revisions start at one, and slow readers may miss intermediate states. A blocked output pipe can delay CLI exit while the network worker still finishes on schedule.

| Phase | How to update the view |
|---|---|
| `probing` | Clear the list. Startup can still fail. |
| `active` | Replace the whole list with `candidates` (up to 64 entries). An empty array clears it. A matching withdrawal or expiry removes a candidate even if no new peers arrive. |
| `stopping` | Clear the list immediately. Withdrawal is still pending. |
| `withdrawn` | Clear the list. Only this state has `withdrawal_sent: true`, which confirms a local send. |
| `conflict` | Clear the list. Check `outcome` for `existing_response`, `competing_probe` or `conflict`. |

Outside `active`, `candidates` is null. Only a completed worker can produce a final row. On a broken stream, a missing final row or a nonzero exit, discard any earlier list. No row authorizes connection or registration.

For Rust callers, `PresenceWatch::start` owns one worker. The CLI uses `start_checked` to verify the worker before network access. Read `snapshot()` or call `wait_for_change(revision, timeout)` for up to one second per call. An unchanged revision means no update. Terminal states return immediately.

- `request_stop()` before publication cancels the run. After publication it stops new announcements, queries and replies. The worker keeps checking for conflicts and waits at least one second after the last positive send before attempting a single withdrawal. Repeated calls never extend the deadline.
- `cancel()` cancels without scheduling a withdrawal. Dropping the handle cancels and joins. Neither can recall an in-flight packet. A conflict or failure suppresses a pending withdrawal.
- `join()` waits for the result. Only `PresenceOutcome::Withdrawn` includes the historical final list. The live list is empty after stopping or termination. No command renews the declaration, restarts the worker or installs a service.

## F1u Linux desktop panel

The standalone panel can stay open between runs. Opening it leaves LAN discovery off. Each confirmed run **announces this node** and lists compatible peers. For discovery alone, use [`browse-lan`](#f1c-explicit-discovery-command).

Use a Linux desktop with GTK 4 and GJS. From the repository root, build the discovery worker and the two pairing tools, then open the panel. Replace the example IDs with your exact non-root UID, GID and supplementary groups, sorted numerically without duplicates. Use `none` only for an empty group list.

```bash
cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-lan-worker --bin cyanrex-node --bin cyanrex-pair
gjs -m desktop/lan/main.mjs --uid 1000 --gid 1000 --groups 27,1000
```

The panel uses `engine/target/debug/cyanrex-lan-worker` in this checkout for discovery and looks for the pairing tools alongside it.

Use the language menu at the top right to switch between English, Simplified Chinese, Traditional Chinese, Spanish, Japanese and Korean. The choice lasts for this window. Each new window follows the [system language preferences](localization.md#linux-desktop-panel). Switching languages keeps form entries, nearby nodes and the current pairing step in place. The approval timer keeps running.

For [desktop pairing](federation-node-identity.md#f2g-desktop-pairing-and-key-management), open **Pairing & keys** on each machine first. Prepare the local identity and pairing registry. Return to discovery and enter the interface, instance, host label and duration (4–120 seconds).

**0.8.2 desktop form.** Choose how to prepare the [F0 declaration](#f0-contract). Use only public information. Other devices on this link and local observers of the worker arguments can see the announcement.

- **Local identity** is the default. Enter your authority's nonzero lowercase UUID, the selected interface's private IPv4 address and port (for example, `10.23.0.1:4433`, ports 1024–65535), and the protocol agreed with the other operator (1–65535, initially 3). The authority UUID is independent of the node fingerprint. Each review uses the loaded public fingerprint, one protocol version and empty capability lists. Reload the identity if it changed outside the panel.
- **Paste custom JSON** keeps the original input path, including protocol ranges and capabilities. It needs no loaded key for discovery. Paste a current declaration with one direct private IPv4 endpoint. The panel preserves the original bytes and never updates its fingerprint or timestamps. Switching modes keeps the two drafts separate for this window.

1. Select **Review announcement**. Check the interface, names, endpoint, duration, authority, protocol and full fingerprint. Review is local. The worker uses the selected duration as TTL and a two-second probe timeout.
2. The local form allows up to 60 seconds for review. Its declaration expires after that window plus the selected duration and a three-second start margin. Editing, visiting **Pairing & keys** or timing out clears approval. Review again to create a new declaration. Both input paths require at least the duration plus three seconds of remaining validity at start.
3. Check **Allow this announcement**, then select **Start discovery** to launch one worker. This approval applies to one run. It checks the process identity and original declaration before network access. The [live list](#f1t-live-candidate-list) contains unverified claims. Select **Pair** for a new fingerprint or **Review** to inspect a [local match](federation-node-identity.md#recognize-nearby-fingerprints). Selection alone makes no connection and grants no trust.
4. Select **Stop discovery** to clear the list and request withdrawal. The panel closes the discovery worker's stdin pipe. Only EOF requests a stop, and any data is an error. Wait for this worker to exit before starting another run. A pairing already in progress runs independently. Cancel it separately in **Pairing & keys**.

The panel confirms a local withdrawal only after a matching final row, complete output and a successful process exit. A conflict, failure or missing confirmation leaves withdrawal unconfirmed. Nothing retries, renews the declaration, installs a daemon or exposes a control API. Every new run needs a fresh review and confirmation.

## Delivery stages

| Stage | Scope | State |
|---|---|---|
| F0 | Bounded announcements, compatibility and policy-filtered unverified hints | Pure preparation module; not mounted |
| F1 | Opt-in LAN mDNS/DNS-SD adapter, bounded candidate cache, expiry and interface controls | F1a–F1o shipped in 0.6.8 and F1p/F1q in 0.7.8. Version 0.7.9 includes F1r–F1u with timed announcements, discovery, live updates and a Linux desktop panel. Physical LAN interoperability and persistent background service management remain open |
| F2 | Persistent node key, challenge proof, explicit invitation/approval, revocation and replay defense | F2a in 0.7.0 adds local keys and `cyanrex-node`. In 0.8.0, F2b rejects replayed responses, F2c binds proofs to one TLS 1.3 connection and F2d verifies both approvals for that round. F2e saves local pairings, requires renewed approval after key rotation and supports offline revocation. F2f adds `cyanrex-pair` for loopback and LAN use. In 0.8.1, F2g brings LAN pairing and local key management to the desktop. Rotation and revocation do not propagate automatically. |
| F3 | Native direct connection and traversal, explicitly configured self-hosted encrypted relay fallback | Planned; no transport dependency selected |
| F4 | Narrow cross-authority workspace grants and separately verified resource commands | Planned; current same-authority rejection remains |
| F5 | Multiple-node/offline/relay failure acceptance, Android/browser bridging and operational controls | Planned; no decentralized deployment acceptance |

LAN discovery is local-link discovery, not authentication; see [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html#section-21).
Cross-network direct connection cannot be guaranteed: [STUN alone is not a traversal solution](https://www.rfc-editor.org/rfc/rfc8489.html),
and some networks require an intermediate relay ([TURN](https://www.rfc-editor.org/rfc/rfc8656.html)).
F0/F1a remain pure; F1b is the restricted one-query profile above, not full mDNS or a traversal implementation.

The transport target is LAN first, cross-network direct when possible, then operator-configured
replaceable relays. No unique official directory, account service or relay is required by the design.
Unavailable paths must remain visibly offline. Encryption must reach the proven peer, not just the
relay; connection metadata can still be visible. Automatic UPnP/PCP/NAT-PMP port mapping, gateway
changes and public listeners are not implicit consent. Browser/Android connectivity needs its own
adapter and certificate acceptance, not an assumption that native UDP APIs are available.

## Validation and unchanged boundaries

`engine/tests/federation_discovery_tdd.rs` and its child modules cover strict wire decoding, version
and capability negotiation, lease boundaries, self claims, address classes, opt-ins and static errors.
`engine/tests/federation_lan_tdd.rs` covers source/cache/time/admission behavior;
`engine/tests/federation_lan_txt_tdd.rs` covers one-record framing and TXT → F0 → cache composition.
`scripts/tests/federationDiscovery.test.mjs` recursively guards the pure/unmounted source boundary
and paired documentation. These tests do not perform live discovery, network punching or authentication.
The separate `federation_mdns_*_tdd` targets cover the adapter and opt-in isolated UDP boundary;
the default run ignores the explicitly guarded network fixtures rather than touching the host LAN.

The **2026-11-13 Unreleased F1b scoped run** passed **49** adapter default cases (13 private units
and 36 integration cases), **105** selected existing F0/F1a/collaboration cases, and separately all
**7** real UDP cases in two isolated network namespaces. The common/format gate passed **884**
script checks plus its tooling and formatting checks. A failing goodbye-budget regression was added
before correcting its terminal error classification; rejection was not relaxed. These counts are
not a full backend/frontend/SDK gate or remote CI result; no physical LAN, pairing or traversal was
exercised. The runner and cleanup boundaries are documented in the [testing guide](testing-guide.md).

The **2026-11-13 Unreleased F1c scoped run** passed **40** new default CLI cases and **161** selected
existing discovery/process/collaboration cases (**201** total). Explicit namespace acceptance passed
**6** new CLI cases alongside the original **7** UDP cases; the zero-argument runner separately
repassed those same 7, not additional coverage. The common/format gate passed **885** script checks
plus tooling and formatting. Initial real CLI failures occurred before querying because of the
fixture's identity mapping; only that mapping was corrected, not the product process gate. Broken
help/diagnostic pipes also received failing regressions before the fixed-exit-code correction.
This is scoped local evidence, not a full backend/frontend/SDK gate, physical LAN or new remote CI result.

The **2026-11-13 Unreleased F1d scoped run** passed **30** new pure Rust cases (27 integration,
3 private writer units), with **201** selected existing cases: **231** total, no failures or ignored
cases. The existing **13** isolated discovery/CLI network cases also passed again; they did not
send F1d packets or establish announcement acceptance. The common/format gate passed **886** script
checks plus tooling/formatting. Missing-API/source guards first failed, and the packet writer's exact
budget tests failed before implementation. No full backend/frontend/SDK gate or new remote CI result
is claimed for this slice; announcement sending, name-conflict lifecycle and independent interop remain open.

The **2026-11-13 Unreleased F1e scoped run** passed **46** new pure Rust cases (44 probe integration,
2 private framing units) plus **231** selected existing cases: **277** total, no failures/ignored cases
or warnings. The old **13** isolated discovery/CLI cases regressed successfully after the decoder
extraction; no new probe or QU unicast was sent. The common/format gate passed **887** script checks
plus tooling/formatting. Missing-API/source guards first failed. Initial redundant QU/flush fields
produced two dead-code warnings; storing raw class values removed them without lint suppression.
This is not a full backend/frontend/SDK gate, new remote CI result, live probing or availability proof.

The **2026-11-13 Unreleased F1f scoped run** passed the new private destination/provenance unit
with the preceding **277** selected Rust cases: **278** total, no failures/ignored cases or warnings.
All **10** new real unicast cases passed alongside the original **13** discovery/CLI cases in
fresh disconnected namespaces (**23** distinct cases). The non-CLI `--with-unicast` selection also
passed the overlapping 17, and the unchanged zero-argument selection repassed the same original 7;
these reruns are not additional coverage. The default new target separately confirmed **10 ignored**
and no network execution. Missing-API, metadata and source-guard regressions failed before product
implementation; the common/format gate passed **888** script checks plus tooling/formatting.
No host LAN, application database, product probe, new remote CI or deployment was exercised.

The **2026-11-13 Unreleased F1g scoped run** passed **69** new private Rust cases (26 schedule,
32 limits, 9 classification/precision/preflight and 2 MTU/poll), plus the preceding **278** selected
cases: **347** total, no failures/ignored cases or warnings. **13** new real probe cases and the
original **23** discovery/CLI/unicast cases passed in fresh disconnected namespaces (**36** distinct
cases); `--with-probe` without CLI separately repassed the overlapping 20. The new target's default
run confirmed **13 ignored**, with no network execution. The common/format gate passed **889** script
checks plus tooling/formatting. Missing API, schedule/limits, sub-millisecond and interrupted-poll
regressions failed before their implementation. Review caught interrupted polling being treated as
an empty drain; the correction is hard failure, not retry or assertion relaxation. An initial new
source-guard regex was corrected for multiline formatting; the preceding eight guards stayed unchanged.
This is not full backend/frontend/SDK, physical-LAN, complete mDNS, announcement, pairing, deployment
or new remote CI acceptance. Test peers used only synthetic claims; no application database was used.

The **2026-11-13 Unreleased F1h scoped run** passed **58** new private Rust cases (37 retry gate,
14 fixed lifetime, 5 controller preflight and 2 internal guard ordering), alongside the preceding
**347** cases: **405** total, no failures/ignored cases or warnings. All **8** new controller network
cases and the original **36** passed together in fresh disconnected namespaces (**44** distinct);
`--with-controller` without CLI repassed the overlapping 15. Ordinary controller cases were
capability-free; only the separately guarded interface-rename case used owned-netns NET_ADMIN,
then the parent restored the original name before the unchanged address-removal cases. The new
target's default run confirmed **8 ignored**, no network. The common/format gate passed **890**
script checks plus tooling/formatting, all ten source guards and seven runner argument checks.
Missing API, gate/lifetime and cross-attempt active-guard regressions failed before implementation.
Review identified that entry/return checks alone missed original-lease expiry during a later attempt;
the private active-I/O guard now preserves that bound, without retrying or relaxing assertions.
This is per-object cooldown acceptance, not a full backend/frontend/SDK gate, process-wide rate
limiter, retained-I/O announcement lifecycle, physical LAN, pairing, deployment or new remote CI.

The **2026-11-13 Unreleased F1i scoped run** passed **38** new private Rust cases (15 review window,
16 original-bound handoff, 4 retained-entry preflight and 3 closed-handle/classification), plus the
preceding **405**: **443** total, no failures/ignored cases or warnings. All **11** new retained cases
and the original **44** passed together in fresh disconnected namespaces (**55** distinct);
`--with-retained` without CLI repassed the overlapping 18. Ten ordinary retained cases were
capability-free; one owned-netns NET_ADMIN rename case required closure and exact-name restoration
before original mutation cases. Queue occupancy, same socket inodes across reviews, exact traffic
counters and complete FD/port release were checked. The new target's default run confirmed **11
ignored**, no network. Common/format passed **891** script checks plus tooling/formatting; all eleven
source guards and eight runner argument checks passed. Missing-entry, window and original-bound
handoff regressions failed before implementation; the window Red/Green was tool output, not a saved
log. Review added a fresh final validity check after even an empty drain. A new source-guard regex
was corrected for multiline formatting; the previous ten stayed unchanged. This is short-lived
unannounced continuity, not controller handoff, publication, full backend/frontend/SDK, physical LAN,
authentication, deployment or new remote CI acceptance. No application database or host LAN was used.

The **2026-11-13 Unreleased F1j scoped run** passed **16** new pure cases (14 original-controller
review-bound/active-guard checks and two retained-entry checks), alongside **453** preceding selected
Rust cases: **469** total, no failures, ignored cases or warnings. All **10** new controller-retained
network cases and the preceding **55** passed in fresh disconnected namespaces (**65** distinct).
The new selector alone separately repassed the overlapping **17**; this is not additional coverage.
Nine new ordinary cases were capability-free; the separate owned-netns NET_ADMIN rename case
required closure and exact-name restoration before the old mutation cases. The new target's default
run confirmed **10 ignored**, no network. Common/format passed **893** script checks plus tooling and
formatting. Missing API/bounds and missing active-guard-helper regressions failed before implementation;
the guard extraction retains original pre/body/post ordering. Source guards now explicitly permit only
the new handoff and retain old-entry/no-startup/no-sender checks. Independent read-only review found no
blocking issue. This is not full backend/frontend/SDK, publication, physical LAN, node authentication,
pairing, traversal, deployment or remote CI acceptance. No application database or host LAN was used.

The **2026-11-13 Unreleased F1k scoped run** passed **24** new default Rust cases (15 pure arguments/
preparation, two output projections and seven no-host-network command cases), plus **469** preceding
selected cases: **493** total, no failures, ignored cases or warnings. All **10** new real probe-CLI
cases and the preceding **65** passed together in fresh disconnected namespaces (**75** distinct).
The new selector alone separately passed the overlapping **17**; this is not extra coverage.
All new CLI cases used the nested non-root, capability-free process; its target's default run
confirmed **10 ignored**, no network. Common/format passed **894** script checks plus tooling and
formatting. Missing modules and old-command dispatch tests failed before implementation; the latter
failed with the actual old 64 result where the gated probe required 77, not a fixture bypass.
Old browse argument/output files and the previous retained-controller core stayed unchanged.
The seven-selector runner passed 128 selection combinations and nine invalid/duplicate argument checks;
independent read-only review found no blocking issue. This is not full backend/frontend/SDK, physical
LAN, generic mDNS interop, publication, pairing, traversal, deployment or remote CI acceptance.

The **2026-11-13 Unreleased F1l scoped run** passed **43** new pure schedule cases plus the
preceding **493** selected Rust cases: **536** total, no failures, ignored cases or warnings.
Common/format passed **895** script checks plus tooling and Rust formatting; the focused source/
architecture selection passed **20** overlapping guards. Missing API and source-guard regressions
failed before implementation. The first combined guard run found only unsynchronized generated
course copies; synchronization and the unchanged assertion made it green. Independent read-only
review found no blocking issue. Ten prior F1k CLI/test/runner fingerprints remained identical.
No real-network suite was rerun in this pure slice; prior dated network acceptance is unchanged.
This is not a full backend/frontend/SDK gate, an announcement sender, physical-LAN interoperability,
pairing, traversal, deployment or remote CI acceptance. No application database or host LAN was used.

The **2026-11-13 Unreleased F1m scoped run** passed **63** new pure response-comparison cases plus
the preceding **536** selected Rust cases: **599** total, no failures, ignored cases or warnings.
Common/format passed **896** script checks plus tooling and Rust formatting; the focused **21**
source/architecture guards are overlapping coverage. Missing API tests failed first, followed by
three actual receive-compatibility failures for ID, ignored header bits and zero-length TXT; all
then passed without changing the old probe rules. Independent read-only review found no blocking
issue. Ten prior F1k CLI/test/runner and three F1l schedule/test fingerprints remained identical.
No real-network suite was rerun in this pure slice, and prior dated network acceptance is unchanged.
These results are not a full backend/frontend/SDK gate, live conflict-resolution/announcement
lifecycle, general DNS validation, physical-LAN interoperability, pairing, traversal, deployment
or remote CI acceptance. No application database or host LAN was used.

The **2026-11-13 Unreleased F1n scoped run** passed **59** new pure query-selection cases plus
the preceding **599** selected Rust cases: **658** total, no failures, ignored cases or warnings.
Common/format passed **897** script checks plus tooling and Rust formatting; the focused **22**
source/architecture guards are overlapping coverage. Missing API tests failed before implementation.
The original **63** F1m cases also passed after private RDATA extraction; its guard now follows the
explicit shared validator instead of requiring decoding to stay in the old file. Independent read-only
review found no blocking issue. Sixteen prior CLI/runner, schedule and conflict-test fingerprints
remained unchanged. No real-network suite was rerun or prior dated network acceptance promoted.
These results are not a full backend/frontend/SDK gate, an actual query responder, known-answer
sequence collector, physical-LAN interoperability, pairing, traversal, deployment or remote CI
acceptance. No application database or host LAN was used.

The **2026-11-13 Unreleased F1o scoped run** passed **62** new pure response-preparation cases
plus the preceding **658** selected Rust cases: **720** total, no failures, ignored cases or warnings.
One new case checks all **256** direct/known masks; independent byte fixtures preserve old
announcement, probe and goodbye layouts. Common/format passed **898** script checks plus tooling
and Rust formatting; the focused **23** source/architecture guards overlap that coverage. Three
initial missing-API cases failed before implementation. Independent review found no product
blocker; a same-instance cross-call time regression was strengthened and passed. The F1n guard
now follows the private analysis owner while preserving complete validation and public projection.
No real-network suite was rerun. This is not the full backend/frontend/SDK gate, actual response
delivery, live MTU validation, a complete responder, pairing, traversal, deployment or remote CI
acceptance. No application database or host LAN was used; version, commits and tags are unchanged.

The [architecture map](architecture-map.md), [platform network](platform-network.md) and
[security guide](security.md) retain the current host and authorization boundaries. F0 adds no route,
listener, configuration flag, schema, permission, migration, runtime dependency or deployed service;
the same limits apply to F1a. F1b, including an explicit F1c invocation, still opens only its requested
multicast socket; F1f's separate exact-local receiver requires an explicit library call. Existing
host routes, authentication, storage, dependencies and application startup remain unchanged;
F1g/F1h/F1i and F1j's explicit library calls add no caller authority or product startup integration.
