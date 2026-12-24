import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '@/components/common/ExcelCellPicker.css'; // gedeelde .modal-footer / .modal-btn
import './CostRecipeDialog.css';
import Modal from '../common/Modal';
import { useAppStore } from '@/state/appStore';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';
import {
  compareRecipeVariants, evaluateRecipe, listRecipes, recipeEstimateItems, recipePlacementFor, recipeVariantParent,
  type CostRecipe, type RecipeContext, type RecipeParameter, type RecipeVariantInput,
} from '@/services/recipes';
import { loadOwnRecipes, parseRecipeFile, recipeFileText, removeOwnRecipe, saveOwnRecipe } from '@/services/recipes/ownRecipes';
import { useMoney } from '@/hooks/useMoney';
import { formatUnit } from '@/i18n/formatUnit';
import { formatDecimals, getNumberLocale } from '@/utils/formatting';
import { confirmThen } from '@/utils/confirmDialog';
import { formatInputNumber, parseLocaleNumber, usesDecimalComma } from '@/utils/numberInput';
import { resourceTypeLabel } from '@/components/grid/resourceTypeLabel';
import { isTauriEnvironment } from '@/services/file/nativeFileService';

interface CostRecipeDialogProps {
  open: boolean;
  onClose: () => void;
}

type FieldValues = Record<string, string>;

/** De standaardwaarden van een recept als tekst in de velden. */
function defaultFields(recipe: CostRecipe, comma: boolean): FieldValues {
  return Object.fromEntries(recipe.parameters.map((p) => [p.key, typeof p.default === 'number' ? formatInputNumber(p.default, comma) : String(p.default)]));
}

/** De velden als parameterwaarden; een onleesbaar getal blijft tekst, zodat het recept de fout meldt. */
function parametersOf(recipe: CostRecipe, fields: FieldValues, comma: boolean): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const p of recipe.parameters) {
    const text = fields[p.key] ?? '';
    if (p.type === 'number') {
      const n = parseLocaleNumber(text, comma);
      out[p.key] = typeof n === 'number' ? n : text;
    } else {
      out[p.key] = text;
    }
  }
  return out;
}

/**
 * Leesbare naam van een variant: de maten die van de standaard afwijken
 * ("Balkhoogte 221 mm, Sterkteklasse C18"); wijkt er niets af, dan `standard`.
 */
function variantName(recipe: CostRecipe, fields: FieldValues, comma: boolean, unit: (u: string) => string, standard: string): string {
  const defaults = defaultFields(recipe, comma);
  const part = (p: RecipeParameter) => {
    const value = fields[p.key] ?? '';
    if (p.type === 'select') return `${p.label} ${p.options?.find((o) => o.value === value)?.label ?? value}`;
    return p.unit ? `${p.label} ${value} ${unit(p.unit)}` : `${p.label} ${value}`;
  };
  const changed = recipe.parameters.filter((p) => fields[p.key] !== defaults[p.key]);
  return changed.length > 0 ? changed.map(part).join(', ') : standard;
}

