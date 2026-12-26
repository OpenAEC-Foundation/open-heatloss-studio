import { initReactI18next } from "react-i18next";
// LanguageDetector removed — default is NL, user can switch via settings
import { getSetting } from "../tauriStore";
import i18next from "./instance";

initReactI18next.init(i18next);

export const LANGUAGES = [
  { code: "auto", name: "Auto-detect" },
  { code: "en", name: "English" },
  { code: "nl", name: "Nederlands" },
];

i18next.on("languageChanged", (lng) => {
  if (typeof document !== "undefined") document.documentElement.setAttribute("lang", lng);
});

// Load saved language from store on startup
getSetting("language", "nl").then((lang) => {
  changeLanguage(lang);
});

export function changeLanguage(lang: string) {
  if (lang === "auto") {
    const detected = navigator.language?.split("-")[0] || "nl";
    const supported = Object.keys(i18next.options.resources || {});
    const finalLang = supported.includes(detected) ? detected : "nl";
    return i18next.changeLanguage(finalLang);
  }
  return i18next.changeLanguage(lang);
}

export default i18next;
