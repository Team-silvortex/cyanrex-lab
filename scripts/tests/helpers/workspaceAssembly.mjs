import assert from "node:assert/strict";

// These inventories supplement the real nonuniform capacity matrix in
// platform_task_text_publication_host/capacity.rs. Input is comment- and whitespace-free Rust.
function method(source, declaration) {
  const start = source.indexOf(declaration);
  const result = source.indexOf(")->", start);
  const brace = source.indexOf("{", result);
  assert.ok(start >= 0 && result > start && brace > result, declaration);
  let end = brace + 1, depth = 1;
  for (; end < source.length && depth; end++) {
    if (source[end] === "{") depth++;
    else if (source[end] === "}") depth--;
  }
  assert.equal(depth, 0, declaration);
  return source.slice(start, end);
}

const splits = new Map([
  [2, "split_platform_session_connectors"],
  [6, "split_platform_task_replace_connectors"],
  [7, "split_platform_text_publication_connectors"],
  [8, "split_platform_task_text_publication_connectors"],
]);
const connectors = ["Login", "Session", "TaskIndex", "TaskContent", "TaskCreate", "TaskReplace",
  "TextArtifact", "TaskTextArtifact"];

// Check only actual capability boundaries. The 3/4/5-argument HTTP APIs select the six-lane
// profile with defaults. A Session-only host never constructs a workspace.
export function assertStorageSplit(pair, size) {
  assert.ok(splits.has(size));
  const entry = method(pair, "pub(crate)fn" + splits.get(size) + "(");
  const session = method(pair, "fnsession(");
  const parts = [session];
  assert.ok(session.includes("PlatformSessionConnector::from_shared(storage)"));
  if (size >= 6) {
    const base = method(pair, "fnworkspace(");
    assert.ok(base.includes("let(login,lifecycle)=session(Arc::clone(&storage));"));
    assert.ok(base.includes("replace:PlatformTaskReplaceConnector::from_shared(storage)"));
    parts.push(base);
  }
  if (size >= 7) {
    const publication = method(pair, "fnpublication(");
    assert.ok(publication.includes("base:workspace(Arc::clone(&storage))"));
    assert.ok(publication.includes("text:PlatformTextArtifactConnector::from_shared(storage)"));
    parts.push(publication);
  }
  if (size === 8) {
    assert.ok(entry.includes("storage:Arc<PlatformStorageConnector>"));
    assert.ok(entry.includes("publication(Arc::clone(&storage)),PlatformTaskTextArtifactConnector::from_shared(storage)"));
  } else {
    const profile = { 2: "session", 6: "workspace", 7: "publication" }[size];
    assert.ok(entry.includes("storage:PlatformStorageConnector"));
    assert.ok(entry.endsWith("{" + profile + "(Arc::new(storage))}"));
  }
  const chain = [...parts, entry].join("");
  assert.equal(chain.match(/Arc::new\(/g)?.length ?? 0, size === 8 ? 0 : 1);
  assert.equal(chain.match(/Arc::clone\(&storage\)/g)?.length, size - 1);
  assert.deepEqual([...chain.matchAll(/(Platform\w+Connector)::from_shared\((?:Arc::clone\(&storage\)|storage)\)/g)]
    .map(match => match[1]), connectors.slice(0, size).map(name => "Platform" + name + "Connector"));
  assert.equal(chain.match(/::from_shared\(/g)?.length, size);
  assert.doesNotMatch(chain, /inspect_|verify_|\.connect\(|std::(?:env|fs)|\.clone\(|pubfn|\.await|PgPool/);
}

const capacities = ["login", "lifecycle", "index", "content", "create", "replace", "publish", "task_publish"];
const states = ["SessionLogin", "SessionLifecycle", "TaskContentIndex", "TaskContentRead", "TaskCreate", "TaskContentReplace"];
const constructors = new Map([
  [0, "new"], [3, "with_capacities"], [4, "with_content_capacities"], [5, "with_create_capacities"],
  [6, "with_replace_capacities"], [7, "with_text_publication_capacities"], [8, "with_task_text_publication_capacities"],
]);

function constructor(source, size) {
  const entry = method(source, "pubfn" + constructors.get(size) + "(");
  const args = capacities.slice(0, size).map(key => key + "_capacity");
  assert.deepEqual(entry.match(/\(([^)]*)\)/)[1].split(",").filter(Boolean),
    ["storage:PlatformStorageConnector", ...args.map(arg => arg + ":usize")]);
  return { entry, args };
}

export function assertWorkspaceDefaults(source) {
  assert.deepEqual([...source.matchAll(/pubfn(\w+)\(/g)].map(match => match[1]),
    [...constructors.values(), "build_platform_workspace_router"]);
  for (const [size, next] of [[0, 3], [3, 4], [4, 5], [5, 6]]) {
    const { entry, args } = constructor(source, size);
    const forwarded = ["storage", ...args, ...Array(next - size).fill("4")];
    assert.ok(entry.replaceAll(",)", ")").endsWith("{Self::" + constructors.get(next) +
      "(" + forwarded.join(",") + ")}"), constructors.get(size));
  }
}

export function assertWorkspaceProfile(source, size) {
  assert.ok([6, 7, 8].includes(size));
  const { entry, args } = constructor(source, size);
  const list = "[" + args.join(",") + ",]";
  const validated = size === 8 ? method(source, "pub(super)fnwith_shared_publication(") : entry;
  // Only the public eight-lane constructor wraps storage here. Six and seven do
  // so in the host split, and review already owns its shared storage.
  assert.equal(entry.match(/Arc::new\(/g)?.length ?? 0, size === 8 ? 1 : 0);
  assert.doesNotMatch(validated, /Arc::new\(/);
  if (size === 8) {
    assert.ok(entry.includes("Self::with_shared_publication(std::sync::Arc::new(storage)," + list));
    assert.ok(validated.includes("capacities:[usize;8]"));
  } else {
    assert.ok(entry.includes("letcapacities=" + list + ";"));
  }
  const validation = "config::validate(storage.origin(),&capacities)?;";
  const split = splits.get(size) + "(storage)";
  const before = validated.indexOf(validation);
  assert.ok(before >= 0 && validated.indexOf(split) > before);
  assert.doesNotMatch(validated.slice(0, before), /Arc::new|Semaphore::new|::with_capacity\(|split_platform_|::bind_/);
  assert.equal(validated.match(/split_platform_\w+_connectors\(/g)?.length, 1);
  const base = method(source, "fnbind_workspace(").replaceAll(",)", ")");
  assert.ok(base.includes("[" + args.slice(0, 6).join(",") + "]:[usize;6]"));
  assert.equal(base.match(/HttpState::/g)?.length, 6);
  for (const [i, state] of states.entries()) {
    const bind = [1, 2].includes(i) ? "with_platform_connector" : "with_capacity";
    const field = capacities[i];
    assert.ok(base.includes(field + ":" + state + "HttpState::" + bind + "(" + field + "," + args[i] + ")?,"), state);
  }
  assert.ok(base.includes("text:None,task_text:None,"));
  assert.doesNotMatch(base, /ArtifactPublish|Some\(|split_platform_/);
  if (size === 6) {
    assert.ok(entry.includes("Self::bind_workspace(" + split + ",capacities"));
    assert.doesNotMatch(entry, /ublication|ArtifactPublish/);
    return;
  }
  const publication = method(source, "fnbind_publication(");
  assert.ok(publication.includes("let[workspace@..,publish_capacity]=capacities;"));
  assert.ok(publication.includes("Self::bind_workspace(base,workspace)?"));
  assert.ok(publication.includes("state.text=Some(TextArtifactPublishHttpState::with_capacity(text,publish_capacity,)?);"));
  assert.doesNotMatch(publication, /task_text|TaskTextArtifact|split_platform_/);
  if (size === 7) {
    assert.ok(entry.includes("Self::bind_publication(" + split + ",capacities"));
    assert.doesNotMatch(entry, /task_text|TaskTextArtifact/);
    return;
  }
  assert.ok(validated.includes("let[base@..,task_publish_capacity]=capacities;"));
  assert.ok(validated.includes("Self::bind_publication(publication,base)?"));
  assert.ok(validated.includes("state.task_text=Some(TaskTextArtifactPublishHttpState::with_capacity(task_text,task_publish_capacity,)?);"));
}
