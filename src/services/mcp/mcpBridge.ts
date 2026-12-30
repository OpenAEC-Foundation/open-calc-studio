/**
 * MCP Bridge — listens for Tauri events from the Rust WebSocket bridge
 * and applies mutations to the Zustand store so the UI updates live.
 */
import { useAppStore, type AppStore } from '@/state/appStore';
import type { CostItem, CostSchedule, ProjectFile, ResourceLibraryItem } from '@/types/costModel';
import { keepIfcxSource } from '@/services/file/openProject';
import { createDefaultSchedule } from '@/data/defaultBudget';
import i18next from 'i18next';
import { newEstimatePriceCountry } from '@/services/pricing/priceLibraries';
import { withoutOwnPrices } from '@/services/pricing/ownPrices';
import { handleApiExport } from './apiExports';
import { decimalSeparator } from '@/utils/formatting';

/**
 * The schedule of a tab MCP fills with its own rows: like before issue #115,
 * without a country (a guessed country would not match the rows it loads).
 */
const mcpSchedule = (): CostSchedule =>
  ({ ...createDefaultSchedule(), priceCountry: newEstimatePriceCountry(i18next.language) });

/** The parts of the store the REST API serves. */
const SNAPSHOT_FIELDS = ['schedule', 'items', 'companyInfo', 'subSheets', 'resourceLibrary', 'documents', 'activeDocumentId'] as const;
type SnapshotField = (typeof SNAPSHOT_FIELDS)[number];
const pickSnapshot = (s: AppStore) =>
  Object.fromEntries(SNAPSHOT_FIELDS.map((key) => [key, s[key]])) as unknown as Pick<AppStore, SnapshotField>;

/** Shape of the payload emitted by the Rust WS bridge. */
interface McpMutation {
  action: string;
  data: Record<string, unknown>;
  /** The estimate the change is for. Older MCP servers and the REST API leave it out: then it is the active one. */
  documentId?: string;
}

/**
 * Initialize the MCP bridge. Call once on app mount.
 * Returns a cleanup function to remove the event listener.
 */
