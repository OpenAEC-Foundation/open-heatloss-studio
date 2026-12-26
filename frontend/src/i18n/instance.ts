/** The texts, without React and without the settings of the app: the module uses them too, also without a window. */
import i18next from "i18next";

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

const ns = ["common", "ribbon", "backstage", "settings", "feedback"];

void i18next.init({
  resources: {
    en: { common: enCommon, ribbon: enRibbon, backstage: enBackstage, settings: enSettings, feedback: enFeedback },
    nl: { common: nlCommon, ribbon: nlRibbon, backstage: nlBackstage, settings: nlSettings, feedback: nlFeedback },
  },
  ns,
  defaultNS: "common",
  fallbackLng: "nl",
  interpolation: { escapeValue: false },
  lng: "nl",
  // Without a window the output is of a program that reads it.
  showSupportNotice: false,
});

export default i18next;
