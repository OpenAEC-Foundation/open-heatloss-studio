import type { LauncherLook } from "../openaec-kit/look";

// An absent choice follows the launcher when available. It must not be stored
// as today's effective value when the user saves a different preference.
export type Choices = Partial<Record<"theme" | "fontSize" | "language", string | null>>;

function setting(local: string | null | undefined, launcher: string | null, fallback: string) {
  const choice = local ?? (launcher ? "launcher" : fallback);
  const follows = choice === "launcher";
  return { choice, value: follows ? launcher ?? fallback : choice, canFollow: follows || !!launcher };
}

export function appearance(local: Choices, look: LauncherLook | null) {
  const theme = look?.theme;
  const language = look?.language;
  return {
    theme: setting(local.theme, !theme ? null : theme === "light" || theme === "high-contrast-light" ? "light" : "openaec", "kolthof"),
    fontSize: setting(local.fontSize, look?.textSize ? { compact: "12", standard: "14", large: "16" }[look.textSize] : null, "14"),
    language: setting(local.language, language && ["auto", "en", "nl"].includes(language) ? language : null, "nl"),
  };
}