export async function initMcpBridge(): Promise<() => void> {
  // Only works inside Tauri
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const { invoke } = await import('@tauri-apps/api/core');
    const { getCurrentWindow } = await import('@tauri-apps/api/window');

    // Tauri stuurt 'mcp-mutation' naar elk venster. Alleen het hoofdvenster verwerkt
    // API-wijzigingen en levert de snapshot voor de REST-API; anders kwam een regel in
    // ieder open documentvenster terecht (knownbug 186).
    if (getCurrentWindow().label !== 'main') return () => {};

    const unlistenFn = await listen<McpMutation>('mcp-mutation', (event) => {
      try {
        handleMutation(event.payload);
      } catch (e) {
        console.warn('[MCP Bridge] Change refused:', e);
      }
    });
    console.log('[MCP Bridge] Listening for mcp-mutation events');

    // Push state snapshots to the Tauri-side `api_push_state` command so the
    // REST API can serve live data. Debounced to a few hundred ms to batch
    // bursts of mutations.
    let pushTimer: ReturnType<typeof setTimeout> | null = null;
    // What Rust already has. Rows, libraries and the schedule (with its PDF drawings)
    // are large: what did not change is left out, and Rust keeps the one it has.
    // `null` is something else: Rust then has no value any more (ApiSnapshot::apply).
    let sent: Pick<AppStore, SnapshotField> | null = null;
    // Rust handles calls side by side. The next push starts only when the previous
    // one is finished, so an older state never replaces a newer one.
    let pushing = false;
    let pushAgain = false;
    const pushSnapshot = () => {
      const s = useAppStore.getState();
      const unchanged = (key: SnapshotField) => sent !== null && sent[key] === s[key];
      const changes = {
        schedule: unchanged('schedule') ? undefined : s.schedule,
        items: unchanged('items') ? undefined : s.items,
        companyInfo: s.companyInfo,
        subSheets: unchanged('subSheets') ? undefined : s.subSheets ?? [],
        branches: s.schedule?.branches ?? [],
        branchesEnabled: !!s.schedule?.branchesEnabled,
        activeBranchId: s.schedule?.activeBranchId ?? null,
        resourceLibrary: unchanged('resourceLibrary') ? undefined : s.resourceLibrary ?? [],
        documents: (s.documents ?? []).map((d: any) => ({
          id: d.id, fileName: d.fileName, filePath: d.filePath, isModified: d.isModified,
        })),
        activeDocumentId: s.activeDocumentId ?? null,
        staartBreakdown: null,
      };
      sent = pickSnapshot(s);
      pushing = true;
      invoke('api_push_state', { changes }).catch((e) => {
        // Rust may have missed this one: send everything the next time.
        sent = null;
        console.warn('[MCP Bridge] api_push_state failed:', e);
      }).finally(() => {
        pushing = false;
        if (pushAgain) {
          pushAgain = false;
          pushSnapshot();
        }
      });
    };
    const schedulePush = (state: AppStore, previous: AppStore) => {
      // Scrolling and selecting also write to the store; the API does not serve those.
      if (pushTimer || SNAPSHOT_FIELDS.every((key) => state[key] === previous[key])) return;
      pushTimer = setTimeout(() => {
        pushTimer = null;
        if (pushing) pushAgain = true;
        else pushSnapshot();
      }, 200);
    };
    // Push once on init
    pushSnapshot();
    // Push when something the API serves changed
    const unsubscribe = useAppStore.subscribe(schedulePush);

    return () => {
      unlistenFn();
      unsubscribe();
      if (pushTimer) clearTimeout(pushTimer);
      pushAgain = false;
    };
  } catch (e) {
    // Not running in Tauri (e.g. browser dev mode)
    console.log('[MCP Bridge] Not in Tauri environment, bridge inactive', e);
    return () => {};
  }
}

// Acties die de begrotingsregels wijzigen: één geschiedenis-stap vooraf,
// zodat assistent-/MCP-wijzigingen met Ctrl+Z ongedaan te maken zijn
// (en in het meerstaps-lijstje naast Ongedaan verschijnen).
const ITEM_MUTATIES: Record<string, string> = {
  set_items: 'Assistent: regels vervangen',
  add_chapter: 'Assistent: hoofdstuk toevoegen',
  add_item: 'Assistent: rij toevoegen',
  update_item: 'Assistent: rij wijzigen',
  remove_item: 'Assistent: rij verwijderen',
  move_items: 'Assistent: rijen verplaatsen',
  indent_item: 'Assistent: inspringen',
  outdent_item: 'Assistent: uitspringen',
};

/** The rows of each estimate as MCP last sent them. MCP sends all rows back, so these show whether the user changed any since. */
const rowsAtMcp = new Map<string, CostItem[]>();

const sameRows = (a: CostItem[] | undefined, b: CostItem[]): boolean => {
  // Folding a row changes nothing in the estimate.
  const text = (rows: CostItem[] | undefined) => JSON.stringify(rows, (key, value) => (key === 'isCollapsed' ? undefined : value));
  return a === b || text(a) === text(b);
};

/** A change for one estimate. Throws when it would end up in another one, or replace what the user did meanwhile. */
function mutateDocument(mutation: McpMutation, documentId: string) {
  const { action } = mutation;
  if (action !== 'open_budget') {
    const store = useAppStore.getState();
    const doc = store.documents.find((d) => d.id === documentId);
    if (!doc) {
      rowsAtMcp.delete(documentId);
      throw Error('This estimate is no longer open in the app, so nothing was changed. save_budget still saves the copy in MCP; open_budget opens a file in the app again.');
    }
    if (store.activeDocumentId !== documentId) throw Error(`"${doc.fileName}" is not the tab in front in the app, so nothing was changed. Bring it to the front (switch_document with id ${documentId}) and try again.`);
    if (!sameRows(rowsAtMcp.get(documentId), store.items)) {
      if (action in ITEM_MUTATIES) throw Error(`The rows of "${doc.fileName}" were changed in the app since MCP opened them, so nothing was changed. Save the estimate in the app and open that file again with open_budget, or use the app_* tools.`);
      // Not about the rows: allowed, but MCP still does not have the rows of the user.
      handleMutation(mutation);
      return;
    }
  }
  handleMutation(mutation);
  rowsAtMcp.set(documentId, useAppStore.getState().items);
}

