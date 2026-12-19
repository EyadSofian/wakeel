import { MAX_WIDGET_POPUPS } from "@wakeel/contracts/browser";
import { createStore, type StoreApi } from "zustand";
import { blankPopup, clampStarters, type PopupDraft, sameWidget, type WidgetDraft } from "./model";

/**
 * The web chat draft (ADR-124 §3). Every edit is a command here, so the list, the editor and the
 * preview stay in step and each command is unit-tested. Nothing saves on its own: popups go live on
 * a real website, so the builder presses Save, and `dirty` drives the marker and the leave guard.
 */
export interface WidgetState {
  saved: WidgetDraft;
  draft: WidgetDraft;
  dirty: boolean;
  canAddPopup: boolean;
  /** The popup open in the editor. */
  selected: number | undefined;
  /** The last popup removed, for Undo. */
  removed: { index: number; popup: PopupDraft } | undefined;
  setField<K extends keyof WidgetDraft>(key: K, value: WidgetDraft[K]): void;
  select(index: number | undefined): void;
  addPopup(): void;
  updatePopup(index: number, patch: Partial<PopupDraft>): void;
  movePopup(index: number, by: -1 | 1): void;
  duplicatePopup(index: number): void;
  removePopup(index: number): void;
  undoRemove(): void;
  addPopups(popups: PopupDraft[]): void;
  replacePopups(popups: PopupDraft[]): void;
  /** After a save or a reload: the server's copy becomes both what is saved and what is edited. */
  reset(saved: WidgetDraft): void;
}

export type WidgetStore = StoreApi<WidgetState>;

export function createWidgetStore(initial: WidgetDraft): WidgetStore {
  return createStore<WidgetState>()((set, get) => {
    const derive = (draft: WidgetDraft, extra: Partial<WidgetState> = {}): Partial<WidgetState> => ({
      draft,
      dirty: !sameWidget(draft, get().saved),
      canAddPopup: (draft.popups?.length ?? 0) < MAX_WIDGET_POPUPS,
      ...extra,
    });
    const popups = () => [...(get().draft.popups ?? [])];
    const withPopups = (list: PopupDraft[], extra: Partial<WidgetState> = {}) =>
      set(derive({ ...get().draft, popups: list.slice(0, MAX_WIDGET_POPUPS) }, extra));

    return {
      saved: initial,
      draft: initial,
      dirty: false,
      canAddPopup: (initial.popups?.length ?? 0) < MAX_WIDGET_POPUPS,
      selected: undefined,
      removed: undefined,
      setField: (key, value) => {
        const next = key === "starters" && Array.isArray(value) ? clampStarters(value as string[]) : value;
        set(derive({ ...get().draft, [key]: next }));
      },
      select: (index) => set({ selected: index }),
      addPopup: () => {
        const list = popups();
        if (list.length >= MAX_WIDGET_POPUPS) return;
        withPopups([...list, blankPopup()], { selected: list.length, removed: undefined });
      },
      updatePopup: (index, patch) => {
        const list = popups();
        const current = list[index];
        if (!current) return;
        list[index] = { ...current, ...patch };
        withPopups(list);
      },
      movePopup: (index, by) => {
        const list = popups();
        const to = index + by;
        const item = list[index];
        if (!item || to < 0 || to >= list.length) return;
        list.splice(index, 1);
        list.splice(to, 0, item);
        const selected = get().selected;
        withPopups(list, { selected: selected === index ? to : selected === to ? index : selected });
      },
      duplicatePopup: (index) => {
        const list = popups();
        const item = list[index];
        if (!item || list.length >= MAX_WIDGET_POPUPS) return;
        list.splice(index + 1, 0, structuredClone(item));
        withPopups(list, { selected: index + 1 });
      },
      removePopup: (index) => {
        const list = popups();
        const [popup] = list.splice(index, 1);
        if (!popup) return;
        const selected = get().selected;
        withPopups(list, {
          removed: { index, popup },
          selected:
            selected === undefined || selected === index ? undefined : selected > index ? selected - 1 : selected,
        });
      },
      undoRemove: () => {
        const removed = get().removed;
        if (!removed) return;
        const list = popups();
        list.splice(Math.min(removed.index, list.length), 0, removed.popup);
        withPopups(list, { removed: undefined, selected: removed.index });
      },
      addPopups: (more) => withPopups([...popups(), ...more], { removed: undefined }),
      replacePopups: (next) => withPopups([...next], { selected: undefined, removed: undefined }),
      reset: (saved) =>
        set({
          saved,
          draft: saved,
          dirty: false,
          selected: undefined,
          removed: undefined,
          canAddPopup: (saved.popups?.length ?? 0) < MAX_WIDGET_POPUPS,
        }),
    };
  });
}
