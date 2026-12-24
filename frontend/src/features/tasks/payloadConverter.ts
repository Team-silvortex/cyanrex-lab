import { invalid, object } from "./payloadJson";
import { isTaskPayloadLanguage } from "./taskPayloadLanguage";

export type DraftContent = { title: string; items: Map<string, string> };
type Slot = Readonly<{ id: string; language?: string; suffix?: string; optional?: boolean }>;
type Output = Readonly<{ id: string; filename: string; optional: boolean; language?: string }>;
type Descriptor = Readonly<{
  id: string; name: string; version: number; maxInputBytes: number;
  titleKey: string; hintKey: string; outputs: readonly Output[];
}>;
type Catalog = Readonly<{
  format: string; version: number; input: string; output: string; outputVersion: number;
  language: string; plugins: readonly Descriptor[];
}>;

/** Only statically imported converters can supply projection logic, language slots or limits. */
export type PayloadConverter = Readonly<{
  id: string; name: string; version: number; maxInputBytes: number; titleKey: string;
  integerFields: readonly string[]; slots: readonly Slot[];
  project: (input: unknown) => DraftContent;
  exchange?: Readonly<{
    filename: `${string}.json`;
    example: (t: (key: string) => string) => string;
    encode: (title: string, items: ReadonlyMap<string, string>) => string;
  }>;
}>;

function checkOutput(output: Output, slot: Slot, filenames: Set<string>): Output {
  object(output, ["id", "filename", "optional"], ["language"]);
  const { filename, language = "plaintext" } = output;
  const suffix = slot.suffix ?? ".txt";
  if (output.id !== slot.id || output.optional !== (slot.optional ?? false)
    || language !== (slot.language ?? "plaintext") || !isTaskPayloadLanguage(language)
    || typeof filename !== "string" || !filename.endsWith(suffix) || filenames.has(filename)) invalid();
  const stem = filename.slice(0, -suffix.length);
  if (stem.length > 64 || !/^[a-z]/.test(stem) || /[^a-z0-9-]/.test(stem)) invalid();
  filenames.add(filename);
  return Object.freeze({ ...output });
}

export function bindPayloadCatalog(manifest: Catalog, converters: readonly PayloadConverter[]) {
  object(manifest, ["format", "version", "input", "output", "outputVersion", "language", "plugins"], []);
  if (manifest.format !== "cyanrex.task-payload-catalog" || manifest.version !== 1
    || manifest.input !== "application/json" || manifest.output !== "cyanrex.task-draft"
    || manifest.outputVersion !== 1 || manifest.language !== "plaintext"
    || !Array.isArray(manifest.plugins) || manifest.plugins.length !== converters.length) invalid();
  const remaining = new Set(converters);
  const ids = new Set<string>(), filenames = new Set<string>();
  return Object.freeze(manifest.plugins.map((plugin: Descriptor) => {
    object(plugin, ["id", "name", "version", "maxInputBytes", "titleKey", "hintKey", "outputs"], []);
    const converter = converters.find(c => c.name === plugin.name && c.version === plugin.version);
    if (!converter || !remaining.delete(converter) || ids.has(plugin.id) || plugin.id !== converter.id
      || plugin.titleKey !== converter.titleKey || plugin.hintKey !== converter.titleKey + "Hint"
      || !Number.isSafeInteger(plugin.maxInputBytes) || plugin.maxInputBytes < 1
      || plugin.maxInputBytes > converter.maxInputBytes || !Array.isArray(plugin.outputs)
      || plugin.outputs.length !== converter.slots.length) invalid();
    ids.add(plugin.id);
    const outputs = Object.freeze(plugin.outputs.map((output, i) => checkOutput(output, converter.slots[i], filenames)));
    const schema = Object.freeze({ ...plugin, outputs });
    const integerFields = Object.freeze([...converter.integerFields]);
    const exchange = converter.exchange && Object.freeze({ ...converter.exchange });
    return Object.freeze({ schema, project: converter.project, integerFields, exchange });
  }));
}
