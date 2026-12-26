import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";

import { runCommand } from "../openaec-kit/session";
import { isTauri } from "../lib/backend";
import { lookForUpdate, startUpdate, type Newer } from "../openaec-kit/update";
import { useToastStore } from "../store/toastStore";
import { useAuth } from "../hooks/useAuth";
import "./TitleBar.css";

interface TitleBarProps {
  onPrintPreview: () => void;
  onSettingsClick?: () => void;
  onFeedbackClick?: () => void;
  /** Callback voor de Save quick-access knop (zelfde flow als Ctrl+S). */
  onSave?: () => void | Promise<void>;
}

function TitleBar({ onSettingsClick, onFeedbackClick, onSave, onPrintPreview }: TitleBarProps) {
  const { t } = useTranslation();
  const [isMaximized, setIsMaximized] = useState(false);
  const [appVersion, setAppVersion] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const appWindowRef = useRef<any>(null);

  const getWindow = useCallback(async () => {
    if (!appWindowRef.current) {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      appWindowRef.current = getCurrentWindow();
    }
    return appWindowRef.current;
  }, []);

  useEffect(() => {
    import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion())
      .then(setAppVersion)
      .catch(() => setAppVersion(""));
  }, []);

  const updateMaximizedState = useCallback(async () => {
    try {
      const win = await getWindow();
      const maximized = await win.isMaximized();
      setIsMaximized(maximized);
    } catch { /* not in Tauri */ }
  }, [getWindow]);

  useEffect(() => {
    updateMaximizedState();

    let cleanup: (() => void) | undefined;
    getWindow()
      .then((win) => win.onResized(() => updateMaximizedState()))
      .then((unlisten: () => void) => { cleanup = unlisten; })
      .catch(() => {});

    return () => { cleanup?.(); };
  }, [updateMaximizedState, getWindow]);

  const handleMinimize = async () => {
    try { (await getWindow()).minimize(); } catch { /* web mode */ }
  };
  const handleMaximize = async () => {
    try { (await getWindow()).toggleMaximize(); } catch { /* web mode */ }
  };
  const handleClose = async () => {
    try { (await getWindow()).close(); } catch { /* web mode */ }
  };

  const handleDoubleClick = async (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".titlebar-button")) return;
    try { (await getWindow()).toggleMaximize(); } catch { /* web mode */ }
  };

  return (
    <div className="titlebar" onDoubleClick={handleDoubleClick}>
      <div className="titlebar-drag" data-tauri-drag-region />

      <div className="titlebar-left">
        <div className="titlebar-icon">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--theme-accent)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4" />
          </svg>
        </div>

        <div className="titlebar-quick-access">
        <button
          className="titlebar-quick-btn"
          title={`${t("save")} (Ctrl+S)`}
          aria-label={t("save")}
          tabIndex={-1}
          onClick={() => onSave?.()}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z" />
            <polyline points="17 21 17 13 7 13 7 21" />
            <polyline points="7 3 7 8 15 8" />
          </svg>
        </button>
        <button
          className="titlebar-quick-btn"
          title={`${t("undo")} (Ctrl+Z)`}
          aria-label={t("undo")}
          onClick={() => runCommand("edit.undo")}
          tabIndex={-1}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
          </svg>
        </button>
        <button
          className="titlebar-quick-btn"
          title={`${t("redo")} (Ctrl+Y)`}
          aria-label={t("redo")}
          onClick={() => runCommand("edit.redo")}
          tabIndex={-1}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="23 4 23 10 17 10" />
            <path d="M20.49 15a9 9 0 11-2.13-9.36L23 10" />
          </svg>
        </button>
        <button
          className="titlebar-quick-btn"
          title={`${t("printPreview")} (Ctrl+P)`}
          aria-label={t("printPreview")}
          onClick={onPrintPreview}
          tabIndex={-1}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 6 2 18 2 18 9" />
            <path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2" />
            <rect x="6" y="14" width="12" height="8" />
          </svg>
        </button>
          <button
            className="titlebar-quick-btn"
            title={t("preferences")}
            aria-label={t("preferences")}
            tabIndex={-1}
            onClick={onSettingsClick}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
            </svg>
          </button>
        </div>
      </div>

      <span className="titlebar-title" data-tauri-drag-region>
        Open Bouwlab
        {appVersion && <span className="titlebar-version">v{appVersion}</span>}
      </span>

      <div className="titlebar-controls">
        {isTauri() && <UpdateNotice />}
        {!isTauri() && <UserBadge />}
        <button
          className="send-feedback-btn"
          onClick={onFeedbackClick}
          tabIndex={-1}
        >
          {t("sendFeedback")}
        </button>
        {isTauri() && (
          <>
            <button
              className="titlebar-button titlebar-minimize"
              onClick={handleMinimize}
              aria-label={t("minimize")}
              tabIndex={-1}
            >
              <svg width="10" height="1" viewBox="0 0 10 1">
                <rect width="10" height="1" fill="currentColor" />
              </svg>
            </button>

            <button
              className="titlebar-button titlebar-maximize"
              onClick={handleMaximize}
              aria-label={isMaximized ? t("restore") : t("maximize")}
              tabIndex={-1}
            >
              {isMaximized ? (
                <svg width="10" height="10" viewBox="0 0 10 10">
                  <rect x="0.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1.2" />
                  <polyline points="2.5 2.5 2.5 0.5 9.5 0.5 9.5 7.5 7.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              ) : (
                <svg width="10" height="10" viewBox="0 0 10 10">
                  <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              )}
            </button>

            <button
              className="titlebar-button titlebar-close"
              onClick={handleClose}
              aria-label={t("close")}
              tabIndex={-1}
            >
              <svg width="10" height="10" viewBox="0 0 10 10">
                <line x1="0" y1="0" x2="10" y2="10" stroke="currentColor" strokeWidth="1.2" />
                <line x1="10" y1="0" x2="0" y2="10" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** "Version … is ready", with the button that updates the app. The app looks once, when it starts. */
function UpdateNotice() {
  const { t } = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const [newer, setNewer] = useState<Newer | null>(null);
  const [busy, setBusy] = useState(false);

  // Without internet nobody knows whether there is a newer one, and that is nothing to say at the start.
  useEffect(() => void lookForUpdate().then(setNewer).catch(() => {}), []);
  if (!newer) return null;

  const update = async () => {
    setBusy(true);
    try {
      await startUpdate();
    } catch (error) {
      addToast(`${t("update.failed")}: ${error instanceof Error ? error.message : String(error)}`, "error", 8000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="titlebar-update">
      {t("update.ready", { version: newer.latest })}
      <button className="send-feedback-btn" onClick={update} disabled={busy} tabIndex={-1}>
        {t(busy ? "update.busy" : "update.now")}
      </button>
    </span>
  );
}

/** SSO login/user badge for web mode (Authentik forward_auth). */
function UserBadge() {
  const { t } = useTranslation();
  const { isLoggedIn, userName, login, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function close(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  if (!isLoggedIn) {
    return (
      <button
        className="titlebar-login-btn"
        onClick={login}
        tabIndex={-1}
      >
        {t("login")}
      </button>
    );
  }

  const displayName = userName ?? "Gebruiker";
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        className="titlebar-avatar"
        onClick={() => setMenuOpen((v) => !v)}
        title={displayName}
        tabIndex={-1}
      >
        {initial}
      </button>
      {menuOpen && (
        <div className="titlebar-user-menu">
          <div className="titlebar-user-menu-name">{displayName}</div>
          <button
            className="titlebar-user-menu-item"
            onClick={() => {
              setMenuOpen(false);
              logout();
            }}
          >
            {t("logout")}
          </button>
        </div>
      )}
    </div>
  );
}

export default TitleBar;
