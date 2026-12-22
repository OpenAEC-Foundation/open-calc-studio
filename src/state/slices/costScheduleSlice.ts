import type { StateCreator } from 'zustand';
import type { CostItem, CostSchedule, ProjectProperty, Branch } from '@/types/costModel';
import { createDefaultProjectProperties } from '@/types/costModel';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { normalizePriceRounding } from '@/services/calculation/priceRounding';
import { applyMeasurementDecimals, hasMeasurementLines, measurementDecimalsOf } from '@/services/measurement/measurementLines';
import { withReferenceHistory } from '@/services/measurement/measurementRefs';
import { getCachedOsUsername } from '@/services/system/osUser';

export interface CostScheduleSlice {
  schedule: CostSchedule;
  setSchedule: (schedule: Partial<CostSchedule>) => void;
  resetSchedule: () => void;
  updateTarieven: (tarieven: Record<string, number>) => void;
  updateProjectProperty: (id: string, field: keyof ProjectProperty, value: any) => void;
  addProjectProperty: () => void;
  removeProjectProperty: (id: string) => void;
  // Wijzigingen bijhouden ("track changes")
  /** Zet wijzigingen-bijhouden aan (baseline = nu) of uit (wist de markeringen). */
  toggleChangeTracking: () => void;
  /** Wis de huidige markeringen maar blijf bijhouden (baseline naar nu). */
  clearChangeMarks: () => void;
  /** Hoe gewijzigde regels gemarkeerd worden: hele regel of alleen de cel. */
  setChangeDisplayMode: (mode: 'row' | 'cell') => void;
  /** Of wijzigingsmarkeringen ook in de rapportage-PDF getoond worden. */
  setReportShowChanges: (show: boolean) => void;
  // Branches (budget variants)
  toggleBranchesEnabled: () => void;
  /** Adds a branch; pass `id` for a fixed id (e.g. 'main'). An existing id is returned as-is. */
  addBranch: (name: string, parentId: string | null, id?: string) => string;
  removeBranch: (id: string) => void;
  renameBranch: (id: string, name: string) => void;
  setActiveBranch: (id: string | undefined) => void;
}

