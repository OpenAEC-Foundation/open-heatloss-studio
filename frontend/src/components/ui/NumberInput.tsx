import type { InputHTMLAttributes } from "react";
import { Field } from "../../openaec-kit/Field";

interface Props<E extends number | null> extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "min" | "type"> {
  value: number | null | undefined;
  /** What an empty field is, and a number below `min`. */
  empty: E;
  min?: number;
  whole?: boolean;
  /** Give the command. */
  onSend: (value: number | E) => void;
}

/** A field for a number in the project. */
export function NumberInput<E extends number | null>({ value, empty, min, whole, onSend, ...rest }: Props<E>) {
  const parse = (text: string): number | "" => {
    const number = whole ? parseInt(text, 10) : parseFloat(text);
    return Number.isFinite(number) && number >= (min ?? -Infinity) ? number : (empty ?? "");
  };
  return <Field<number | ""> {...rest} type="number" min={min} value={value ?? ""} parse={parse} onSend={(next) => onSend(next === "" ? empty : next)} />;
}
