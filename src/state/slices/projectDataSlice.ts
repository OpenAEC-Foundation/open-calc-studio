import type { StateCreator } from 'zustand';
import type { OfferteDocument, ProjectInfo } from '@/types/costModel';
import { createDefaultProjectInfo } from '@/types/costModel';

export interface ProjectDataSlice {
  /**
   * The quotation of an opened file. The screens for it are gone (#129); the
   * data stays, so saving a file writes back what was in it. A new estimate has none.
   */
  offerte: OfferteDocument | undefined;
  setOfferte: (doc: OfferteDocument | undefined) => void;

  includeCover: boolean;
  includeSummary: boolean;
  toggleIncludeCover: () => void;
  toggleIncludeSummary: () => void;

  projectInfo: ProjectInfo;
  setProjectInfo: (updates: Partial<ProjectInfo>) => void;
}

export const createProjectDataSlice: StateCreator<ProjectDataSlice, [], [], ProjectDataSlice> = (set) => ({
  offerte: undefined,
  setOfferte: (offerte) => set({ offerte }),

  includeCover: false,
  includeSummary: false,
  toggleIncludeCover: () => set((s) => ({ includeCover: !s.includeCover })),
  toggleIncludeSummary: () => set((s) => ({ includeSummary: !s.includeSummary })),

  projectInfo: createDefaultProjectInfo(),
  setProjectInfo: (updates) => set((s) => ({ projectInfo: { ...s.projectInfo, ...updates } })),
});
