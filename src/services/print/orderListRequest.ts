/**
 * The choices and names for the order list (#347): which supplier and with or
 * without prices are choices of the report screen, kept in the store; the
 * names and kinds of material come from the price lists on this computer.
 */
import { useAppStore } from '@/state/appStore';
import { getOwnLibrary, isOwnLibraryId, ownLibraryItems } from '@/services/pricing/ownLibraries';
import { OWN_ARTICLES_ID } from '@/services/pricing/ownPrices';
import { isBuiltInCatalogueId } from '@/services/pricing/priceLibraries';
import { catalogueOfArticle, type OrderListOptions, type OrderListSources } from '@/services/report/orderList';

export function orderListSources(): OrderListSources {
  // The library list of the estimate first; a price list that is switched off in it is read apart.
  const articles = new Map(useAppStore.getState().resourceLibrary.map((article) => [article.id, article]));
  const read = new Set<string>();
  return {
    // A list that is not on this computer keeps the name in its id.
    supplierName: (id) => (isBuiltInCatalogueId(id) || id === OWN_ARTICLES_ID ? null : getOwnLibrary(id)?.name ?? id),
    article: (articleId) => {
      const catalogue = catalogueOfArticle(articleId);
      if (!articles.has(articleId) && catalogue !== null && !read.has(catalogue)) {
        read.add(catalogue);
        for (const article of ownLibraryItems(catalogue) ?? []) articles.set(article.id, article);
      }
      const article = articles.get(articleId);
      if (!article) return null;
      // Articles that came along in a project file got their code from a line of the estimate, so that says nothing about the list.
      const fromList = catalogue !== null && (isOwnLibraryId(catalogue) || isBuiltInCatalogueId(catalogue));
      return { code: fromList ? article.code : null, category: article.category };
    },
  };
}

/** What the report screen says about the order list; undefined for another report. */
export function orderListOptionsFor(reportView: string): OrderListOptions | undefined {
  if (reportView !== 'orderList') return undefined;
  const { reportOrderSupplier, reportOrderPrices } = useAppStore.getState();
  return { sources: orderListSources(), supplier: reportOrderSupplier, prices: reportOrderPrices };
}
