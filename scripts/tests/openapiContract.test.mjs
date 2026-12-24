import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  compareOperationSets,
  composeTeachingRoutes,
  extractEngineAccess,
  extractEngineOperations,
  extractSdkOperations,
  openApiOperations,
} from "../openapi-contract.mjs";

test("the teaching host and independent workspace test every original operation and access tier", async () => {
  const load = path => readFile(new URL("../../engine/" + path, import.meta.url), "utf8");
  const before = JSON.parse(await load("tests/fixtures/teaching-routes.json"));
  assert.equal(before.length, 27);
  const expected = Object.fromEntries(before.map(([method, path, tier]) => [method + " " + path, tier]));
  assert.equal(Object.keys(expected).length, before.length);
  const routes = await load("src/application/ebpf_teaching.rs");
  assert.deepEqual(extractEngineOperations(routes), Object.keys(expected).sort());
  assert.deepEqual(extractEngineAccess(routes), expected);
});

test("teaching mounts contribute exactly once inside the host's guarded router tiers", () => {
  const tiers = ["authenticated_routes", "staff_routes", "admin_routes"];
  const mount = name => '.merge(ebpf_teaching::' + name + '())';
  const host = tiers.map(name => 'fn ' + name + '() -> Router { Router::new()' + mount(name)
    + '.layer(middleware::from_fn_with_state(state, routes::auth::'
    + (name === "authenticated_routes" ? "auth_and_csrf_guard" : "teacher_or_admin_and_csrf_guard")
    + ')) }').join("\n");
  const pack = tiers.map((name, index) => 'pub(super) fn ' + name + '() -> Router { Router::new()'
    + '.route("/material/' + index + '", get(read).post(write)) }').join("\n");
  const combined = composeTeachingRoutes(host, pack);
  assert.equal(extractEngineOperations(combined).length, 6);
  assert.deepEqual(extractEngineAccess(combined), Object.fromEntries(tiers.flatMap((tier, index) =>
    ["GET", "POST"].map(method => [method + " /material/" + index, tier.replace("_routes", "")]))));
  for (const bad of [
    host.replace(mount(tiers[0]), ""),
    host.replace(mount(tiers[0]), mount(tiers[0]).repeat(2)),
    host.replace(mount(tiers[1]), mount(tiers[2])),
    host.replace("auth_and_csrf_guard", "csrf_guard"),
    host.replace("auth_and_csrf_guard", "auth_and_csrf_guard_other"),
    host.replace("auth_and_csrf_guard", "csrf_guard /* routes::auth::auth_and_csrf_guard */"),
    host.replace(mount(tiers[0]), "// " + mount(tiers[0]) + "\n"),
    host.replace(mount(tiers[1]), "/*" + mount(tiers[1]) + "*/"),
    host.replace("auth_and_csrf_guard", "csrf_guard))\n.layer(middleware::from_fn_with_state(state, routes::auth::auth_and_csrf_guard"),
    host.replace(mount(tiers[0]), "").replace(")) }", "))" + mount(tiers[0]) + " }"),
  ]) assert.throws(() => composeTeachingRoutes(bad, pack));
  assert.deepEqual(extractEngineAccess(composeTeachingRoutes(host, pack.replace("Router::new()",
    'Router::new()\n// .route("/removed", get(read))\n'))), extractEngineAccess(combined));
  assert.throws(() => composeTeachingRoutes(host, pack.replace("authenticated_routes()", "missing()")));
  assert.throws(() => composeTeachingRoutes(host, pack + '\nfn unused() -> Router { Router::new().route("/other", get(read)) }'));
});

test("extractEngineOperations handles chained Axum methods and multiline routes", () => {
  const source = `
    Router::new()
      .route("/health", get(routes::health::health))
      .route(
        "/settings/events",
        get(routes::settings::get_event_settings)
          .post(routes::settings::update_event_settings),
      );
  `;

  assert.deepEqual(extractEngineOperations(source), [
    "GET /health",
    "GET /settings/events",
    "POST /settings/events",
  ]);
});

test("extractEngineAccess follows the Axum router trust tiers", () => {
  const source = `
    fn public_routes() -> Router<Arc<AppState>> {
      Router::new().route("/health", get(routes::health::health))
    }
    fn authenticated_routes(state: Arc<AppState>) -> Router<Arc<AppState>> {
      Router::new().route("/events", get(routes::events::list_events))
    }
    fn admin_routes(state: Arc<AppState>) -> Router<Arc<AppState>> {
      Router::new().route("/command", post(routes::command::dispatch_command))
    }
    fn runner_agent_routes() -> Router<Arc<AppState>> {
      Router::new()
        .route("/runner/agent/register", post(routes::runner_agent::register))
        .route("/runner/agent/heartbeat", post(routes::runner_agent::heartbeat))
    }
  `;

  assert.deepEqual(extractEngineAccess(source), {
    "GET /events": "authenticated",
    "GET /health": "public",
    "POST /command": "admin",
    "POST /runner/agent/heartbeat": "runner-agent-signed",
    "POST /runner/agent/register": "runner-agent-bootstrap",
  });
});

test("extractSdkOperations recognizes generic requests, downloads, and WebSockets", () => {
  const source = `
    this.get<{ status: string }>("/health", undefined, options)
    this.post<ApiMessage>("/events/delete", undefined, options)
    this.download("/events/export", query, options)
    this.websocketUrl("/ws/events")
  `;

  assert.deepEqual(extractSdkOperations(source), [
    "GET /events/export",
    "GET /health",
    "GET /ws/events",
    "POST /events/delete",
  ]);
});

test("OpenAPI operation extraction and comparison report exact drift", () => {
  const document = {
    paths: {
      "/health": { get: { operationId: "getHealth", responses: { 200: {} } } },
      "/command": { post: { operationId: "dispatchCommand", responses: { 200: {} } } },
    },
  };

  assert.deepEqual(openApiOperations(document), ["GET /health", "POST /command"]);
  assert.deepEqual(
    compareOperationSets(["GET /health", "POST /command"], ["GET /health", "GET /missing"]),
    { missing: ["POST /command"], extra: ["GET /missing"] },
  );
});
