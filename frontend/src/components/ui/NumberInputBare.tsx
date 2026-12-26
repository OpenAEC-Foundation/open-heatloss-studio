/**
 * Naakte numerieke invoer zonder label/unit-wrapper — bedoeld voor plekken
 * waar `<Input>` te zwaar is (tabel-rijen, compacte forms).
 *
 * Hetzelfde decimaal-commit-patroon als `Input` voor `type="number"` en
 * `EditableCell`: text-input + inputMode=decimal + draft-state + commit op
 * blur/Enter, accepteert zowel `,` als `.` als decimaalseparator.
 *
 * Voorkomt de "5.02"-bug van native `<input type="number">` op nl-NL Chrome
 * (waar `.` mid-typing tot een lege intermediate value leidt en de cursor
 * naar de decimaalplek springt).
 */
import { useDecimalInput } from "../../hooks/useInput";
import type { InputHTMLAttributes } from "react";

interface NumberInputBareProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  of: string;
  value: number | string | null | undefined;
  /** Wordt aangeroepen op blur/Enter met de genormaliseerde string-waarde
   *  ("." als decimaalseparator). Empty string betekent leeg veld. */
  onCommit: (value: string) => void;
}

export function NumberInputBare({
  of,
  value,
  onCommit,
  onBlur,
  onKeyDown,
  ...rest
}: NumberInputBareProps) {
  const numeric = useDecimalInput(of, String(value ?? ""), onCommit, { allowEmpty: true, min: rest.min, max: rest.max });
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      {...numeric}
      onBlur={e => { numeric.onBlur(); onBlur?.(e); }}
      onKeyDown={e => { numeric.onKeyDown(e); onKeyDown?.(e); }}
    />
  );
}
