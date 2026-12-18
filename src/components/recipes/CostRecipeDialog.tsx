import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './CostRecipeDialog.css';
import Modal from '../common/Modal';
import { useAppStore } from '@/state/appStore';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';
import {
  compareRecipeVariants, evaluateRecipe, listRecipes, recipeEstimateItems, recipePlacementFor,
  type CostRecipe, type RecipeContext, type RecipeParameter, type RecipeVariantInput,
} from '@/services/recipes';
import { loadOwnRecipes, parseRecipeFile, recipeFileText, removeOwnRecipe, saveOwnRecipe } from '@/services/recipes/ownRecipes';
import { useMoney } from '@/hooks/useMoney';
import { formatUnit } from '@/i18n/formatUnit';
import { formatDecimals, getNumberLocale } from '@/utils/formatting';
import { formatInputNumber, parseLocaleNumber, usesDecimalComma } from '@/utils/numberInput';
import { resourceTypeLabel } from '@/components/grid/resourceTypeLabel';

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
 * Korte naam van een variant: de waarden die van de standaard afwijken
 * ("h 221, C18"); wijkt er niets af, dan alle maten.
 */
function variantName(recipe: CostRecipe, fields: FieldValues, comma: boolean): string {
  const defaults = defaultFields(recipe, comma);
  const part = (p: RecipeParameter) => (p.type === 'number' ? `${p.key} ${fields[p.key]}` : fields[p.key]);
  const changed = recipe.parameters.filter((p) => fields[p.key] !== defaults[p.key]);
  return (changed.length > 0 ? changed : recipe.parameters.filter((p) => p.type === 'number')).map(part).join(', ');
}

