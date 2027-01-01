import { registerHooks } from "node:module";

const sourceRoot = new URL("../../src/", import.meta.url).href;

// Resolve the bundler's relative TypeScript imports only while loading the test subjects.
export async function withFeatureImports(load) {
  const resolver = registerHooks({ resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(sourceRoot) && /\/src\/(features\/(tasks|ebpf|files|personal|learning|lese)|domainPacks)\//.test(context.parentURL)
      && /^\.{1,2}\/(?:\.{2}\/)*\w+(?:\/\w+)*$/.test(specifier)) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  } });
  try { return await load(); }
  finally { resolver.deregister(); }
}
