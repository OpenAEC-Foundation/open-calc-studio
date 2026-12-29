import type { StateCreator } from 'zustand';
import type { AppStore } from '@/state/appStore';
import type { ResourceLibraryItem } from '@/types/costModel';
import { parseLibraryJson } from '@/services/pricing/libraryJson';
import { builtInLibraryItems, DEFAULT_PRICE_COUNTRY } from '@/services/pricing/priceLibraries';
import { withOwnPrices } from '@/services/pricing/ownPrices';

export { parseLibraryJson };

export interface ResourceLibrarySlice {
  resourceLibrary: ResourceLibraryItem[];
  resourcePickerOpen: boolean;
  resourcePickerParentId: string | null;
  /** Said in the picker when it opens, e.g. after importing a price library. */
  resourcePickerNotice: string | null;
  setResourceLibrary: (items: ResourceLibraryItem[]) => void;
  loadLibraryFromJson: (json: unknown) => void;
  openResourcePicker: (parentId: string | null, notice?: string | null) => void;
  closeResourcePicker: () => void;
}

export const createResourceLibrarySlice: StateCreator<AppStore, [], [], ResourceLibrarySlice> = (set, get) => {
  return {
    resourceLibrary: builtInLibraryItems(DEFAULT_PRICE_COUNTRY),
    resourcePickerOpen: false,
    resourcePickerParentId: null,
    resourcePickerNotice: null,
    // Every way in shows the own prices, also for loose articles.
    setResourceLibrary: (items) => set({ resourceLibrary: withOwnPrices(items, get().schedule.currency) }),
    loadLibraryFromJson: (json) => {
      const items = parseLibraryJson(json);
      if (items.length > 0) {
        get().setResourceLibrary(items);
      }
    },
    openResourcePicker: (parentId, notice = null) => set({ resourcePickerOpen: true, resourcePickerParentId: parentId, resourcePickerNotice: notice }),
    closeResourcePicker: () => set({ resourcePickerOpen: false, resourcePickerParentId: null, resourcePickerNotice: null }),
  };
};