function handleMutation(mutation: McpMutation) {
  const { action, data } = mutation;
  const store = useAppStore.getState();

  console.log(`[MCP Bridge] Received action: ${action}`, data);

  const historyLabel = ITEM_MUTATIES[action];
  if (historyLabel && store.items.length > 0) {
    store.pushHistory(store.items, historyLabel);
  }

  switch (action) {
    case 'desktop_command_request':
      void (async () => {
        const { invoke } = await import('@tauri-apps/api/core');
        let result: Record<string, unknown>;
        try {
          if (data.action === 'mcp.mutate') {
            const mutation = data.params as McpMutation;
            if (mutation.documentId) mutateDocument(mutation, mutation.documentId);
            else handleMutation(mutation);
            await invoke('api_export_result', { requestId: data.requestId, result: { success: true, result: null } });
            return;
          }
          if (data.action === 'mcp.decimalSign') {
            // The MCP server reads cell values in its own copy as the app does (knownbug 303).
            await invoke('api_export_result', { requestId: data.requestId, result: { success: true, result: decimalSeparator() } });
            return;
          }
          const { executeDesktopCommand } = await import('./desktopCommand');
          result = { success: true, result: await executeDesktopCommand(String(data.action), (data.params ?? {}) as Record<string, unknown>) };
        } catch (e) { result = { success: false, error: e instanceof Error ? e.message : String(e) }; }
        await invoke('api_export_result', { requestId: data.requestId, result });
      })();
      break;
    case 'set_items':
      // Replace all items — ensure a document exists first
      if (Array.isArray(data.items)) {
        if (!store.activeDocumentId || store.documents.length === 0) {
          store.addDocument({ fileName: 'MCP Budget', schedule: mcpSchedule() });
        }
        store.setItems(data.items as CostItem[]);
        store.recalculate();
      }
      break;

    case 'open_budget':
      // Full budget load: create document tab, set schedule + items
      {
        const fileName = (data.fileName as string) || (data.schedule as any)?.name || 'MCP Budget';
        const filePath = (data.filePath as string) || undefined;
        // The id MCP names in its later changes for this estimate.
        const own = mutation.documentId ? { id: mutation.documentId } : {};
        // A budget with its own schedule is a file, not a new estimate: it
        // keeps its own country, currency and tax rows (issue #115).
        store.addDocument({ ...own, fileName, filePath, schedule: data.schedule ? { ...createDefaultSchedule(), ...(data.schedule as Partial<CostSchedule>) } : mcpSchedule() });
        if (Array.isArray(data.items)) {
          store.setItems(data.items as CostItem[]);
        }
        store.recalculate();
        // The rest of the project, and the .ifcx it comes from: saving in the app writes the same file (#235).
        const project = data.project as Partial<ProjectFile> | undefined;
        if (project) {
          const sheets = project.spreadsheets?.sheets ?? project.subSheets ?? [];
          if (project.companyInfo) store.setCompanyInfo(project.companyInfo);
          store.setSubSheets(sheets);
          const active = project.spreadsheets?.activeSheetId;
          if (active && sheets.some((sheet) => sheet.id === active)) store.setActiveSubSheet(active);
          store.setSnapshots(project.snapshots ?? []);
          if (project.offerte) store.setOfferte(project.offerte);
          const schedule = data.schedule as CostSchedule | undefined;
          if (schedule?.projectInfo) store.setProjectInfo(schedule.projectInfo);
          const id = useAppStore.getState().activeDocumentId;
          if (project.createdAt) store.updateDocument(id, { createdAt: project.createdAt });
          if (project.ifcxSource) keepIfcxSource(id, { text: project.ifcxSource.text });
        }
      }
      break;

    case 'add_chapter': {
      const parentId = (data.parentId as string) ?? null;
      const newId = store.addChapter(parentId);
      // If the MCP sent description/code, update immediately
      if (data.description && newId) {
        store.updateItem(newId, 'description', data.description as string);
      }
      if (data.code && newId) {
        store.updateItem(newId, 'code', data.code as string);
      }
      break;
    }

    case 'add_item': {
      const parentId = data.parentId as string;
      if (!parentId) break;

      const rowType = (data.rowType as string) ?? 'begrotingspost';
      let newId: string;

      if (rowType === 'bewakingspost') {
        newId = store.addBewakingspost(parentId);
      } else if (rowType === 'regel') {
        newId = store.addRegel(parentId);
      } else {
        newId = store.addItem(parentId);
      }

      if (!newId) break;

      // Apply provided fields
      const fields = ['description', 'code', 'unit', 'quantity', 'normUnitPrice',
        'normQuantity', 'normFactor', 'normDivisor', 'resourceType', 'tariefGroep', 'labourRate'] as const;
      store.updateItems(fields.filter((field) => data[field] !== undefined && data[field] !== null)
        .map((field) => ({ id: newId, field, value: data[field] as string | number })));
      break;
    }

    case 'update_item': {
      const id = data.id as string;
      if (!id) break;

      const updateFields = ['description', 'code', 'unit', 'quantity', 'normUnitPrice',
        'normQuantity', 'normFactor', 'normDivisor', 'resourceType', 'tariefGroep', 'labourRate'] as const;
      for (const field of updateFields) {
        if (data[field] !== undefined) {
          store.updateItem(id, field, data[field] as string | number | null);
        }
      }
      break;
    }

    case 'remove_item': {
      const id = data.id as string;
      if (id) {
        store.deleteItem(id);
      }
      break;
    }

    case 'update_schedule': {
      // Update schedule fields
      if (data && typeof data === 'object') {
        const schedule = store.schedule;
        const updated = { ...schedule };
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) {
            (updated as any)[k] = v;
          }
        }
        store.setSchedule(updated);
      }
      break;
    }

    case 'recalculate':
      store.recalculate();
      break;

    // ── Spreadsheet (sub-sheet) actions ──
    case 'add_sheet': {
      const name = (data.name as string) ?? undefined;
      // The id MCP returned to its client: set_cell, rename_sheet and remove_sheet use it.
      store.addSubSheet(name, typeof data.id === 'string' ? data.id : undefined);
      break;
    }

    case 'rename_sheet': {
      const id = data.id as string;
      const name = data.name as string;
      if (id && name) store.renameSubSheet(id, name);
      break;
    }

    case 'remove_sheet': {
      const id = data.id as string;
      if (id) store.removeSubSheet(id);
      break;
    }

    case 'set_cell': {
      const sheetId = data.sheetId as string;
      const ref = data.ref as string;
      const value = data.value as string;
      if (sheetId && ref) store.setSubSheetCell(sheetId, ref, value ?? '');
      break;
    }

    case 'set_cells_batch': {
      const sheetId = data.sheetId as string;
      const cells = data.cells as Array<{ ref: string; value: string }> | undefined;
      if (sheetId && Array.isArray(cells)) {
        // Zelfde pad als set_cell: getalnotatie van de app, formules
        // berekend, opmaak behouden; één stap ongedaan maken (knownbugs 52, 276).
        const values: Record<string, string> = {};
        for (const c of cells) {
          if (c?.ref) values[c.ref] = c.value ?? '';
        }
        store.setSubSheetCellValues(sheetId, values);
      }
      break;
    }

    // ── Branches ──
    case 'add_branch': {
      const name = (data.name as string) ?? 'branch';
      const parentId = (data.parentId as string | null) ?? null;
      // Dezelfde id als de MCP-server teruggeeft, anders wijzen latere
      // set_active_branch/remove_branch-calls naar een variant die niet bestaat.
      store.addBranch(name, parentId, typeof data.id === 'string' ? data.id : undefined);
      break;
    }

    case 'remove_branch': {
      const id = data.id as string;
      if (id) store.removeBranch(id);
      break;
    }

    case 'rename_branch': {
      const id = data.id as string;
      const name = data.name as string;
      if (id && name) store.renameBranch(id, name);
      break;
    }

    case 'set_active_branch': {
      const id = (data.id as string) ?? undefined;
      store.setActiveBranch(id);
      break;
    }

    case 'toggle_branches_enabled':
      store.toggleBranchesEnabled();
      break;

    // ── Company / Project info ──
    case 'update_company_info': {
      const ci = { ...store.companyInfo };
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined) (ci as any)[k] = v;
      }
      store.setCompanyInfo(ci);
      break;
    }

    // ── Resource library ──
    case 'add_resource': {
      const item = data.item as ResourceLibraryItem | undefined;
      if (item) {
        store.setResourceLibrary([...store.resourceLibrary, item]);
      }
      break;
    }

    case 'update_resource': {
      const id = data.id as string;
      const partial = data.partial as Partial<ResourceLibraryItem> | undefined;
      if (id && partial) {
        store.setResourceLibrary(
          // The change is to the article of the library; an own price stays over it.
          withoutOwnPrices(store.resourceLibrary).map((r) => (r.id === id ? { ...r, ...partial } : r)),
        );
      }
      break;
    }

    case 'remove_resource': {
      const id = data.id as string;
      if (id) store.setResourceLibrary(store.resourceLibrary.filter((r) => r.id !== id));
      break;
    }

    case 'set_resource_library': {
      const items = data.items as ResourceLibraryItem[] | undefined;
      if (Array.isArray(items)) store.setResourceLibrary(items);
      break;
    }

    // ── Tree manipulation ──
    case 'move_items': {
      const ids = data.ids as string[] | undefined;
      const targetId = data.targetId as string;
      const position = data.position as 'before' | 'after' | 'inside' | undefined;
      if (Array.isArray(ids) && targetId && position) {
        store.moveItems(ids, targetId, position);
      }
      break;
    }

    case 'indent_item': {
      const id = data.id as string;
      if (id) store.indentItem(id);
      break;
    }

    case 'outdent_item': {
      const id = data.id as string;
      if (id) store.outdentItem(id);
      break;
    }

    case 'toggle_collapse': {
      const id = data.id as string;
      if (id) store.toggleCollapse(id);
      break;
    }

    // ── Document tabs ──
    case 'add_document': {
      const fileName = (data.fileName as string) ?? 'Nieuwe begroting';
      const filePath = (data.filePath as string | null) ?? null;
      // The id MCP returned to its client: switch_document and remove_document use it.
      store.addDocument({ ...(typeof data.id === 'string' ? { id: data.id } : {}), fileName, filePath });
      break;
    }

    case 'switch_document': {
      const id = data.id as string;
      if (id) store.setActiveDocument(id);
      break;
    }

    case 'remove_document': {
      const id = data.id as string;
      if (id) store.removeDocument(id);
      break;
    }

    // ── Misc no-op / logging passthroughs ──
    case 'import_nsx':
      console.log('[MCP Bridge] NSX import received; no integration slice yet');
      break;

    // REST API: PDF/IFC-export; het resultaat gaat terug via api_export_result.
    case 'export_pdf_request':
    case 'export_ifc_request':
      void handleApiExport(action, data);
      break;

    default:
      console.warn(`[MCP Bridge] Unknown action: ${action}`);
  }
}
