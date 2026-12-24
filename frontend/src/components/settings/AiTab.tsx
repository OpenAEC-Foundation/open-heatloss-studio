// "Verbinden met AI": what an assistant may do in this app, and how it connects. Only a person can choose this; there is no
// command for it. A choice counts at once: it is a setting of this computer and not of the project.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { agentInfo, agentSettings, type AgentInfo, type AgentSettings } from "../../openaec-kit/agent";
import { inApp } from "../../openaec-kit/file";
import ThemedSelect from "../ThemedSelect";

function CopyBlock({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation("settings");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard: the text can still be selected.
    }
  };
  return (
    <div className="settings-copy">
      <div className="settings-row">
        <span className="settings-label">{label}</span>
        <button className="settings-btn settings-btn-secondary" onClick={copy}>{copied ? t("ai.copied") : t("ai.copy")}</button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}

export default function AiTab() {
  const { t } = useTranslation("settings");
  const [info, setInfo] = useState<AgentInfo | null>(null);
  const [error, setError] = useState("");

  const attempt = (work: () => Promise<void>) =>
    work().then(() => setError(""), (e) => setError(e instanceof Error ? e.message : String(e)));
  const load = async () => setInfo(await agentInfo());

  useEffect(() => {
    if (inApp) void attempt(load);
  }, []);

  if (!inApp) return <div className="settings-placeholder"><p>{t("ai.browser")}</p></div>;

  const failed = error && <p role="alert">{t("ai.failed", { error })}</p>;
  if (!info) return <>{failed}</>;
  const { settings, launcher } = info;

  const choose = (change: Partial<AgentSettings>) =>
    void attempt(async () => {
      await agentSettings({ ...settings, ...change });
      await load();
    });
  const chooseFolder = (key: "readFolder" | "writeFolder") =>
    void attempt(async () => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const folder = await open({ directory: true, defaultPath: settings[key] || undefined });
      if (typeof folder === "string") choose({ [key]: folder });
    });

  return (
    <>
      <div className="settings-section">
        <h3>{t("tabs.ai")}</h3>
        <p className="settings-description">{t("ai.text")}</p>
        <div className="settings-checkbox-row">
          <input type="checkbox" id="ai-allow" checked={settings.allow} disabled={launcher} onChange={(e) => choose({ allow: e.target.checked })} />
          <label htmlFor="ai-allow">{t("ai.allow")}</label>
        </div>
        {launcher && <p className="settings-description">{t("ai.launcher")}</p>}
        {settings.allow && (
          <>
            <div className="settings-row">
              <span className="settings-label">{t("ai.whenClosed")}</span>
              {launcher ? t(`ai.${settings.whenAppClosed}`) : (
                <ThemedSelect
                  value={settings.whenAppClosed}
                  options={(["launch", "headless", "error"] as const).map((value) => ({ value, label: t(`ai.${value}`) }))}
                  onChange={(value) => choose({ whenAppClosed: value as AgentSettings["whenAppClosed"] })}
                  style={{ width: 180 }}
                />
              )}
            </div>
            {(["readFolder", "writeFolder"] as const).map((key) => (
              <div className="settings-row" key={key}>
                <span className="settings-label">{t(`ai.${key}`)}</span>
                <span className="settings-folder" title={settings[key]}>{settings[key] || t("ai.documents")}</span>
                {!launcher && <button className="settings-btn settings-btn-secondary" onClick={() => chooseFolder(key)}>{t("ai.choose")}</button>}
              </div>
            ))}
          </>
        )}
        {failed}
      </div>
      {settings.allow && (
        <div className="settings-section">
          <CopyBlock label={t("ai.connect")} text={t("ai.say", { command: info.connect })} />
          <CopyBlock label={t("ai.json")} text={info.json} />
        </div>
      )}
    </>
  );
}