export default function CostRecipeDialog({ open, onClose }: CostRecipeDialogProps) {
  const { t, i18n } = useTranslation(['dialogs', 'common', 'grid']);
  // Meegeleverde recepten en meldingen: Nederlands, of anders (voorlopig) Engels.
  const language = i18n.language;
  const fieldId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const money = useMoney({ keepZero: true });
  const comma = usesDecimalComma(getNumberLocale());
  const schedule = useAppStore((s) => s.schedule);
  const resourceLibrary = useAppStore((s) => s.resourceLibrary);

  const builtIn = useMemo(() => listRecipes(language), [language]);
  const [own, setOwn] = useState<CostRecipe[]>(() => loadOwnRecipes());
  const [selectedId, setSelectedId] = useState<string>(builtIn[0]?.id ?? '');
  const recipe = useMemo(() => [...builtIn, ...own].find((r) => r.id === selectedId) ?? builtIn[0], [builtIn, own, selectedId]);
  const [fields, setFields] = useState<FieldValues>(() => (recipe ? defaultFields(recipe, comma) : {}));
  const [variants, setVariants] = useState<RecipeVariantInput[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const context: RecipeContext = useMemo(
    () => ({ priceLibrary: resourceLibrary, tarieven: effectiveTarieven(schedule), language }),
    [resourceLibrary, schedule, language],
  );
  const parameters = useMemo(() => (recipe ? parametersOf(recipe, fields, comma) : {}), [recipe, fields, comma]);
  const evaluation = useMemo(() => (recipe ? evaluateRecipe(recipe, parameters, context) : null), [recipe, parameters, context]);
  const comparison = useMemo(
    () => (recipe && variants.length > 0 ? compareRecipeVariants(recipe, variants, context) : null),
    [recipe, variants, context],
  );

  if (!recipe || !evaluation) return null;

  const select = (next: CostRecipe) => {
    setSelectedId(next.id);
    setFields(defaultFields(next, comma));
    setVariants([]);
    setImportErrors([]);
  };

  const errors = evaluation.issues.filter((i) => i.severity === 'error');
  const indicative = evaluation.lines.some((line) => line.indicative);
  const isOwn = own.some((r) => r.id === recipe.id);
  // De bedragen in een recept staan in zijn eigen valuta (de meegeleverde in EUR).
  const recipeCurrency = recipe.currency ?? 'EUR';
  const estimateCurrency = schedule.currency || 'EUR';
  const otherCurrency = recipeCurrency !== estimateCurrency;

  const addVariant = () => {
    const name = variantName(recipe, fields, comma, (u) => formatUnit(u, t), t('dialogs:costRecipe.standardVariant'));
    setVariants((list) => [...list.filter((v) => v.name !== name), { name, parameters }]);
  };

  const placementNow = () => {
    const state = useAppStore.getState();
    // De cursor kan op een rij staan zonder dat die als actieve post is vastgelegd.
    const activeId = state.activeItemId ?? state.getGridRows()[state.activeRow]?.id ?? null;
    return recipePlacementFor(state.items, activeId);
  };

  /**
   * Zet één of meer doorgerekende recepten als post met regels in de begroting: één ongedaan-stap.
   * `before`: de varianten vóór deze stap, als de stap varianten heeft gemaakt; ongedaan maken zet die terug.
   */
  const place = (
    entries: { evaluation: NonNullable<typeof evaluation>; description: string; branchId?: string }[],
    undoLabel: string,
    before?: { branches: NonNullable<typeof schedule.branches> | null; branchesEnabled: boolean },
  ) => {
    const state = useAppStore.getState();
    const placement = placementNow();
    const rows = entries.flatMap((entry) => recipeEstimateItems(
      entry.evaluation,
      { ...placement, description: entry.description, branchId: entry.branchId },
      { id: () => crypto.randomUUID(), ifcGuid: generateIfcGuid },
    ));
    state.pushHistory(state.items, undoLabel, undefined, before);
    state.setItems([...state.items, ...rows]);
    const after = useAppStore.getState();
    after.updateDocument(after.activeDocumentId, { isModified: true });
    onClose();
  };

  const insert = () => {
    if (!evaluation.valid) return;
    place([{ evaluation, description: recipe.name }], t('dialogs:costRecipe.undoInsert', { name: recipe.name }));
  };

  /** Elke geldige variant als variant van de begroting, met zijn eigen post. */
  const insertVariants = () => {
    if (!comparison) return;
    const valid = comparison.variants.filter((v) => v.evaluation.valid);
    if (valid.length === 0) return;
    const state = useAppStore.getState();
    const before = {
      branches: state.schedule.branches ? [...state.schedule.branches] : null,
      branchesEnabled: state.schedule.branchesEnabled === true,
    };
    if (!state.schedule.branchesEnabled) state.toggleBranchesEnabled();
    const parentVariant = recipeVariantParent(state.items, placementNow().parentId);
    const entries = valid.map((v) => ({
      evaluation: v.evaluation,
      description: `${recipe.name}: ${v.name}`,
      branchId: useAppStore.getState().addBranch(v.name, parentVariant),
    }));
    place(entries, t('dialogs:costRecipe.undoInsertVariants', { name: recipe.name, count: entries.length }), before);
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const result = parseRecipeFile(await file.text());
    setImportErrors(result.errors);
    if (!result.recipe) return;
    try {
      setOwn(saveOwnRecipe(result.recipe));
    } catch {
      setImportErrors([t('dialogs:saveRecipe.notStored')]);
      return;
    }
    select(result.recipe);
  };

  const exportFile = async () => {
    const fileName = `${recipe.id}.json`;
    // In de desktop-app doet een browserdownload niets: daar een opslaan-venster.
    if (isTauriEnvironment()) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const { writeTextFile } = await import('@tauri-apps/plugin-fs');
        const picked = await save({ defaultPath: fileName, filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (picked) await writeTextFile(picked as string, recipeFileText(recipe));
      } catch (err) {
        setImportErrors([err instanceof Error ? err.message : String(err)]);
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([recipeFileText(recipe)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const remove = () => {
    confirmThen(`${t('dialogs:costRecipe.remove')}: ${recipe.name}?`, () => {
      setOwn(removeOwnRecipe(recipe.id));
      if (builtIn[0]) select(builtIn[0]);
    });
  };

  const quantity = (value: number) => formatDecimals(value, 0, 3);
  const priceDate = isOwn && recipe.priceDate ? new Date(`${recipe.priceDate}T00:00:00`) : null;
  const best = comparison?.variants.find((v) => v.rank === 1);

  return (
    <Modal open={open} onClose={onClose} title={t('dialogs:costRecipe.title')} className="cost-recipe-modal" helpTopic="price-libraries">
      <div className="cost-recipe">
        <nav className="cost-recipe-list" aria-label={t('dialogs:costRecipe.recipes')}>
          <div className="cost-recipe-heading">{t('dialogs:costRecipe.builtIn')}</div>
          {builtIn.map((r) => (
            <button key={r.id} type="button" className={`cost-recipe-item${r.id === recipe.id ? ' active' : ''}`} aria-current={r.id === recipe.id} onClick={() => select(r)}>{r.name}</button>
          ))}
          <div className="cost-recipe-heading">{t('dialogs:costRecipe.own')}</div>
          {own.map((r) => (
            <button key={r.id} type="button" className={`cost-recipe-item${r.id === recipe.id ? ' active' : ''}`} aria-current={r.id === recipe.id} onClick={() => select(r)}>{r.name}</button>
          ))}
          <input ref={fileInput} type="file" accept=".json,application/json" hidden
            onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="cost-recipe-file">
            <button type="button" className="cost-recipe-action" onClick={() => fileInput.current?.click()}>{t('dialogs:costRecipe.import')}</button>
            <button type="button" className="cost-recipe-action" onClick={() => { void exportFile(); }}>{t('dialogs:costRecipe.export')}</button>
            {isOwn && <button type="button" className="cost-recipe-action" onClick={remove}>{t('dialogs:costRecipe.remove')}</button>}
          </div>
          {importErrors.length > 0 && (
            <ul className="cost-recipe-errors" role="alert">
              {importErrors.slice(0, 5).map((message) => <li key={message}>{message}</li>)}
            </ul>
          )}
        </nav>

        <section className="cost-recipe-params" aria-label={t('dialogs:costRecipe.dimensions')}>
          <h3>{t('dialogs:costRecipe.dimensions')}</h3>
          {recipe.description && <p className="cost-recipe-description">{recipe.description}</p>}
          {recipe.parameters.map((p) => {
            const id = `${fieldId}-${p.key}`;
            const set = (value: string) => setFields((current) => ({ ...current, [p.key]: value }));
            return (
              <div className="cost-recipe-field" key={p.key}>
                <label htmlFor={id}>{p.label}</label>
                {p.type === 'select'
                  ? <select id={id} value={fields[p.key] ?? ''} onChange={(e) => set(e.target.value)}>
                      {(p.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label ?? o.value}</option>)}
                    </select>
                  : <input id={id} inputMode="decimal" value={fields[p.key] ?? ''} onChange={(e) => set(e.target.value)} />}
                <span className="cost-recipe-unit">{p.unit ? formatUnit(p.unit, t) : ''}</span>
              </div>
            );
          })}
        </section>

        <section className="cost-recipe-result" aria-label={t('dialogs:costRecipe.breakdown')}>
          <h3>{t('dialogs:costRecipe.breakdown')}</h3>
          {errors.length > 0
            ? <ul className="cost-recipe-errors" role="alert">{errors.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>
            : <>
                <table className="cost-recipe-lines cost-recipe-breakdown">
                  <thead>
                    <tr>
                      <th>{t('common:description')}</th>
                      <th className="num">{t('common:quantity')}</th>
                      <th className="num">{t('common:unitPrice')}</th>
                      <th className="num">{t('grid:columns.amount')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evaluation.lines.map((line) => (
                      <tr key={line.id}>
                        <td title={resourceTypeLabel(line.resourceType, t)}>{line.description}{line.indicative && <span className="cost-recipe-mark" aria-hidden="true">{"\u00a0*"}</span>}</td>
                        <td className="num">{quantity(line.quantity)} {formatUnit(line.unit, t)}</td>
                        <td className="num muted">{money(line.unitPrice)}</td>
                        <td className="num">{money(line.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="cost-recipe-total">
                      <td colSpan={3}>{t('dialogs:costRecipe.total')}</td>
                      <td className="num">{money(evaluation.total)}</td>
                    </tr>
                    <tr>
                      <td colSpan={3}>{t('dialogs:costRecipe.perUnit', { unit: formatUnit(evaluation.unit, t) })}</td>
                      <td className="num">{evaluation.costPerUnit == null ? '' : money(evaluation.costPerUnit)}</td>
                    </tr>
                    <tr className="muted">
                      <td colSpan={3}>{t('dialogs:costRecipe.hours')}</td>
                      <td className="num">{formatDecimals(evaluation.labourHours, 1, 2)}</td>
                    </tr>
                  </tfoot>
                </table>
                {priceDate && !Number.isNaN(priceDate.getTime()) && <p className="cost-recipe-note">{t('common:workspace.pricing.date')}: {priceDate.toLocaleDateString(language)}</p>}
                {indicative && <p className="cost-recipe-note" role="note">* {t('dialogs:costRecipe.indicative')}</p>}
                {otherCurrency && <p className="cost-recipe-note" role="note">{t('dialogs:costRecipe.otherCurrency', { recipe: recipeCurrency, estimate: estimateCurrency })}</p>}
              </>}
        </section>
      </div>

      <section className="cost-recipe-variants" aria-label={t('dialogs:costRecipe.variants')}>
        <div className="cost-recipe-variants-head">
          <h3>{t('dialogs:costRecipe.variants')}</h3>
          <button type="button" className="modal-btn modal-btn-secondary" onClick={addVariant} disabled={!evaluation.valid}>{t('dialogs:costRecipe.addVariant')}</button>
        </div>
        {comparison
          ? <table className="cost-recipe-lines">
              <thead>
                <tr>
                  <th>{t('dialogs:costRecipe.variant')}</th>
                  <th className="num">{t('dialogs:costRecipe.total')}</th>
                  <th className="num">{t('dialogs:costRecipe.perUnit', { unit: formatUnit(evaluation.unit, t) })}</th>
                  <th className="num">{t('dialogs:costRecipe.difference')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {comparison.variants.map((v) => (
                  <tr key={v.name} className={v.rank === 1 ? 'cost-recipe-best' : undefined}>
                    <td>{v.name}{v.rank === 1 && <span className="cost-recipe-best-label">{t('dialogs:costRecipe.cheapest')}</span>}</td>
                    <td className="num">{v.evaluation.valid ? money(v.evaluation.total) : ''}</td>
                    <td className="num">{v.evaluation.costPerUnit == null ? '' : money(v.evaluation.costPerUnit)}</td>
                    <td className="num muted">
                      {!v.evaluation.valid ? t('dialogs:costRecipe.invalid')
                        : v.rank === 1 || !best?.evaluation.costPerUnit || v.evaluation.costPerUnit == null ? ''
                        : `+ ${formatDecimals((v.evaluation.costPerUnit / best.evaluation.costPerUnit - 1) * 100, 1)}%`}
                    </td>
                    <td className="num">
                      <button type="button" className="cost-recipe-x" aria-label={t('dialogs:costRecipe.removeVariant', { name: v.name })}
                        onClick={() => setVariants((list) => list.filter((entry) => entry.name !== v.name))}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          : <p className="cost-recipe-description">{t('dialogs:costRecipe.variantsHint')}</p>}
      </section>

      <div className="modal-footer">
        <button type="button" className="modal-btn modal-btn-secondary" onClick={insertVariants} disabled={!comparison || !comparison.variants.some((v) => v.evaluation.valid)}>{t('dialogs:costRecipe.insertVariants')}</button>
        <button type="button" className="modal-btn modal-btn-primary" onClick={insert} disabled={!evaluation.valid}>{t('dialogs:costRecipe.insert')}</button>
      </div>
    </Modal>
  );
}
