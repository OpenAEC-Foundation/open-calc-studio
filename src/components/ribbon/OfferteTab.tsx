import { useTranslation } from "react-i18next";
import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import { selectHelpProps } from "./ribbonCommands";
import { reportIcon, settingsIcon, pdfExportIcon, printIcon, addChapterIcon, deleteIcon } from "./icons";
import { useAppStore, useAppStoreFields } from "../../state/appStore";
import { outputCurrentReport } from "@/services/report/reportOutput";
import { isTauriEnvironment } from "@/services/file/nativeFileService";
import { getBuiltInTemplates, applyTemplate } from '@/services/offerte/templateService';

export default function OfferteTab() {
  const { t, i18n } = useTranslation("ribbon");
  // Versielabels in de datumnotatie van de app-taal, niet altijd nl-NL (knownbug 228).
  const versionDate = () => new Date().toLocaleDateString(i18n.language);
  const {
    offerte, setOfferteType, addSection, setActiveSectionId,
    activeSectionId, removeSection, createSnapshot,
    setActiveContentTab,
  } = useAppStoreFields(
    'offerte', 'setOfferteType', 'addSection', 'setActiveSectionId', 'activeSectionId', 'removeSection',
    'createSnapshot', 'setActiveContentTab',
  );

  const handleAddTechnisch = () => {
    const id = addSection('technisch');
    setActiveSectionId(id);
  };

  const handleAddOpties = () => {
    const id = addSection('opties');
    setActiveSectionId(id);
  };

  const handleAddVrij = () => {
    const id = addSection('vrij');
    setActiveSectionId(id);
  };

  const handleAddMeerwerk = () => {
    const id = addSection('meerwerk');
    setActiveSectionId(id);
    setActiveContentTab('offerte');
  };

  const handleOutput = async (mode: 'print' | 'export') => {
    try { await outputCurrentReport(mode, 'offerte'); }
    catch (error) { alert(`${t('offerte.pdfFailed')}: ${error}`); }
  };

  return (
    <div className="ribbon-content">
      <div className="ribbon-groups">
        <RibbonGroup label={t("offerte.type")}>
          <RibbonButton helpId="quote.particulier"
            icon={reportIcon}
            label={t("offerte.particulier")}
            onClick={() => setOfferteType('particulier')}
            active={offerte.type === 'particulier'}
          />
          <RibbonButton helpId="quote.raw"
            icon={reportIcon}
            label={t("offerte.raw")}
            onClick={() => setOfferteType('raw')}
            active={offerte.type === 'raw'}
          />
          <RibbonButton helpId="quote.eenvoudig"
            icon={reportIcon}
            label={t("offerte.eenvoudig")}
            onClick={() => setOfferteType('eenvoudig')}
            active={offerte.type === 'eenvoudig'}
          />
        </RibbonGroup>

        <RibbonGroup label={t("offerte.sections")}>
          <RibbonButton helpId="quote.technisch" icon={addChapterIcon} label={t("offerte.technisch")} onClick={handleAddTechnisch} />
          <RibbonButton helpId="quote.opties" icon={addChapterIcon} label={t("offerte.opties")} onClick={handleAddOpties} />
          <RibbonButton helpId="quote.vrij" icon={addChapterIcon} label={t("offerte.vrij")} onClick={handleAddVrij} />
          <RibbonButton helpId="quote.meerwerk" icon={addChapterIcon} label={t("offerte.meerwerk")} onClick={handleAddMeerwerk} />
          <RibbonButton helpId="quote.remove"
            icon={deleteIcon}
            label={t("offerte.remove")}
            onClick={() => {
              if (activeSectionId && !activeSectionId.startsWith('__')) {
                removeSection(activeSectionId);
                setActiveSectionId(null);
              }
            }}
            disabled={!activeSectionId || activeSectionId.startsWith('__')}
          />
        </RibbonGroup>

        <RibbonGroup label={t("offerte.document")}>
          <RibbonButton helpId="quote.gegevens" icon={settingsIcon} label={t("offerte.gegevens")} onClick={() => setActiveSectionId('__meta')} />
          <RibbonButton helpId="quote.termijnen" icon={settingsIcon} label={t("offerte.termijnen")} onClick={() => setActiveSectionId('__termijnen')} />
          <RibbonButton helpId="quote.garanties" icon={settingsIcon} label={t("offerte.garanties")} onClick={() => setActiveSectionId('__garanties')} />
        </RibbonGroup>

        <RibbonGroup label={t("offerte.version")}>
          <RibbonButton helpId="quote.send"
            icon={reportIcon}
            label={t("offerte.send")}
            onClick={() => {
              const label = `${t("offerte.sentPrefix")} ${versionDate()}`;
              createSnapshot(label, 'verstuurd');
            }}
          />
          <RibbonButton helpId="quote.concept"
            icon={reportIcon}
            label={t("offerte.concept")}
            onClick={() => {
              const label = `${t("offerte.conceptPrefix")} ${versionDate()}`;
              createSnapshot(label, 'concept');
            }}
          />
        </RibbonGroup>

        <div className="ribbon-group">
          <div className="ribbon-group-content">
            <select
              {...selectHelpProps('quote.template')}
              className="ribbon-select"
              onChange={(e) => {
                const templates = getBuiltInTemplates();
                const tpl = templates.find(t => t.id === e.target.value);
                if (tpl) {
                  const items = useAppStore.getState().items;
                  const partial = applyTemplate(tpl, items);
                  useAppStore.getState().setOfferteField(partial as any);
                }
                e.target.value = '';
              }}
              defaultValue=""
            >
              <option value="" disabled>{t('offerte.applyTemplate')}</option>
              {getBuiltInTemplates().map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="ribbon-group-label">{t('offerte.templateGroup')}</div>
        </div>

        <RibbonGroup label={t("offerte.export")}>
          <RibbonButton helpId="quote.pdf" icon={pdfExportIcon} label={t("offerte.pdfQuotation")} disabled={!isTauriEnvironment()} title={!isTauriEnvironment() ? t('offerte.desktopRequired') : undefined} onClick={() => void handleOutput('export')} />
          <RibbonButton helpId="quote.print" icon={printIcon} label={t("offerte.printBtn")} disabled={!isTauriEnvironment()} title={!isTauriEnvironment() ? t('offerte.desktopRequired') : undefined} onClick={() => void handleOutput('print')} />
        </RibbonGroup>
      </div>
    </div>
  );
}
