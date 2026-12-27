// Shared verbatim with the self-contained offline page. No persistence or transport here.
const bytes = value => new TextEncoder().encode(value);
const hex = data => Array.from(new Uint8Array(data), n => n.toString(16).padStart(2, "0")).join("");
const random = length => hex(crypto.getRandomValues(new Uint8Array(length)));
const invalid = () => { throw new Error("credential"); };
const keyFormat = "cyanrex.work-key";
const workId = value => typeof value === "string" && value.length === 64 && !/[^a-f0-9]/.test(value);

function loopback(origin) {
  if (typeof origin!=="string" || !/^https?:\/\/(127\.0\.0\.1|\[::1\]):\d{4,5}$/.test(origin)) return false;
  try {
    const url=new URL(origin);
    return url.origin===origin && Number(url.port)>=1024;
  } catch { return false; }
}

// This template has no private material and cannot change an existing ledger.
export function newGroupConfig(actor,origin) {
  if (!workId(actor) || !loopback(origin)) return invalid();
  return {schema_version:1,origin,authority:crypto.randomUUID(),founder:actor};
}

export function validPhrase(value) {
  return typeof value === "string" && value.length <= 1024 && Array.from(value.trim()).length >= 12
    && !/[\ud800-\udfff]/u.test(value);
}

function unhex(text, length) {
  if (typeof text !== "string" || text.length !== length * 2 || /[^a-f0-9]/.test(text)) return invalid();
  return Uint8Array.from(text.match(/../g), pair => parseInt(pair, 16));
}

async function wrappingKey(phrase, salt) {
  if (!validPhrase(phrase)) return invalid();
  const raw = bytes(phrase);
  try {
    const base = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unhex(salt, 16),
      iterations: 600000 }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
  } finally { raw.fill(0); }
}

function envelope(actor, salt, iv, wrapped) {
  return JSON.stringify({ format: keyFormat, version: 1, actor, salt, iv, wrapped });
}

function parameters(actor, salt, iv) {
  return { name: "AES-GCM", iv: unhex(iv, 12), tagLength: 128,
    additionalData: bytes(JSON.stringify([keyFormat, 1, actor, salt, iv])) };
}

export async function createCredential(phrase) {
  if (!validPhrase(phrase)) return invalid();
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const actor = hex(await crypto.subtle.exportKey("raw", pair.publicKey));
  const salt = random(16), iv = random(12);
  const wrapped = await crypto.subtle.wrapKey("pkcs8", pair.privateKey, await wrappingKey(phrase, salt),
    parameters(actor, salt, iv));
  if (wrapped.byteLength !== 64) return invalid();
  return envelope(actor, salt, iv, hex(wrapped));
}

export async function unlockCredential(raw, phrase) {
  if (typeof raw !== "string" || raw.length > 4096 || !validPhrase(phrase)) return invalid();
  const { actor, salt, iv, wrapped } = JSON.parse(raw);
  if (raw !== envelope(actor, salt, iv, wrapped) || !workId(actor)) return invalid();
  const ciphertext = unhex(wrapped, 64);
  const algorithm = parameters(actor, salt, iv);
  let key = await crypto.subtle.unwrapKey("pkcs8", ciphertext, await wrappingKey(phrase, salt),
    algorithm, "Ed25519", false, ["sign"]);
  const publicKey = await crypto.subtle.importKey("raw", unhex(actor, 32), "Ed25519", false, ["verify"]);
  const check = bytes(JSON.stringify(["cyanrex.work-key.check", 1, actor, random(32)]));
  if (!await crypto.subtle.verify("Ed25519", publicKey, await crypto.subtle.sign("Ed25519", key, check), check)) {
    return invalid();
  }

  const uuid = value => typeof value === "string" && value.length === 36 &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value) && /[1-9a-f]/.test(value);
  return Object.freeze({
    actor,
    close() { key = null; },
    async sign(challenge, payload) {
      const { origin, authority, nonce } = challenge;
      if (!key || Object.keys(challenge).sort().join() !== "actor,authority,nonce,origin,schema_version"
        || challenge.schema_version !== 1 || challenge.actor !== actor || !uuid(nonce) || !uuid(authority)
        || !loopback(origin)
        || typeof payload !== "string" || bytes(payload).length > 2 * 1024 * 1024) return invalid();
      const message = bytes(JSON.stringify(["cyanrex.group", 1, origin, authority, actor, nonce, payload]));
      const signature = hex(await crypto.subtle.sign("Ed25519", key, message));
      if (!key) return invalid();
      return Object.freeze({ actor, nonce, payload, signature });
    },
  });
}
