import { blueprintTheme } from '@/utils/blueprintTheme';
import { localStore } from '@/utils/browserStorage';
import { setHostAttribute } from "@/lib/hostRoot";
import { useState, useEffect, useId, useRef } from "react";
import { CompanyFields } from "@/components/common/CompanyFields";
import { AiModelSettings, aiModelDraft, formComplete, saveAiModel } from "./AiModelSettings";
import { ownModelAvailable } from "@/services/assistant/ownModel";
import { useAssistantOn } from "@/hooks/useOwnAssistant";
import { companyDefaultsOf, type CompanyDefaults } from "@/services/company/companyDetails";
import { useTranslation } from "react-i18next";
import i18next from "i18next";
import { LANGUAGES, changeLanguage } from "../../i18n/config";
import { useAppStore } from "../../state/appStore";
import Modal from "../common/Modal";
import "./SettingsDialog.css";
import type { NumberFormatPreference } from "@/utils/formatting";

// "system" volgt het besturingssysteem (licht/donker); voorheen maakte
// Instellingen er stil "light" van (knownbug 198).
const THEME_OPTIONS = [
  { value: "system", labelKey: "appearance.system" },
  { value: "light", labelKey: "appearance.light" },
  { value: "dark", labelKey: "appearance.dark" },
  { value: "blueprint", labelKey: "appearance.blueprint" },
  { value: "high-contrast-dark", labelKey: "appearance.highContrastDark" },
  { value: "high-contrast-light", labelKey: "appearance.highContrastLight" },
];

