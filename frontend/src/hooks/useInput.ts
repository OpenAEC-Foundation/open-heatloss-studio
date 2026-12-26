import { useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Field } from "../openaec-kit/draft";
import { useDraft } from "../openaec-kit/useDraft";

const decimal = /^-?\d*([.,]\d*)?$/;
type Bounds = { min?: number | string; above?: number; max?: number | string; integer?: boolean; allowEmpty?: boolean };

export function validDecimal(raw: string, { min, above, max, integer, allowEmpty }: Bounds = {}) {
  if (!raw) return !!allowEmpty;
  const n = Number(raw.replace(",", "."));
  return decimal.test(raw) && Number.isFinite(n) && (!integer || Number.isInteger(n))
    && (min === undefined || n >= Number(min)) && (above === undefined || n > above) && (max === undefined || n <= Number(max));
}

export function useDecimalInput(of: string | undefined, shown: string, commit: Field["commit"], bounds: Bounds) {
  const draft = useDraft({
    of, shown,
    valid: raw => validDecimal(raw, bounds),
    commit: raw => commit(raw.replace(",", ".")),
  });
  return {
    ...draft,
    onChange(e: ChangeEvent<HTMLInputElement>) {
      if (decimal.test(e.target.value)) draft.onChange(e);
    },
  };
}

/** A button or cell becomes an input until blur, Enter or Escape. */
export function useInlineEdit(field: Field & { of: string }) {
  const [editing, setEditing] = useState(false);
  const draft = useDraft(field);
  return {
    editing,
    start(e: MouseEvent) {
      e.stopPropagation();
      setEditing(true);
    },
    input: {
      ...draft,
      autoFocus: true,
      onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
      onBlur() {
        draft.onBlur();
        setEditing(false);
      },
      onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
        draft.onKeyDown(e);
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      },
    },
  };
}

export function useNameEdit(of: string, shown: string, rename: (name: string) => void) {
  return useInlineEdit({ of, shown, valid: text => !!text.trim(), commit: text => rename(text.trim()) });
}
