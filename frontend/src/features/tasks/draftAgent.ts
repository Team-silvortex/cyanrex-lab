import { flushSync } from "react-dom";
import { AgentSession, createRegisteredAgentHost, createRegisteredApplication, createSemanticProvider,
  type ControlState, type RegisteredActionContext } from "@leselang/bridge";
import { createWasmTransport } from "@leselang/bridge/wasm";
import pin from "../../../vendor/lese/pin.json";
import { draftAgentCatalog } from "./draftAgentCatalog";
import { draftAgentTask } from "./draftAgentTask";
import { MAX_TASK_PAYLOAD_ITEMS, type TaskDraft } from "./taskDraft";

export interface DraftAgentControls {
  titleField: { readonly current: HTMLInputElement | null };
  addButton: { readonly current: HTMLButtonElement | null };
  payloadList: { readonly current: HTMLUListElement | null };
  readGrantedDraft(): TaskDraft;
  changeTitle(title: string): boolean;
  addText(): boolean;
}

const display = (title: string, value: string): ControlState =>
  ({ role: "text_field", title, value, enabled: true, editable: false, clicks: 0 });

export async function openDraftAgent(controls: DraftAgentControls, signal: AbortSignal,
  onCommitted: (next: "append" | "verify") => void) {
  signal.throwIfAborted();
  const title = controls.titleField.current, add = controls.addButton.current, list = controls.payloadList.current;
  if (!title || !add || !list) throw new Error("taskDraft.stale");
  const response = await fetch("/lese/registered.wasm", {
    signal, mode: "same-origin", credentials: "omit", redirect: "error", integrity: pin.wasmIntegrity,
  });
  if (!response.ok) throw new Error("lese_module_unavailable");
  const module = await WebAssembly.compile(await response.arrayBuffer());
  signal.throwIfAborted();

  // Pin the immutable model object at submission. Manual changes between
  // Effects invalidate this run even within the same page and generation.
  let expected: TaskDraft | undefined;
  function current() {
    signal.throwIfAborted();
    if (!title?.isConnected || !add?.isConnected || !list?.isConnected) throw new Error("taskDraft.stale");
    const draft = controls.readGrantedDraft();
    if (expected && expected !== draft) throw new Error("taskDraft.stale");
    return draft;
  }
  function commit(context: RegisteredActionContext, edit: () => boolean) {
    context.commit(() => {
      current();
      // The SDK re-observes the target before releasing its revision fence.
      // Include the controlled React DOM update in this synchronous commit.
      flushSync(() => {
        if (!edit()) throw new Error("taskDraft.invalid");
        expected = controls.readGrantedDraft();
      });
    });
  }
  const application = createRegisteredApplication({
    title: {
      read() { current(); return { ...display("Draft title", title.value), enabled: !title.disabled, editable: !title.readOnly }; },
      setText(value, context) {
        commit(context, () => controls.changeTitle(value));
        onCommitted("append");
      },
    },
    add_text: {
      read() {
        current();
        const ids = Array.from(list.querySelectorAll<HTMLElement>("li > [data-payload-id]"), el => el.dataset.payloadId);
        return { role: "button", title: "Add text", value: ids.join(","), enabled: !add.disabled, editable: false, clicks: ids.length };
      },
      click(context) {
        commit(context, controls.addText);
        onCommitted("verify");
      },
    },
    model_title: { read: () => display("Model title", current().title) },
    model_items: { read: () => display("Model text items", current().payload.map(item => item.id).join(",")) },
  });
  const epoch = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");
  const host = createRegisteredAgentHost({
    window: "task-draft", epoch, application, transport: createWasmTransport(module, { semantics: draftAgentCatalog }),
    executionReports: "v1", observations: { before: "objects_before", after: "objects_after" },
  });
  const session = new AgentSession({ host, provider: createSemanticProvider() });
  signal.addEventListener("abort", () => { session.cancel(); host.close(); }, { once: true });
  return {
    async submit(title: string) {
      if (expected) throw new Error("agent_task_pending");
      const draft = current();
      if (draft.payload.length >= MAX_TASK_PAYLOAD_ITEMS) throw new Error("taskDraft.tooMany");
      expected = draft;
      try { return await session.submit("task " + draftAgentTask.id + ":" + title); }
      finally { expected = undefined; }
    },
  };
}

export type DraftAgent = Awaited<ReturnType<typeof openDraftAgent>>;
