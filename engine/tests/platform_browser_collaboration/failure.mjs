// Only fixed labels and bounded source line numbers cross the browser pipe.
// A call in an offline helper should not be attributed to its parent await.
const labels = new Map([
  ["collaboration", ""], ["files", ""], ["fileScale", ""],
  ["library", "-library"], ["localHandoff", "-handoff"], ["personalBrowser", "-profile"],
  ["editions", "-editions"], ["reference", "-reference"],
]);

export function failurePoint(error) {
  const stack = error?.stack;
  if (typeof stack !== "string") return "";
  for (const frame of stack.split("\n")) {
    const source = /^\s+at .*[\\/]([a-zA-Z]+)\.mjs:([1-9]\d{0,3}):\d+\)?\s*$/.exec(frame);
    if (source && labels.has(source[1])) return labels.get(source[1]) + "-" + source[2];
  }
  return "";
}

// The Rust parent kills a failed child on drop. Finish local cleanup before
// sending either outcome. A second failure must not replace the first one.
export async function runToCleanup({ run, stage, cleanup }) {
  let failure = null;
  try { await run(); }
  catch (error) {
    failure = { phase: "failure", stage: stage() + failurePoint(error),
      check: error?.name === "TimeoutError" ? "browser-wait-timeout" : "fixture-assertion" };
  }
  try { await cleanup(); }
  catch { failure ??= { phase: "failure", stage: "cleanup", check: "fixture-assertion" }; }
  return failure;
}
