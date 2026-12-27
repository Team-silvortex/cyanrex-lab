// The entry point supplies the host's generated text format. Panels only see
// checked copies and never have to resolve the host-specific asset path.
export function textCopies({ decodeTextHandoff, MAX_HANDOFF_BYTES }) {
  async function readFile(file) {
    if (!file || file.size < 1 || file.size > MAX_HANDOFF_BYTES) throw new Error("invalid");
    const data = await file.arrayBuffer();
    if (data.byteLength !== file.size) throw new Error("invalid");
    const raw = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(data);
    await decodeTextHandoff(raw);
    return JSON.parse(raw);
  }

  async function verify(data,item) {
    const { format,version,revision,filename,language,text,checksum } = data;
    if (Object.keys(data).length !== 7 || version !== 1 || format !== "cyanrex.text-handoff"
      || item.revision !== revision || item.filename !== filename
      || new TextEncoder().encode(text).length !== item.bytes) throw new Error("invalid");
    const canonical = JSON.stringify({format,version,revision,filename,language,text,checksum});
    await decodeTextHandoff(canonical);
    return canonical;
  }

  return Object.freeze({ readFile, verify });
}
