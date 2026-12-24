import i18next from "i18next";
import { initReactI18next } from "react-i18next";
// LanguageDetector removed — default is NL, user can switch via settings
import { getSetting } from "../tauriStore";

// English
import enCommon from "./locales/en/common.json";
import enRibbon from "./locales/en/ribbon.json";
import enBackstage from "./locales/en/backstage.json";
import enSettings from "./locales/en/settings.json";
import enFeedback from "./locales/en/feedback.json";
// Dutch
import nlCommon from "./locales/nl/common.json";
import nlRibbon from "./locales/nl/ribbon.json";
import nlBackstage from "./locales/nl/backstage.json";
import nlSettings from "./locales/nl/settings.json";
import nlFeedback from "./locales/nl/feedback.json";

export const LANGUAGES = [
  { code: "auto", name: "Auto-detect" },
  { code: "en", name: "English" },
  { code: "nl", name: "Nederlands" },
];

const ns = ["common", "ribbon", "backstage", "settings", "feedback"];

i18next
  .use(initReactI18next)
  .init({
    resources: {
      en: { common: enCommon, ribbon: enRibbon, backstage: enBackstage, settings: enSettings, feedback: enFeedback },
      nl: { common: nlCommon, ribbon: nlRibbon, backstage: nlBackstage, settings: nlSettings, feedback: nlFeedback },
    },
    ns,
    defaultNS: "common",
    fallbackLng: "nl",
    interpolation: { escapeValue: false },
    lng: "nl",
  });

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
