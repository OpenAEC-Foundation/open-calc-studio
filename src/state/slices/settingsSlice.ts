import type { StateCreator } from 'zustand';
import { normalizePageSize, defaultPageSize } from '@/services/print/paperSizes';
import { newEstimateCountry } from '@/services/project/newEstimateCountry';
import { defaultSettings, saveSettings, type AppSettings } from '@/utils/settings';

export interface SettingsSlice {
  settings: AppSettings;
  setSettings: (settings: AppSettings) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
}

export const createSettingsSlice: StateCreator<SettingsSlice> = (set, get) => ({
  settings: { ...defaultSettings },

  setSettings: (settings) => set(() => ({ settings, pageSize: normalizePageSize(settings.reportPageSize) ?? defaultPageSize((get() as unknown as { schedule?: { country?: string } }).schedule?.country ?? newEstimateCountry(settings.lastCountry)) })),

  updateSettings: (partial) =>
    set((state) => {
      const updated = { ...state.settings, ...partial };
      void saveSettings(updated);
      return { settings: updated };
    }),
});