function getSystemTheme(): string {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolveTheme(theme: string): string {
  return theme === "system" ? getSystemTheme() : theme;
}

export function applyTheme(theme: string) {
  const resolved = blueprintTheme(resolveTheme(theme));
  setHostAttribute("data-theme", resolved);
  setHostAttribute("data-oa-theme", resolved);
  try { localStore.setItem("ocs-theme", resolved); } catch { /* ignore */ }
}

/** Kiezer-waarde: "system" blijft "system", oude namen worden een Blueprint-thema. */
function themeChoice(theme: string): string {
  return theme === "system" ? "system" : blueprintTheme(theme);
}

/**
 * Bij thema "system": volg een live wissel van licht/donker in het
 * besturingssysteem (knownbug 198). Geeft een opruimfunctie terug.
 */
export function followSystemTheme(theme: string): () => void {
  if (theme !== "system" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => applyTheme("system");
  query.addEventListener?.("change", onChange);
  return () => query.removeEventListener?.("change", onChange);
}

/**
 * Taalkeuze voor het formulier: "auto" blijft "auto" (anders toont het venster de
 * gedetecteerde taal en maakt Opslaan daar een vaste keuze van, knownbug 229);
 * verder de actieve taal, of de opgeslagen code.
 */
function draftLanguage(savedLocale: string | undefined): string {
  if (savedLocale === "auto") return "auto";
  const lang = i18next.language || savedLocale?.split("-")[0] || "auto";
  return LANGUAGES.some((l) => l.code === lang) ? lang : "auto";
}

/** Rapporttaal uit de instellingen: een bekende taalcode, anders "auto" (= volg de interface). */
function normalizeReportLang(code: string | undefined): string {
  return code && code !== "auto" && LANGUAGES.some((l) => l.code === code) ? code : "auto";
}

interface SettingsDialogProps {
  open: boolean;
  /** Open on this tab; without it the last one stays. */
  tab?: string;
  onClose: () => void;
  theme: string;
  onThemeChange: (theme: string) => void;
}

export default function SettingsDialog({ open, tab, onClose, theme, onThemeChange }: SettingsDialogProps) {
  const { t } = useTranslation("settings");
  const { t: tCommon } = useTranslation("common");
  const fieldId = useId();
  const updateSettings = useAppStore((s) => s.updateSettings);
  const savedLocale = useAppStore((s) => s.settings.locale);
  const savedReportLocale = useAppStore((s) => s.settings.reportLocale);
  const savedChatBubble = useAppStore((s) => s.settings.showChatBubble === true);
  const savedSumBar = useAppStore((s) => s.settings.showSumBar === true);
  const savedNumberFormat = useAppStore((s) => s.settings.numberFormat ?? 'auto');
  const [chosenTab, setActiveTab] = useState("general");
  const [draftReportLang, setDraftReportLang] = useState(() => normalizeReportLang(savedReportLocale));
  const [draftTheme, setDraftTheme] = useState(themeChoice(theme));
  const [draftChatBubble, setDraftChatBubble] = useState(savedChatBubble);
  const [draftSumBar, setDraftSumBar] = useState(savedSumBar);
  const [draftNumberFormat, setDraftNumberFormat] = useState<NumberFormatPreference>(savedNumberFormat);
  const [draftLang, setDraftLang] = useState(() => draftLanguage(savedLocale));
  const savedCompany = useAppStore((s) => s.settings.companyDefaults);
  const [draftCompany, setDraftCompany] = useState<CompanyDefaults>(() => companyDefaultsOf(savedCompany));
  const savedRemember = useAppStore((s) => s.settings.companyRemember !== false);
  const [draftRemember, setDraftRemember] = useState(savedRemember);
  const originalTheme = useRef(theme);
  // Without the extension Prompt & Estimate (#307) there is nothing to set here.
  const ownAssistant = useAssistantOn();
  // The AI model tab goes away with the extension, also when it was the last one open.
  const activeTab = chosenTab === "aiModel" && !ownAssistant ? "general" : chosenTab;
  const savedAiModel = useAppStore((s) => s.settings.aiModel);
  const [draftAi, setDraftAi] = useState(() => aiModelDraft(savedAiModel));
  const [aiError, setAiError] = useState("");
  const aiForm = useRef<HTMLDivElement>(null);
  // Set when Save has to show the AI model tab first, because a field there is still empty.
  const [showMissing, setShowMissing] = useState(false);

  useEffect(() => { if (open && tab) setActiveTab(tab); }, [open, tab]);
  useEffect(() => {
    // Also on close: a typed key does not stay in the window.
    setDraftAi(aiModelDraft(savedAiModel));
    setAiError("");
  }, [open, savedAiModel]);
  useEffect(() => {
    if (showMissing && activeTab === "aiModel") { formComplete(aiForm.current); setShowMissing(false); }
  }, [showMissing, activeTab]);

  useEffect(() => {
    if (open) {
      originalTheme.current = theme;
      setDraftTheme(themeChoice(theme));
      setDraftLang(draftLanguage(savedLocale));
      setDraftReportLang(normalizeReportLang(savedReportLocale));
      setDraftChatBubble(savedChatBubble);
      setDraftSumBar(savedSumBar);
      setDraftNumberFormat(savedNumberFormat);
      setDraftCompany(companyDefaultsOf(savedCompany));
      setDraftRemember(savedRemember);
    }
  }, [open, theme, savedLocale, savedReportLocale, savedChatBubble, savedSumBar, savedNumberFormat, savedCompany, savedRemember]);

  const handleCancel = () => {
    setDraftTheme(originalTheme.current);
    onClose();
  };

  const handleSave = async () => {
    // The rest is saved only when the key is safe, so the window can stay open with the message.
    let aiModel = savedAiModel;
    if (ownAssistant && ownModelAvailable()) {
      const incomplete = draftAi.provider !== "none" && (!draftAi.model.trim() || (draftAi.provider === "other" && !draftAi.address.trim()));
      if (incomplete || (activeTab === "aiModel" && !formComplete(aiForm.current))) {
        setActiveTab("aiModel");
        setShowMissing(true);
        return;
      }
      try { aiModel = await saveAiModel(draftAi); } catch (error) {
        setActiveTab("aiModel");
        setAiError((error as Error).message);
        return;
      }
    }
    onThemeChange(draftTheme);
    applyTheme(draftTheme);
    changeLanguage(draftLang);
    updateSettings({ locale: draftLang, reportLocale: draftReportLang, numberFormat: draftNumberFormat, showChatBubble: draftChatBubble, showSumBar: draftSumBar, companyDefaults: companyDefaultsOf(draftCompany), companyRemember: draftRemember, aiModel });
    onClose();
  };

  // Inside another website the assistant is that of the site, so there is no model to connect.
  const TAB_IDS = ["general", "appearance", "company", ...(ownAssistant ? ["aiModel"] : []), "about"];

  return (
    <Modal open={open} onClose={handleCancel} title={tCommon("preferences")} className="settings-dialog" helpTopic="settings">
      <div className="settings-body">
        <div className="settings-sidebar">
          {TAB_IDS.map((id) => (
            <button
              key={id}
              className={`settings-tab${activeTab === id ? " active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </div>

        <div className="settings-content">
          {activeTab === "general" && (
            <div className="settings-section">
              <h3>{t("general.application")}</h3>
              <div className="settings-row">
                <label className="settings-label" htmlFor={`${fieldId}-language`}>{t("general.language")}</label>
                <select
                  id={`${fieldId}-language`}
                  className="settings-select"
                  value={draftLang}
                  onChange={(e) => setDraftLang(e.target.value)}
                  style={{ width: 180 }}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.name}</option>
                  ))}
                </select>
              </div>
              <div className="settings-row">
                <label className="settings-label" htmlFor={`${fieldId}-report-language`}>{t("general.reportLanguage")}</label>
                <select
                  id={`${fieldId}-report-language`}
                  className="settings-select"
                  value={draftReportLang}
                  onChange={(e) => setDraftReportLang(e.target.value)}
                  style={{ width: 180 }}
                >
                  <option value="auto">{t("general.reportLanguageAuto")}</option>
                  {LANGUAGES.filter((l) => l.code !== "auto").map((l) => (
                    <option key={l.code} value={l.code}>{l.name}</option>
                  ))}
                </select>
              </div>
              <p style={{ fontSize: 11, marginTop: 4, color: "var(--theme-dialog-content-secondary)" }}>
                {t("general.reportLanguageHelp")}
              </p>
              <div className="settings-row">
                <label className="settings-label" htmlFor="settings-number-format">{t("general.numberFormat")}</label>
                <select
                  id="settings-number-format"
                  className="settings-select"
                  value={draftNumberFormat}
                  onChange={(e) => setDraftNumberFormat(e.target.value as NumberFormatPreference)}
                  style={{ width: 180 }}
                >
                  <option value="auto">{t("general.numberFormatAuto")}</option>
                  {/* De voorbeelden zijn zelf de uitleg: in elke taal gelijk. */}
                  <option value="nl-NL">1.234,56</option>
                  <option value="en-US">1,234.56</option>
                </select>
              </div>
            </div>
          )}
          {activeTab === "appearance" && (
            <div className="settings-section">
              <h3 id={`${fieldId}-theme`}>{t("appearance.theme")}</h3>
              <select
                aria-labelledby={`${fieldId}-theme`}
                className="settings-select"
                value={draftTheme}
                onChange={(e) => setDraftTheme(e.target.value)}
                style={{ width: 180 }}
              >
                {THEME_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{t(opt.labelKey)}</option>
                ))}
              </select>
              <h3>{t("appearance.estimate")}</h3>
              <label className="settings-row settings-check">
                <input type="checkbox" name="showSumBar" checked={draftSumBar} onChange={(e) => setDraftSumBar(e.target.checked)} />
                <span className="settings-label">{t("appearance.sumBar")}</span>
              </label>
              {ownAssistant && <>
              <h3>{t("appearance.assistant")}</h3>
              <label className="settings-row settings-check">
                <input type="checkbox" name="showChatBubble" checked={draftChatBubble} onChange={(e) => setDraftChatBubble(e.target.checked)} />
                <span className="settings-label">{t("appearance.chatBubble")}</span>
              </label>
              <p style={{ fontSize: 11, marginTop: 4, color: "var(--theme-dialog-content-secondary)" }}>
                {t("appearance.chatBubbleHelp")}
              </p>
              </>}
            </div>
          )}
          {activeTab === "company" && (
            <div className="settings-section">
              <h3>{tCommon("projectInfo.yourCompany")}</h3>
              <p style={{ fontSize: 11, margin: "0 0 10px", color: "var(--theme-dialog-content-secondary)" }}>
                {tCommon("projectInfo.companyDefaultsHelp")}
              </p>
              <CompanyFields value={draftCompany} onChange={setDraftCompany} />
              <label className="settings-row settings-check" style={{ marginTop: 12 }}>
                <input type="checkbox" name="companyRemember" checked={draftRemember} onChange={(e) => setDraftRemember(e.target.checked)} />
                <span className="settings-label">{tCommon("projectInfo.companyRemember")}</span>
              </label>
            </div>
          )}
          {activeTab === "aiModel" && (
            <AiModelSettings draft={draftAi} onChange={(next) => { setAiError(""); setDraftAi(next); }} saveError={aiError} formRef={aiForm} />
          )}
          {activeTab === "about" && (
            <div className="settings-section">
              <h3>{t("about.appName")}</h3>
              <div style={{ fontSize: 11, lineHeight: 1.8 }}>
                <p><strong>{t("about.version")}:</strong> {__APP_VERSION__}</p>
                <p><strong>{t("about.framework")}:</strong> Tauri + React + TypeScript</p>
                <p><strong>{t("about.license")}:</strong> LGPL-3.0-only</p>
                <p style={{ marginTop: 8, color: "var(--theme-dialog-content-secondary)" }}>{t("about.description")}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="settings-footer">
        <div className="settings-footer-right">
          <button className="settings-btn settings-btn-secondary" onClick={handleCancel}>{tCommon("cancel")}</button>
          <button className="settings-btn settings-btn-primary" onClick={() => void handleSave()}>{tCommon("save")}</button>
        </div>
      </div>
    </Modal>
  );
}
