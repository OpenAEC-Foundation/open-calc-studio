import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '@/components/common/ExcelCellPicker.css'; // gedeelde .modal-footer / .modal-btn
import './CostRecipeDialog.css';
import Modal from '../common/Modal';
import type { CostItem } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';
import { variantItems } from '@/services/grid/variantScope';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { evaluateRecipe, recipeFromPost, validateRecipe } from '@/services/recipes';
import type { RecipeLine } from '@/services/recipes';
import { loadOwnRecipes, saveOwnRecipe } from '@/services/recipes/ownRecipes';
import { formatUnit } from '@/i18n/formatUnit';
import { formatDecimals } from '@/utils/formatting';
import { useMoney } from '@/hooks/useMoney';
import { resourceTypeLabel } from '@/components/grid/resourceTypeLabel';

interface SaveRecipeDialogProps {
  post: CostItem;
  onClose: () => void;
}

/** Een begrotingspost bewaren als eigen recept (#233): per regel kies je of hij het aantal van de post volgt. */
export default function SaveRecipeDialog({ post, onClose }: SaveRecipeDialogProps) {
  const { t } = useTranslation(['dialogs', 'common']);
  const fieldId = useId();
  const items = useAppStore((s) => s.items);
  const schedule = useAppStore((s) => s.schedule);
  const [name, setName] = useState(post.description);
  const [fixedIds, setFixedIds] = useState<ReadonlySet<string>>(new Set());
  const money = useMoney({ keepZero: true });
  const [newId] = useState(() => `own-${crypto.randomUUID()}`);
  const [own] = useState(() => loadOwnRecipes());
  // Dezelfde naam nog eens bewaren vervangt het recept; anders staan er twee gelijke namen in de lijst.
  const existing = own.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase());
  const recipeId = existing?.id ?? newId;
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const saved = message !== null && !message.error;

  const result = useMemo(() => recipeFromPost(variantItems(items, schedule), post.id, {
    id: recipeId, name, fixedIds,
    quantityLabel: t('common:quantity'),
    currency: schedule.currency || 'EUR',
    priceDate: new Date().toISOString().slice(0, 10),
  }), [items, schedule, post.id, recipeId, name, fixedIds, t]);
  const recipe = 'recipe' in result ? result.recipe : null;
  const postQuantity = post.quantity ?? 0;
  const lines = useMemo(() => {
    if (!('recipe' in result)) return [];
    const at = (aantal: number) => new Map(evaluateRecipe(result.recipe, { aantal }, { tarieven: effectiveTarieven(schedule) }).lines.map((line) => [line.id, line]));
    const now = at(postQuantity);
    const one = at(1);
    const percentages = new Set(items.filter((item) => item.percentageBase).map((item) => item.id));
    return result.recipe.components.map((component, index) => {
      const sourceId = result.sources[index];
      return {
        component, sourceId, now: now.get(component.id), one: one.get(component.id),
        percentage: percentages.has(sourceId),
        // Een regel met prijs én loon wordt twee onderdelen: samen één keuze.
        first: result.sources.indexOf(sourceId) === index,
        split: result.sources.filter((id) => id === sourceId).length > 1,
      };
    });
  }, [result, postQuantity, schedule, items]);

  const amount = (value: number | undefined, unit: string) => `${formatDecimals(value ?? 0, 0, 4) || '0'} ${formatUnit(unit, t)}`;
  /** Een minregel heeft in het recept een negatieve prijs; hier staat hij zoals in de begroting. */
  const shown = (line: RecipeLine | undefined, unit: string, percentage: boolean) => (percentage
    ? money(line?.amount ?? 0)
    : amount((line?.quantity ?? 0) * ((line?.unitPrice ?? 0) < 0 ? -1 : 1), unit));
  const postUnit = formatUnit(recipe?.unit ?? post.unit, t);

  const setFixed = (id: string, fixed: boolean) => setFixedIds((current) => {
    const next = new Set(current);
    if (fixed) next.add(id); else next.delete(id);
    return next;
  });

  const save = () => {
    if (!recipe) return;
    // Een ongeldig recept valt bij het laden weg; dan liever nu een melding.
    const errors = validateRecipe(recipe);
    if (errors.length > 0) { setMessage({ text: errors[0], error: true }); return; }
    try {
      saveOwnRecipe(recipe);
      setMessage({ text: t('dialogs:saveRecipe.saved'), error: false });
    } catch {
      // Geen opslag toegestaan, of de opslag van de browser is vol.
      setMessage({ text: t('dialogs:saveRecipe.notStored'), error: true });
    }
  };

  let problem: string | null = null;
  if ('problem' in result) {
    problem = result.problem === 'unknownUnit'
      ? t('dialogs:saveRecipe.unknownUnit', { units: result.units?.join(', ') })
      : t(result.problem === 'noLines' ? 'dialogs:saveRecipe.noLines' : 'dialogs:saveRecipe.noQuantity');
  }

  return (
    <Modal open onClose={onClose} title={t('dialogs:saveRecipe.title')} className="save-recipe-modal" helpTopic="price-libraries">
      <div className="save-recipe">
        {problem || !recipe
          ? <p className="save-recipe-problem" role="alert">{problem}</p>
          : <>
              <div className="cost-recipe-field save-recipe-name">
                <label htmlFor={`${fieldId}-name`}>{t('dialogs:saveRecipe.name')}</label>
                <input id={`${fieldId}-name`} value={name} disabled={saved} onChange={(e) => setName(e.target.value)} />
                <span className="cost-recipe-unit">{t('dialogs:costRecipe.perUnit', { unit: postUnit })}</span>
              </div>
              <table className="cost-recipe-lines">
                <thead>
                  <tr>
                    <th>{t('common:review.columns.row')}</th>
                    <th className="num">{t('dialogs:saveRecipe.now', { quantity: amount(postQuantity, recipe.unit) })}</th>
                    <th className="num">{t('dialogs:saveRecipe.inRecipe')}</th>
                    <th className="save-recipe-follows">{t('dialogs:saveRecipe.follows')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map(({ component, sourceId, now, one, percentage, first, split }) => {
                    const unit = one?.unit ?? component.unit;
                    const fixed = !component.followsOutput;
                    return (
                      <tr key={component.id}>
                        <td>{component.description}{split && ` (${resourceTypeLabel(component.resourceType, t)})`}</td>
                        <td className="num">{shown(now, unit, percentage)}</td>
                        <td className="num">{fixed
                          ? shown(one, unit, percentage)
                          : t('dialogs:saveRecipe.ratio', { quantity: shown(one, unit, percentage), unit: postUnit })}</td>
                        <td className="save-recipe-follows">
                          {first && <select aria-label={`${t('dialogs:saveRecipe.follows')}: ${component.description}`} value={fixed ? 'fixed' : 'follows'} disabled={saved}
                            onChange={(e) => setFixed(sourceId, e.target.value === 'fixed')}>
                            <option value="follows">{t('dialogs:costRecipe.perUnit', { unit: postUnit })}</option>
                            <option value="fixed">{t('dialogs:saveRecipe.fixed')}</option>
                          </select>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {existing && !saved && <p className="cost-recipe-note" role="note">{t('dialogs:saveRecipe.replaces')}</p>}
              {'frozenPercentages' in result && result.frozenPercentages.length > 0 && (
                <p className="cost-recipe-note" role="note">{t('dialogs:saveRecipe.frozen', { names: result.frozenPercentages.join(', ') })}</p>
              )}
            </>}
      </div>
      <div className="modal-footer save-recipe-footer">
        {message && <span className={message.error ? 'save-recipe-problem' : undefined} role={message.error ? 'alert' : 'status'}>{message.text}</span>}
        {saved || problem
          ? <button type="button" className="modal-btn modal-btn-primary" onClick={(e) => { if (e.detail < 2) onClose(); /* de tweede klik van een dubbelklik op Opslaan */ }}>{t('common:close')}</button>
          : <button type="button" className="modal-btn modal-btn-primary" onClick={save} disabled={!name.trim()}>{t('common:save')}</button>}
      </div>
    </Modal>
  );
}
