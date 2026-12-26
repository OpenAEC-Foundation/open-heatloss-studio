/**
 * TabBar — horizontaal balkje boven de main content met geopende project-tabs.
 *
 * Click op tab → switch. ✕ knop → close. "+" knop → nieuwe lege tab.
 * Active tab heeft accent-styling. Dirty tabs tonen een ●.
 *
 * Style is OpenAEC huisstijl (theme-aware via CSS custom properties).
 * Hoort tussen TitleBar en main content area in AppShell.
 */
import { useSyncExternalStore } from "react";

import { execute, getState, runCommand, subscribe } from "../lib/screenCommands";
import { useProjectStore } from "../store/projectStore";
import "./TabBar.css";

/** De kruisjes sluiten elke tab; de opdracht sluit de voorste. */
async function closeTab(id: string) {
  const { front, documents } = getState();
  if (id !== front) await execute("document.select", { index: documents.findIndex((d) => d.id === id) });
  runCommand("file.close");
}

export default function TabBar() {
  const { documents, front } = useSyncExternalStore(subscribe, getState);
  const pending = useProjectStore((s) => s.pendingServerTabs);

  return (
    <div className="tabbar" role="tablist">
      {documents.map((tab, index) => {
        const active = tab.id === front;
        const name = tab.name || "Nieuw project";
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            className={`tabbar-tab${active ? " tabbar-tab-active" : ""}`}
            onClick={() => runCommand("document.select", { index })}
            title={name}
          >
            {(tab.unsaved || pending.has(tab.id)) && <span className="tabbar-dirty">●</span>}
            <span className="tabbar-label">{name}</span>
            <button
              type="button"
              className="tabbar-close"
              onClick={(e) => {
                e.stopPropagation();
                void closeTab(tab.id);
              }}
              title="Tab sluiten"
              aria-label={`Tab ${name} sluiten`}
            >
              ×
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="tabbar-new"
        onClick={() => runCommand("file.new")}
        title="Nieuwe tab"
        aria-label="Nieuwe tab"
      >
        +
      </button>
    </div>
  );
}
