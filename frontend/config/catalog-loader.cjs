// Evaluate the TypeScript dictionary once with the project's normal module resolution.
// The query bypasses this rule for the source and keeps all locale files as build dependencies.
module.exports = async function compileCatalog() {
  const { catalog } = await this.importModule(this.resourcePath + "?source");
  return "export const catalog = " + JSON.stringify(catalog) + ";";
};
