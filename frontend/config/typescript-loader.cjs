// Shared by the isolated editor build and the diagnostics browser fixture.
const ts = require("typescript");

module.exports = function transpile(source) {
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    fileName: this.resourcePath,
  }).outputText;
};
