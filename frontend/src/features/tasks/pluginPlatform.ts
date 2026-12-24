import { invalid, object } from "./payloadJson";

const systems = Object.freeze({
  linux: "Linux", windows: "Windows", macos: "macOS", ios: "iOS / iPadOS", android: "Android", chromeos: "ChromeOS",
});
type System = keyof typeof systems;
export type ClientSystem = System | "unknown";
export type PlatformRules = Readonly<{ supported: readonly System[]; blocked: readonly System[] }>;
type Hints = {
  userAgentData?: { platform?: string };
  platform?: string;
  userAgent?: string;
  maxTouchPoints?: number;
};

function systemList(value: unknown): readonly System[] {
  if (!Array.isArray(value) || value.length > Object.keys(systems).length
    || value.some(os => typeof os !== "string" || !Object.hasOwn(systems, os))
    || new Set(value).size !== value.length) invalid();
  return Object.freeze([...value]);
}

export function parsePlatformRules(value: unknown): PlatformRules {
  const fields = object(value, ["supported", "blocked"], []);
  const supported = systemList(fields.supported), blocked = systemList(fields.blocked);
  if (!supported.length || blocked.some(os => !supported.includes(os))) invalid();
  return Object.freeze({ supported, blocked });
}

function platformNames(list: readonly System[]) {
  return list.map(os => systems[os]).join(", ");
}

/** Show the effective list once. A technically supported but blocked OS must not look available. */
export function platformDetails(rules: PlatformRules | undefined, t: (key: string) => string) {
  if (!rules) return [];
  const allowed = rules.supported.filter(os => !rules.blocked.includes(os));
  const lines: string[] = [];
  if (allowed.length) lines.push(t("compat.supported") + " · " + platformNames(allowed));
  if (rules.blocked.length) lines.push(t("compat.excluded") + " · " + platformNames(rules.blocked));
  return lines;
}

// These are client compatibility hints only. A browser never attests a native execution host.
export function detectPlatform(hints?: Hints | null): ClientSystem {
  try {
    if (!hints) return "unknown";
    const reported = hints.userAgentData?.platform?.trim().toLowerCase() ?? "";
    const platform = hints.platform ?? "", ua = hints.userAgent ?? "";
    const choices = new Set<System>();
    if (reported) {
      const key = reported === "chrome os" ? "chromeos" : reported;
      if (!Object.hasOwn(systems, key)) return "unknown";
      choices.add(key as System);
    }
    if (/\bAndroid\b/i.test(ua) || /^Android\b/i.test(platform)) choices.add("android");
    if (/\bCrOS\b/i.test(ua)) choices.add("chromeos");
    if (/\b(?:iPhone|iPad|iPod)\b/i.test(ua) || /^(?:iPhone|iPad|iPod)/i.test(platform)
      || (platform === "MacIntel" && (hints.maxTouchPoints ?? 0) > 1)) choices.add("ios");
    if (/^Win(?:32|64|dows)/i.test(platform) || /\bWindows NT\b/i.test(ua)) choices.add("windows");
    if (!choices.has("ios") && (/^Mac(?:Intel|PPC|68K|OS)/i.test(platform) || /\bMacintosh\b/i.test(ua))) {
      choices.add("macos");
    }
    if (!choices.has("android") && !choices.has("chromeos")
      && (/^Linux\b/i.test(platform) || /\bLinux\b/i.test(ua))) choices.add("linux");
    return choices.size === 1 ? [...choices][0] : "unknown";
  } catch { return "unknown"; }
}

// Reading navigator itself may be blocked. Do not ask portable plugins for a platform at all.
export function clientPlatform(rules?: PlatformRules): ClientSystem {
  if (!rules) return "unknown";
  try { return detectPlatform(globalThis.navigator); }
  catch { return "unknown"; }
}

export function pluginAvailability(rules?: PlatformRules, os = clientPlatform(rules)) {
  if (!rules) return "portable";
  if (os === "unknown") return "unknown";
  if (rules.blocked.includes(os)) return "blocked";
  return rules.supported.includes(os) ? "available" : "unsupported";
}

export function platformLabel(rules: PlatformRules | undefined, t: (key: string) => string, os = clientPlatform(rules)) {
  const label = t("compat." + pluginAvailability(rules, os));
  return !rules || os === "unknown" ? label : systems[os] + " · " + label;
}

export function isCompatible(rules?: PlatformRules) {
  const status = pluginAvailability(rules);
  return status === "portable" || status === "available";
}
