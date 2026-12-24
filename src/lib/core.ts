/** Browser-independent API. Safe to import in Node.js, workers and servers. */
import type { ProjectFile } from '../types/costModel';
import { effectiveTarieven, recalculateItems } from '../services/calculation/calculator';

/** Recalculate a project without mutating the input or changing its metadata. */
export function calculateProject(project: ProjectFile): ProjectFile {
  return {
    ...project,
    items: recalculateItems(project.items, effectiveTarieven(project.schedule), project.schedule?.priceRounding, project.schedule?.measurementDecimals),
  };
}

export {
  recalculateItems, normalizeItemOrder, getKostprijs, getGrandTotal,
  getStaartBreakdown, computeKostprijsBreakdown, computeStaartItemBreakdowns,
} from '../services/calculation/calculator';
export type { KostprijsBreakdown, StaartBreakdown } from '../services/calculation/calculator';
export { serializeProject, deserializeProject } from '../services/file/fileService';
export { getQuantityOrigin, resolveQuantityOrigin, captureQuantityOrigin } from '../services/quantity/quantityOrigin';
export type { QuantityOrigin, QuantityOriginInfo, QuantityOriginContext } from '../services/quantity/quantityOrigin';
export { reviewBudget } from '../services/review/budgetReview';
export { capturePriceOrigin, previewPriceUpdates, applyPriceUpdateRows } from '../services/pricing/priceUpdates';
export type { PriceUpdatePlan, PriceUpdateRow, PriceUpdateStatus } from '../services/pricing/priceUpdates';
export { compareIfcRevisions } from '../services/revisions/ifcRevisions';
export type { IfcRevisionDifference } from '../services/revisions/ifcRevisions';
export type { BudgetReviewReport, BudgetReviewIssue, BudgetReviewContext, ReviewCode, ReviewCategory, ReviewFilter } from '../services/review/budgetReview';
export {
  evaluateRecipe, compareRecipeVariants, listRecipes, getRecipe, localizeRecipe, applyRecipeTexts, validateRecipe, evaluateFormula, RecipeFormulaError,
  recipeEstimateItems, recipePlacementFor, recipeFromPost, parseRecipeFile, recipeFileText,
} from '../services/recipes';
export type {
  CostRecipe, RecipeParameter, RecipeParameterOption, RecipeDerived, RecipeComponent, RecipeLabour,
  RecipeConstraint, RecipeClassification, RecipeContext, RecipeIssue, RecipeIssueCode, RecipeLine,
  RecipeEvaluation, RecipeVariantInput, RecipeVariantResult, RecipeComparison, RecipeValue,
  PostRecipeOptions, PostRecipeProblem, PostRecipeResult,
} from '../services/recipes';
export type {
  ProjectFile, CostItem, CostSchedule, CompanyInfo, CostUnit, RowType,
  ResourceType, SubSheet, SpreadsheetsData,
} from '../types/costModel';
