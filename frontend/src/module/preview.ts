// What document.preview shows: the rooms, and where their heat goes. One piece of HTML without anything around it.
import type { ProjectResult } from "../types";
import type { Isso53ProjectResult } from "../types/isso53Result";
import { formatInteger } from "../lib/formatNumber";
import { outdated, type HeatlossDocument } from "./document";

const safe = (value: unknown) => String(value ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const watt = (value: number) => safe(formatInteger(value));

interface Row { id: string; theta: number; transmission: number; air: number; heatingUp: number; total: number }

function rows({ result }: HeatlossDocument): Row[] {
  if (!result) return [];
  if ("totalBuildingHeatLoss" in result.summary) {
    return (result as Isso53ProjectResult).rooms.map((r) => ({ id: r.roomId, theta: r.thetaI, transmission: r.phiT, air: r.phiV + r.phiI, heatingUp: r.phiHu, total: r.totalHeatLoss }));
  }
  return (result as ProjectResult).rooms.map((r) => ({ id: r.room_id, theta: r.theta_i, transmission: r.transmission.phi_t, air: r.ventilation.phi_v + r.infiltration.phi_i, heatingUp: r.heating_up.phi_hu, total: r.total_heat_loss }));
}

export function preview(doc: HeatlossDocument): string {
  const { project, result } = doc;
  const found = new Map(rows(doc).map((row) => [row.id, row]));
  const most = Math.max(1, ...[...found.values()].map((r) => r.total));
  const lines = project.rooms.map((room) => {
    const row = found.get(room.id);
    const cells = row
      ? `<td>${safe(row.theta)}</td><td>${watt(row.transmission)}</td><td>${watt(row.air)}</td><td>${watt(row.heatingUp)}</td><td><b>${watt(row.total)}</b></td><td style="width:160px"><div style="height:10px;background:#d97706;width:${Math.max(0, Math.round((row.total / most) * 160))}px"></div></td>`
      : '<td colspan="6">niet berekend</td>';
    return `<tr><td style="text-align:left">${safe(room.name)}</td><td>${safe(room.floor_area)}</td>${cells}</tr>`;
  });
  const summary = result?.summary;
  const total = !summary ? null : "totalBuildingHeatLoss" in summary ? summary.totalBuildingHeatLoss : summary.connection_capacity;
  return `<article style="font:14px sans-serif;background:#fff;color:#222;padding:16px"><h1 style="font-size:20px">${safe(project.info.name || "Naamloos project")}</h1>`
    + `<p>${doc.norm === "isso53" ? "ISSO 53" : "ISSO 51"}, ${project.rooms.length} vertrekken${total === null ? "" : `, ${watt(total)} W voor het gebouw`}${outdated(doc) ? ". Het resultaat is van vóór de laatste wijziging." : ""}</p>`
    + `<table style="border-collapse:collapse;text-align:right" cellpadding="6"><thead><tr><th style="text-align:left">Vertrek</th><th>m²</th><th>°C</th><th>Transmissie W</th><th>Lucht W</th><th>Opwarmen W</th><th>Totaal W</th><th></th></tr></thead><tbody>${lines.join("")}</tbody></table></article>`;
}
