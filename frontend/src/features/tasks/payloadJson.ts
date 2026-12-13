export function invalid(): never { throw new Error("taskDraft.invalid"); }

type Fields = Record<string, unknown>;
// Supplying an optional-key list closes the record. Extra report metadata stays extensible.
export function object(value: unknown, required: string[] = [], optional?: string[]): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || required.some(key => !Object.hasOwn(value, key))
    || (optional && Object.keys(value).some(key => !required.includes(key) && !optional.includes(key)))) invalid();
  return value as Fields;
}

// Only the named top-level version fields use integer tokens. Other formats may map those names as text.
export function decodePayloadJson(bytes: Uint8Array, integerFields: readonly string[] = []): unknown {
  try {
    if (!(bytes instanceof Uint8Array)) invalid();
    // Keep a leading BOM visible so JSON.parse rejects it, as the Rust reader does.
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const value: unknown = JSON.parse(source);
    checkTokens(source, integerFields);
    return value;
  } catch {
    // Syntax errors can contain excerpts of the original private input.
    return invalid();
  }
}

function checkTokens(source: string, integerFields: readonly string[]): void {
  // JSON.parse checks the grammar but discards duplicate keys and the original number spelling.
  // Scan complete string tokens in that valid grammar, including escaped keys in nested records.
  const tokens = /("(?:[^"\\]|\\.)*")(\s*:\s*)?|[{}\[\]]/g;
  const scopes: Set<string>[] = [];
  let token;
  while ((token = tokens.exec(source))) {
    if (!token[1]) {
      if (token[0] === "}" || token[0] === "]") scopes.pop();
      else {
        if (scopes.length >= 127) invalid();
        scopes.push(new Set());
      }
      continue;
    }
    const text: string = JSON.parse(token[1]);
    if (/[\uD800-\uDFFF]/u.test(text)) invalid();
    if (!token[2]) continue;
    const keys = scopes[scopes.length - 1];
    if (keys.has(text)) invalid();
    keys.add(text);
    if (scopes.length === 1 && integerFields.includes(text)) {
      const literal = /^[1-9][0-9]{0,15}(?=\s*[,}])/.exec(source.slice(tokens.lastIndex));
      if (!literal || !Number.isSafeInteger(Number(literal[0]))) invalid();
    }
  }
}