export const createCostScheduleSlice: StateCreator<CostScheduleSlice> = (set, get) => {
  /** Markeer het actieve document als gewijzigd (zelfde API als costItemsSlice). */
  const markModified = () => {
    const s = get() as any;
    if (s.activeDocumentId && s.updateDocument) {
      s.updateDocument(s.activeDocumentId, { isModified: true });
    }
  };

  const edit = (patch: Partial<CostScheduleSlice> | ((state: CostScheduleSlice) => Partial<CostScheduleSlice>)) => { set(patch); markModified(); };

  return {
  schedule: createDefaultSchedule(),
  setSchedule: (partial) => {
    const state = get() as any;
    const schedule = { ...state.schedule, ...partial };
    // Een andere afrondingsregel (MCP update_schedule, extensie-API, een
    // geladen bestand) moet direct doorrekenen, net als updateTarieven; anders
    // blijven de oude bedragen staan tot de eerstvolgende bewerking (#83).
    // Alleen als de werkende regel echt verandert: null en undefined rekenen
    // allebei onafgerond. Andere velden gedragen
    // zich als voorheen (geen herberekening, niet als gewijzigd markeren).
    const rekenregel = (r: CostSchedule['priceRounding']) => JSON.stringify(normalizePriceRounding(r));
    const priceRoundingChanged = 'priceRounding' in partial && rekenregel(partial.priceRounding) !== rekenregel(state.schedule.priceRounding);
    // Andere decimalen voor de afmetingenstaat (#139): elke post met meetregels
    // krijgt meteen de som op de nieuwe decimalen, met een regel in zijn
    // historie. Bij het openen van een bestand komt de begroting pas daarna
    // (setItems): de nieuwe tab heeft dan nog geen meetregels, er gebeurt niets.
    const fromDecimals = measurementDecimalsOf(state.schedule);
    const toDecimals = measurementDecimalsOf(schedule);
    if (priceRoundingChanged || fromDecimals !== toDecimals) {
      const items = recalculateItems(applyMeasurementDecimals(state.items, fromDecimals, toDecimals),
        effectiveTarieven(schedule), schedule.priceRounding, schedule.measurementDecimals);
      // De historie pas na het doorrekenen: een post met een verwijzing krijgt
      // zo zijn eindwaarde, niet een tussenstand.
      set({ schedule, items: fromDecimals === toDecimals ? items
        : withReferenceHistory(state.items, items, null, getCachedOsUsername(), Date.now(), hasMeasurementLines) } as any);
      return;
    }
    set({ schedule });
  },
  resetSchedule: () => set({ schedule: createDefaultSchedule() }),

  toggleChangeTracking: () => {
    set((state) => ({
      schedule: {
        ...state.schedule,
        changeTrackingSince: state.schedule.changeTrackingSince ? null : new Date().toISOString(),
      },
    }));
    markModified();
  },

  clearChangeMarks: () => {
    if (!get().schedule.changeTrackingSince) return;
    set((state) => ({
      schedule: { ...state.schedule, changeTrackingSince: new Date().toISOString() },
    }));
    markModified();
  },

  setChangeDisplayMode: (mode) => {
    set((state) => ({ schedule: { ...state.schedule, changeDisplayMode: mode } }));
    markModified();
  },

  setReportShowChanges: (show) => {
    set((state) => ({ schedule: { ...state.schedule, reportShowChanges: show } }));
    markModified();
  },
  updateProjectProperty: (id, field, value) => {
    set((state) => {
      const props = (state.schedule.projectProperties ?? createDefaultProjectProperties()).map((p) =>
        p.id === id ? { ...p, [field]: value } : p,
      );
      return { schedule: { ...state.schedule, projectProperties: props } };
    });
    markModified();
  },
  addProjectProperty: () => {
    set((state) => {
      const props = [...(state.schedule.projectProperties ?? createDefaultProjectProperties())];
      props.push({
        id: crypto.randomUUID(),
        name: '',
        value: null,
        unit: '',
        isDefault: false,
      });
      return { schedule: { ...state.schedule, projectProperties: props } };
    });
    markModified();
  },
  removeProjectProperty: (id) => {
    set((state) => {
      const props = (state.schedule.projectProperties ?? createDefaultProjectProperties()).filter(
        (p) => p.id !== id,
      );
      return { schedule: { ...state.schedule, projectProperties: props } };
    });
    markModified();
  },
  toggleBranchesEnabled: () =>
    edit((state) => ({
      schedule: {
        ...state.schedule,
        branchesEnabled: !state.schedule.branchesEnabled,
        // Initialize with main branch if toggling on and no branches exist
        branches: !state.schedule.branchesEnabled && (!state.schedule.branches || state.schedule.branches.length === 0)
          ? [{ id: 'main', name: 'main', parentId: null, color: '#3b82f6' }]
          : state.schedule.branches,
      },
    })),
  addBranch: (name, parentId, fixedId) => {
    if (fixedId && (get().schedule.branches ?? []).some(b => b.id === fixedId)) return fixedId;
    const id = fixedId ?? crypto.randomUUID();
    const branch: Branch = { id, name, parentId };
    edit((state) => ({
      schedule: {
        ...state.schedule,
        branches: [...(state.schedule.branches ?? []), branch],
      },
    }));
    return id;
  },
  removeBranch: (id) =>
    edit((state) => {
      if (id === 'main') return state; // cannot remove main
      // Remove branch and all descendants
      const toRemove = new Set<string>([id]);
      let changed = true;
      const branches = state.schedule.branches ?? [];
      while (changed) {
        changed = false;
        for (const b of branches) {
          if (b.parentId && toRemove.has(b.parentId) && !toRemove.has(b.id)) {
            toRemove.add(b.id);
            changed = true;
          }
        }
      }
      // De regels van de verwijderde varianten gaan naar de variant erboven.
      // Anders bleven ze achter met een variant die niet meer bestaat:
      // verborgen, maar in de opgeslagen totalen nog meegeteld (knownbug 162).
      const parentId = branches.find(b => b.id === id)?.parentId;
      const target = parentId && branches.some(b => b.id === parentId) ? parentId : 'main';
      const items: CostItem[] = (state as any).items ?? [];
      const moved = items.some(item => item.branchId && toRemove.has(item.branchId));
      return {
        ...((moved ? { items: items.map(item => item.branchId && toRemove.has(item.branchId) ? { ...item, branchId: target } : item) } : {}) as Partial<CostScheduleSlice>),
        schedule: {
          ...state.schedule,
          branches: branches.filter(b => !toRemove.has(b.id)),
          activeBranchId: toRemove.has(state.schedule.activeBranchId ?? '') ? undefined : state.schedule.activeBranchId,
        },
      };
    }),
  renameBranch: (id, name) =>
    edit((state) => ({
      schedule: {
        ...state.schedule,
        branches: (state.schedule.branches ?? []).map(b => b.id === id ? { ...b, name } : b),
      },
    })),
  setActiveBranch: (id) => {
    if (get().schedule.activeBranchId === id) return;
    edit((state) => ({
      schedule: { ...state.schedule, activeBranchId: id },
    }));
  },
  updateTarieven: (tarieven) => {
    const state = get() as any;
    const newSchedule = { ...state.schedule, tarieven };
    const newItems = recalculateItems(state.items, effectiveTarieven(newSchedule), newSchedule.priceRounding, newSchedule.measurementDecimals);
    set({ schedule: newSchedule, items: newItems } as any);
    // Markeer het actieve document als gewijzigd (documents is een array
    // met isModified; de oude Map/activeDocId-variant was dode code).
    if (state.activeDocumentId && state.updateDocument) {
      state.updateDocument(state.activeDocumentId, { isModified: true });
    }
  },
  };
};
