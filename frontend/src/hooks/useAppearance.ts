import { useEffect, useState } from "react";
import { changeLanguage } from "../i18n/config";
import { appearance, type Choices } from "../lib/appearance";
import { isTauri } from "../lib/backend";
import { watchLook, type LauncherLook } from "../openaec-kit/look";
import { getSetting, setSetting } from "../tauriStore";

export function useAppearance() {
  const [local, setLocal] = useState<Choices>({});
  const [launcher, setLauncher] = useState<LauncherLook | null>(null);
  useEffect(() => {
    let stopped = false;
    const read = (key: keyof Choices) => getSetting<string | null>(key, null);
    void Promise.all([read("theme"), read("fontSize"), read("language")]).then(([theme, fontSize, language]) => {
      if (!stopped) setLocal(current => ({ theme, fontSize, language, ...current }));
    });
    const stop = watchLook(setLauncher);
    return () => { stopped = true; stop(); };
  }, []);

  const { theme, fontSize, language } = appearance(local, launcher);
  useEffect(() => { document.documentElement.dataset.theme = theme.value; }, [theme.value]);
  useEffect(() => { void changeLanguage(language.value); }, [language.value]);
  useEffect(() => {
    // The existing 14 px setting is the normal scale. Scale fixed-size controls
    // with the text, including the ribbon and dialogs.
    const zoom = Number(fontSize.value) / 14;
    if (isTauri()) {
      void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => getCurrentWebview().setZoom(zoom));
    } else {
      document.documentElement.style.zoom = zoom === 1 ? "" : String(zoom);
    }
  }, [fontSize.value]);

  function save(changes: Choices) {
    setLocal(current => ({ ...current, ...changes }));
    for (const [key, value] of Object.entries(changes)) void setSetting(key, value);
  }
  return { local, launcher, save };
}
