import { useCallback } from "react";

import {
  ROOM_FUNCTION_LABELS,
  ROOM_FUNCTION_TEMPERATURES,
} from "../../lib/constants";
import { formatArea, formatDecimals } from "../../lib/formatNumber";
import { useProjectStore } from "../../store/projectStore";
import type { Room, RoomFunction } from "../../types";
import { EditableCell } from "./EditableCell";
import { EditableSelect } from "./EditableSelect";
import { Isso53RoomFunctionCell } from "./Isso53RoomFunctionCell";

interface RoomHeaderRowProps {
  room: Room;
  onUpdate: (partial: Partial<Room>) => void;
  onRemove: () => void;
  ventOpen?: boolean;
  onToggleVent?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

/**
 * Renders room-level cells (name, function, theta_i, floor_area, height).
 * Does NOT render a full <tr> — returns cell fragments to be composed by parent.
 */
export function RoomHeaderCells({
  room,
  onUpdate,
  onRemove,
  ventOpen,
  onToggleVent,
  collapsed,
  onToggleCollapse,
}: RoomHeaderRowProps) {
  const norm = useProjectStore((s) => s.norm);
  const thetaI =
    room.custom_temperature ?? ROOM_FUNCTION_TEMPERATURES[room.function] ?? 20;

  const handleFunctionChange = useCallback(
    (v: string) => {
      const fn = v as RoomFunction;
      onUpdate({
        function: fn,
        custom_temperature: null,
      });
    },
    [onUpdate],
  );

  const handleThetaChange = useCallback(
    (v: string) => {
      const num = Number(v);
      const defaultTemp = ROOM_FUNCTION_TEMPERATURES[room.function] ?? 20;
      onUpdate({
        custom_temperature: num === defaultTemp ? null : num,
      });
    },
    [onUpdate, room.function],
  );

  return (
    <>
      <td className="border-r border-[var(--oaec-border-subtle)] px-2 py-1 font-medium">
        <div className="flex items-center justify-between gap-1">
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="shrink-0 rounded p-0.5 text-on-surface-muted hover:text-on-surface"
              title={collapsed ? "Grensvlakken tonen" : "Grensvlakken verbergen"}
            >
              <svg
                className={`h-3.5 w-3.5 transition-transform ${collapsed ? "" : "rotate-90"}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          )}
          <EditableCell
            of={room.id}
            value={room.name}
            onChange={(v) => onUpdate({ name: v })}
            placeholder="Vertreknaam..."
          />
          <div className="flex shrink-0 items-center gap-0.5">
            {onToggleVent && (
              <button
                onClick={onToggleVent}
                className={`rounded p-0.5 ${ventOpen ? "text-blue-400 bg-blue-600/15" : "text-on-surface-muted hover:text-on-surface"}`}
                title="Ventilatie-instellingen"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2" />
                </svg>
              </button>
            )}
            <button
              onClick={onRemove}
              className="shrink-0 rounded p-0.5 text-on-surface-muted hover:bg-red-600/15 hover:text-red-400"
              title="Verwijder vertrek"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>
        </div>
      </td>
      <td className="border-r border-[var(--oaec-border-subtle)] px-2 py-1">
        {norm === "isso53" ? (
          <Isso53RoomFunctionCell roomId={room.id} />
        ) : (
          <EditableSelect
            value={room.function}
            onChange={handleFunctionChange}
            options={ROOM_FUNCTION_LABELS}
          />
        )}
      </td>
      <td className="border-r border-[var(--oaec-border-subtle)] px-2 py-1 text-right">
        <EditableCell
          of={room.id}
          value={thetaI}
          onChange={handleThetaChange}
          type="number"
          unit={"°C"}
          displayFormatter={formatDecimals}
        />
      </td>
      <td className="border-r border-[var(--oaec-border-subtle)] px-2 py-1 text-right">
        <EditableCell
          of={room.id}
          min={0}
          value={room.floor_area}
          onChange={(v) => onUpdate({ floor_area: Number(v) || 0 })}
          type="number"
          unit="m²"
          displayFormatter={formatArea}
        />
      </td>
      <td className="border-r border-[var(--oaec-border-subtle)] px-2 py-1 text-right">
        <EditableCell
          of={room.id}
          min={0}
          value={room.height ?? 2.6}
          onChange={(v) => onUpdate({ height: Number(v) || 2.6 })}
          type="number"
          unit="m"
          displayFormatter={formatDecimals}
        />
      </td>
    </>
  );
}
