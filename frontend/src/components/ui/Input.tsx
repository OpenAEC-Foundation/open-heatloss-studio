import { useDecimalInput } from "../../hooks/useInput";
import { type ChangeEvent, type InputHTMLAttributes, forwardRef } from "react";
import { Field } from "../../openaec-kit/Field";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  integer?: boolean;
  allowEmpty?: boolean;
  label?: string;
  unit?: string;
  error?: string;
}

/**
 * Standaard tekst/numerieke invoerveld met optioneel label en unit-suffix.
 *
 * Voor `type="number"` schakelt deze component intern over op een
 * `<input type="text" inputMode="decimal">` met draft-state. Reden:
 * native `<input type="number">` met nl-NL locale + Chrome blokkeert
 * tussentijdse tekens als `.` of `,`. Bij een controlled component met
 * `value={number}` levert dat een verspringende cursor op — concreet
 * symptoom: "50.2" tikken werd "5.02".
 *
 * Het werkende patroon spiegelt `EditableCell.tsx`:
 *   - draft-state houdt de tekst-representatie vast tijdens typen
 *   - commit gebeurt op blur (en Enter), niet op elk keystroke
 *   - beide decimale separatoren (`,` en `.`) zijn geldig
 *   - lege string blijft leeg zodat null-detection bij callers werkt
 *
 * De externe API blijft identiek: callers krijgen `onChange(e)` met
 * `e.target.value` als string (bij commit) en de oorspronkelijke
 * `value`-prop blijft een number.
 */

/**
 * Strip binaire float-representatieruis uit een waarde vóór weergave.
 *
 * `238.2` opgeteld in IEEE-754 wordt `238.20000000000002`; `String(...)`
 * lekt die ruis naar het veld. `toPrecision(12)` rondt op 12 significante
 * cijfers — ruim genoeg om legitieme decimalen (U-waarden `0.153`, etc.)
 * intact te laten, maar genoeg om de ~15e-cijfer ruis weg te poetsen.
 * `Number(...)` haalt vervolgens trailing zeros weg (`238.200000000000`
 * → `238.2`). Niet-numerieke of niet-eindige input gaat ongewijzigd door.
 */
function stripFloatNoise(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return value == null ? "" : String(value);
  }
  return String(Number(value.toPrecision(12)));
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      integer,
      allowEmpty,
      label,
      unit,
      error,
      id,
      className = "",
      type,
      value,
      onChange,
      onBlur,
      onKeyDown,
      ...props
    },
    ref,
  ) => {
    // Schaal de right-padding mee met unit-lengte zodat lange eenheden
    // zoals "dm³/(s·m²)" niet door de ingevulde waarde heen vallen.
    const unitPad = unit ? (unit.length <= 4 ? "pr-12" : unit.length <= 8 ? "pr-20" : "pr-28") : "";

    const isNumeric = type === "number";

    const numeric = useDecimalInput(id, value == null ? "" : stripFloatNoise(value), text => {
      const target = { value: text };
      onChange?.({ target, currentTarget: target } as ChangeEvent<HTMLInputElement>);
    }, { min: props.min, max: props.max, integer, allowEmpty });

    if (!isNumeric) {
      return (
        <div className="flex flex-col gap-1">
          {label && (
            <label htmlFor={id} className="text-xs font-medium text-on-surface-secondary">
              {label}
            </label>
          )}
          <div className="relative">
            <Field
              id={id}
              type={type}
              value={String(value ?? "")}
              parse={String}
              onSend={(text) => onChange?.({ target: { value: text } } as ChangeEvent<HTMLInputElement>)}
              onKeyDown={onKeyDown}
              className={`w-full rounded-md border-[1.5px] bg-[var(--oaec-bg-input)] px-3 py-2 text-sm text-on-surface
                transition-colors placeholder:text-on-surface-muted
                focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20
                disabled:opacity-50 disabled:cursor-not-allowed
                ${unitPad}
                ${error ? "border-red-400" : "border-[var(--oaec-border)]"}
                ${className}`}
              {...props}
            />
            {unit && <span className="input-unit">{unit}</span>}
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-1">
        {label && (
          <label htmlFor={id} className="text-xs font-medium text-on-surface-secondary">
            {label}
          </label>
        )}
        <div className="relative">
          <input
            ref={ref}
            id={id}
            type="text"
            inputMode="decimal"
            {...numeric}
            onBlur={e => { numeric.onBlur(); onBlur?.(e); }}
            onKeyDown={e => { numeric.onKeyDown(e); onKeyDown?.(e); }}
            className={`w-full rounded-md border-[1.5px] bg-[var(--oaec-bg-input)] px-3 py-2 text-sm text-on-surface
              transition-colors placeholder:text-on-surface-muted
              focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20
              disabled:opacity-50 disabled:cursor-not-allowed
              ${unitPad}
              ${error ? "border-red-400" : "border-[var(--oaec-border)]"}
              font-mono text-right
              ${className}`}
            {...props}
          />
          {unit && <span className="input-unit">{unit}</span>}
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    );
  },
);

Input.displayName = "Input";
