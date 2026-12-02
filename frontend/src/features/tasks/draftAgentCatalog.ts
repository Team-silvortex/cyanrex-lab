import { defineRegisteredTask, type SemanticDescriptionV2, type SemanticReportSegment } from "@leselang/bridge";

function field(phase: string, control: string, name: string): SemanticReportSegment[] {
  return [{ kind: "field", name: phase }, { kind: "match", field: "identifier", value: control }, { kind: "field", name }];
}
const after = (control: string, name = "value") => ({ kind: "path" as const, path: field("objects_after", control, name) });
const title = { kind: "input", name: "title" } as const;

export const draftAgentCatalog: SemanticDescriptionV2 = {
  version: 2,
  operations: [
    { operation: "gui.find", summary: "Locate a registered draft control.", effect: "read", completion: "value" },
    { operation: "gui.observe", summary: "Observe a draft control.", effect: "read", completion: "value" },
    { operation: "gui.set_text", summary: "Change the local draft title.", effect: "write", completion: "submission" },
    { operation: "gui.click", summary: "Append one blank text item.", effect: "write", completion: "submission" },
  ],
  tasks: [defineRegisteredTask({
    id: "prepare_draft", summary: "Set the draft title and append one blank text item. Check the rendered page and the draft model.",
    inputs: [{ name: "title", scalar_type: "string" }], execution: "named_text", failure: { kind: "string", value: "" },
    steps: [
      { kind: "set_control_text", control: "title", binding: "edited", text: title },
      { kind: "click_control", control: "add_text", binding: "added" },
    ],
    result: { kind: "field", binding: "edited", name: "value" },
    verification: {
      kind: "javascript_task_run", max_fuel: 10000, require_verified: false,
      result: { kind: "observed", scalar_type: "string", path: field("objects_after", "model_title", "value") },
      predicates: [
        { id: "page_title", left: after("title"), relation: { kind: "equal" }, right: title },
        { id: "model_title", left: after("model_title"), relation: { kind: "equal" }, right: title },
        { id: "appended_once", left: { kind: "path", path: field("objects_before", "add_text", "clicks") },
          relation: { kind: "increased_by", amount: 1 }, right: after("add_text", "clicks") },
        { id: "same_items", left: after("add_text"), relation: { kind: "equal" }, right: after("model_items") },
      ],
    },
  })],
};
