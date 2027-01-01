import type { CollectionDraft } from "./collection";
import type { Item, Snapshot } from "./snapshot";

// The shelf owns the editable list and selection. Storage owns the last confirmed
// draft, and the controller owns dialogs and work in flight. Neither is copied here.
type ShelfState = {
  title: string;
  titleGeneration: number;
  items: Item[];
  index: number;
  pickerGeneration: number;
  dirty: boolean;
  // One in-memory inverse. Selection and title edits keep it. Replacing or
  // modifying an entry must release any references to the former originals.
  previousOrder?: readonly Item[];
  // Keep a confirmed subset on this open shelf. A browser handoff cannot
  // tell us whether the user saved the file. Never match names or positions.
  exportSelection?: readonly Item[];
};

type Change =
  | { type: "rename"; title: string }
  | { type: "select"; index: number }
  | { type: "add"; items: Item[]; initialTitle: string }
  | { type: "move"; step: -1 | 1 }
  | { type: "organize"; expected: readonly Item[]; ordered: readonly Item[]; index: number; generation: number }
  | { type: "remove"; initialTitle: string }
  | { type: "edit" | "link"; item: Item }
  | { type: "unreadable"; item: Item }
  | { type: "load"; snapshot: Snapshot }
  | { type: "preparing"; selected: Item[] }
  | { type: "prepared"; selected: Item[]; verified: Item[] }
  | { type: "retirePickers" };

export function initialShelf({ initialTitle, saved }: { initialTitle: string; saved?: CollectionDraft }): ShelfState {
  return {
    title: saved?.title ?? initialTitle, titleGeneration: 0,
    items: Array.from(saved?.entries ?? []), index: 0, pickerGeneration: 0, dirty: false,
  };
}

// For a stored shelf, undoing an edit can restore the saved state. A local
// File is transient, while a newly verified fingerprint belongs to the draft.
export function shelfModified({ title, items, dirty }: ShelfState, saved?: CollectionDraft) {
  if (!saved) return dirty;
  return title.trim() !== saved.title || items.length !== saved.entries.length || items.some((item, i) => {
    const prior = saved.entries[i];
    return prior.name !== item.name || prior.bytes !== item.bytes || prior.note !== item.note ||
      prior.cover !== item.cover || prior.chunksSha256 !== item.chunksSha256;
  });
}

export function reduceShelf(state: ShelfState, change: Change): ShelfState {
  if (change.type === "rename") return { ...state, title: change.title, dirty: true };
  // Even a return to the same row, or a replacement at the same index, ends
  // the previous file choice. Only loading another list discards title undo.
  const next = { ...state, pickerGeneration: state.pickerGeneration + 1,
    previousOrder: change.type === "select" ? state.previousOrder : undefined };
  const { items, index, exportSelection } = state;
  function replace(position: number, updated: Item) {
    const previous = items[position];
    const swap = (item: Item) => item === previous ? updated : item;
    return { ...next, items: items.map(swap), index: position, exportSelection: exportSelection?.map(swap) };
  }
  switch (change.type) {
    case "retirePickers": return next;
    case "select": return items[change.index] ? { ...next, index: change.index } : state;
    case "add":
      return { ...next, items: change.items, index: items.length, dirty: true,
        title: items.length ? state.title : change.initialTitle };
    case "move": {
      const position = index + change.step;
      if (!items[position]) return state;
      const moved = items.slice();
      [moved[index], moved[position]] = [moved[position], moved[index]];
      return { ...next, items: moved, index: position, dirty: true };
    }
    case "organize": {
      if (change.expected !== items || change.index !== index || change.generation !== state.pickerGeneration ||
          !Array.isArray(change.ordered) || change.ordered.length !== items.length) return state;
      // Each current object must occur exactly once. Keep our own array so a
      // later change to a preview cannot change the shelf or its selection.
      const remaining = new Set(items);
      const ordered: Item[] = [];
      let changed = false;
      for (let i = 0; i < items.length; i++) {
        const item = change.ordered[i];
        if (!remaining.delete(item)) return state;
        if (item !== items[i]) changed = true;
        ordered.push(item);
      }
      if (!changed) return state;
      return { ...next, items: ordered, index: ordered.indexOf(items[index]), dirty: true,
        previousOrder: change.ordered === state.previousOrder ? undefined : items };
    }
    case "remove": {
      const kept = items.filter((_, i) => i !== index);
      return { ...next, items: kept, index: Math.max(0, Math.min(index, kept.length - 1)),
        exportSelection: kept.length ? exportSelection?.filter(item => item !== items[index]) : undefined,
        title: kept.length ? state.title : change.initialTitle, dirty: !!kept.length };
    }
    case "edit":
    case "link":
      return { ...replace(index, change.item), dirty: state.dirty || change.type === "edit" };
    case "unreadable": {
      const position = items.indexOf(change.item);
      return position < 0 ? state : replace(position, { ...change.item, file: undefined });
    }
    case "load":
      return { ...next, title: change.snapshot.title, titleGeneration: state.titleGeneration + 1,
        items: change.snapshot.entries, index: 0, dirty: false, exportSelection: undefined };
    case "preparing":
      return { ...next, exportSelection: change.selected.length === items.length ? undefined : change.selected };
    case "prepared": {
      // A partial export only verifies the entries included by the author.
      const verified = new Map(change.selected.map((item, i) => [item, change.verified[i]]));
      return { ...next, items: items.map(item => verified.get(item) ?? item), title: state.title.trim(),
        exportSelection: change.selected.length === items.length ? undefined : change.verified };
    }
  }
}