export default function CostRecipeDialog({ open, onClose }: CostRecipeDialogProps) {
  const { t } = useTranslation(['dialogs', 'common']);
  const fieldId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const money = useMoney({ keepZero: true });
  const comma = usesDecimalComma(getNumberLocale());
  const schedule = useAppStore((s) => s.schedule);
  const resourceLibrary = useAppStore((s) => s.resourceLibrary);

  const builtIn = useMemo(() => listRecipes(), []);
  const [own, setOwn] = useState<CostRecipe[]>(() => loadOwnRecipes());
  const [selectedId, setSelectedId] = useState<string>(builtIn[0]?.id ?? '');
  const recipe = useMemo(() => [...builtIn, ...own].find((r) => r.id === selectedId) ?? builtIn[0], [builtIn, own, selectedId]);
  const [fields, setFields] = useState<FieldValues>(() => (recipe ? defaultFields(recipe, comma) : {}));
  const [variants, setVariants] = useState<RecipeVariantInput[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const context: RecipeContext = useMemo(
    () => ({ priceLibrary: resourceLibrary, tarieven: effectiveTarieven(schedule) }),
    [resourceLibrary, schedule],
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
  const indicative = evaluation.issues.some((i) => i.code === 'INDICATIVE_PRICE');
  const isOwn = own.some((r) => r.id === recipe.id);

  const addVariant = () => {
    const name = variantName(recipe, fields, comma);
    setVariants((list) => [...list.filter((v) => v.name !== name), { name, parameters }]);
  };

  /** Zet één of meer doorgerekende recepten als post met regels in de begroting: één ongedaan-stap. */
  const place = (entries: { evaluation: NonNullable<typeof evaluation>; description: string; branchId?: string }[], undoLabel: string) => {
    const state = useAppStore.getState();
    // De cursor kan op een rij staan zonder dat die als actieve post is vastgelegd.
    const activeId = state.activeItemId ?? state.getGridRows()[state.activeRow]?.id ?? null;
    const placement = recipePlacementFor(state.items, activeId);
    const rows = entries.flatMap((entry) => recipeEstimateItems(
      entry.evaluation,
      { ...placement, description: entry.description, branchId: entry.branchId },
      { id: () => crypto.randomUUID(), ifcGuid: generateIfcGuid },
    ));
    state.pushHistory(state.items, undoLabel);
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
    if (!state.schedule.branchesEnabled) state.toggleBranchesEnabled();
    const entries = valid.map((v) => ({
      evaluation: v.evaluation,
      description: `${recipe.name}: ${v.name}`,
      branchId: useAppStore.getState().addBranch(v.name, null),
    }));
    place(entries, t('dialogs:costRecipe.undoInsertVariants', { name: recipe.name, count: entries.length }));
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const result = parseRecipeFile(await file.text());
    setImportErrors(result.errors);
    if (!result.recipe) return;
    setOwn(saveOwnRecipe(result.recipe));
    select(result.recipe);
  };

  const exportFile = () => {
    const url = URL.createObjectURL(new Blob([recipeFileText(recipe)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${recipe.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const remove = () => {
    setOwn(removeOwnRecipe(recipe.id));
    if (builtIn[0]) select(builtIn[0]);
  };

  const quantity = (value: number) => formatDecimals(value, 0, 3);
  const best = comparison?.variants.find((v) => v.rank === 1);

  return (
    <Modal open={open} onClose={onClose} title={t('dialogs:costRecipe.title')} className="cost-recipe-modal">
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
          <button type="button" className="cost-recipe-action" onClick={() => fileInput.current?.click()}>{t('dialogs:costRecipe.import')}</button>
          <button type="button" className="cost-recipe-action" onClick={exportFile}>{t('dialogs:costRecipe.export')}</button>
          {isOwn && <button type="button" className="cost-recipe-action" onClick={remove}>{t('dialogs:costRecipe.remove')}</button>}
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
            const label = p.unit ? `${p.label} (${p.unit})` : p.label;
            const set = (value: string) => setFields((current) => ({ ...current, [p.key]: value }));
            return (
              <div className="cost-recipe-field" key={p.key}>
                <label htmlFor={id}>{label}</label>
                {p.type === 'select'
                  ? <select id={id} value={fields[p.key] ?? ''} onChange={(e) => set(e.target.value)}>
                      {(p.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label ?? o.value}</option>)}
                    </select>
                  : <input id={id} inputMode="decimal" value={fields[p.key] ?? ''} onChange={(e) => set(e.target.value)} />}
              </div>
            );
          })}
        </section>

        <section className="cost-recipe-result" aria-label={t('dialogs:costRecipe.breakdown')}>
          <h3>{t('dialogs:costRecipe.breakdown')}</h3>
          {errors.length > 0
            ? <ul className="cost-recipe-errors" role="alert">{errors.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>
            : <>
                <table className="cost-recipe-lines">
                  <tbody>
                    {evaluation.lines.map((line) => (
                      <tr key={line.id}>
                        <td title={resourceTypeLabel(line.resourceType, t)}>{line.description}{line.priceSource === 'recipe' && <span className="cost-recipe-mark" aria-hidden="true"> *</span>}</td>
                        <td className="num muted">{quantity(line.quantity)} {formatUnit(line.unit, t)}</td>
                        <td className="num">{money(line.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cost-recipe-totals">
                  <div><span>{t('dialogs:costRecipe.total')}</span><strong>{money(evaluation.total)}</strong></div>
                  <div><span>{t('dialogs:costRecipe.perUnit', { unit: formatUnit(evaluation.unit, t) })}</span><strong>{evaluation.costPerUnit == null ? '' : money(evaluation.costPerUnit)}</strong></div>
                  <div><span>{t('dialogs:costRecipe.hours')}</span><strong>{formatDecimals(evaluation.labourHours, 1, 2)}</strong></div>
                </div>
                {indicative && <p className="cost-recipe-warning" role="note">* {t('dialogs:costRecipe.indicative')}</p>}
              </>}
        </section>
      </div>

      <section className="cost-recipe-variants" aria-label={t('dialogs:costRecipe.variants')}>
        <div className="cost-recipe-variants-head">
          <h3>{t('dialogs:costRecipe.variants')}</h3>
          <button type="button" onClick={addVariant} disabled={!evaluation.valid}>{t('dialogs:costRecipe.addVariant')}</button>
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
                  <tr key={v.name}>
                    <td>{v.name}{v.rank === 1 && <span className="cost-recipe-badge">{t('dialogs:costRecipe.cheapest')}</span>}</td>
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
        {comparison && !comparison.allChecked && <p className="cost-recipe-description">{t('dialogs:costRecipe.notChecked')}</p>}
      </section>

      <div className="cost-recipe-buttons">
        <button type="button" onClick={insertVariants} disabled={!comparison || !comparison.variants.some((v) => v.evaluation.valid)}>{t('dialogs:costRecipe.insertVariants')}</button>
        <button type="button" className="primary" onClick={insert} disabled={!evaluation.valid}>{t('dialogs:costRecipe.insert')}</button>
      </div>
    </Modal>
  );
}
