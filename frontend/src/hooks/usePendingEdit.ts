import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import { getState, subscribe } from "../openaec-kit/session";

const front = () => getState().front;
const pending = new Set<() => void>();

export function commitPendingEdits() {
  for (const apply of [...pending]) apply();
}

/** Only typing creates a draft. Until then the input follows the document,
 * including changes made by an assistant while the field has focus. */
export function useDraftInput(shown: string, commit: (text: string) => void, options: {
  close?: () => void;
  accept?: (raw: string) => boolean;
  parse?: (raw: string) => string | null;
} = {}) {
  const owner = useSyncExternalStore(subscribe, front);
  const [draft, setDraft] = useState<string | null>(null);
  const held = useRef<(() => void) | null>(null);

  function cancel() {
    if (held.current) pending.delete(held.current);
    held.current = null;
  }

  useLayoutEffect(() => {
    setDraft(null);
    // Removing a focused field does not always dispatch blur. The command
    // still belongs to the old document and must never reach a different one.
    return () => { held.current?.(); };
  }, [owner]);

  return {
    value: draft ?? shown,
    onChange(e: ChangeEvent<HTMLInputElement>) {
      const raw = e.target.value;
      if (options.accept && !options.accept(raw)) return;
      cancel();
      setDraft(raw);
      const text = options.parse ? options.parse(raw) : raw;
      if (text === null || text === shown || e.target.validity.badInput) return;
      const apply = () => {
        if (!pending.delete(apply)) return;
        held.current = null;
        if (front() !== owner) return;
        setDraft(null);
        commit(text);
      };
      held.current = apply;
      pending.add(apply);
    },
    onBlur() {
      held.current?.();
      setDraft(null);
      options.close?.();
    },
    onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
      if (e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      if (e.key === "Escape") cancel();
      e.currentTarget.blur();
    },
  };
}

export function useDecimalInput(shown: string, commit: (text: string) => void) {
  return useDraftInput(shown, commit, {
    accept: raw => /^-?\d*([.,]\d*)?$/.test(raw),
    parse: raw => {
      const normalized = raw.replace(",", ".");
      return Number.isFinite(Number(normalized)) ? normalized : null;
    },
  });
}

/** Inline name and U-value editors share focus, selection and keyboard handling. */
export function useInlineEdit(shown: string, commit: (text: string) => void) {
  const [editing, setEditing] = useState(false);
  const input = useDraftInput(shown, commit, { close: () => setEditing(false), parse: raw => raw.trim() || null });
  return {
    editing,
    start(e: MouseEvent) {
      e.stopPropagation();
      setEditing(true);
    },
    input: { ...input, autoFocus: true, onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select() },
  };
}
