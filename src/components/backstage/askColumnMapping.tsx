import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getPortalTarget } from '@/lib/hostRoot';
import ColumnMappingDialog, { type MappingOptions } from './ColumnMappingDialog';
import type { TabularData, TargetField } from '../../services/importers';

/** Gegooid wanneer de gebruiker het koppelvenster sluit zonder te importeren. */
export class ImportCancelledError extends Error {
  constructor() {
    super('Import cancelled');
    this.name = 'ImportCancelledError';
  }
}

/**
 * Toon het koppelvenster buiten de React-boom van de aanroeper (zoals
 * `showImportWarnings`), zodat ook "Openen" vanuit de titelbalk of het
 * startscherm de gebruiker de kolommen kan laten controleren (#40).
 * Resolvet met de gekozen mapping, of `null` bij annuleren.
 */
export async function askColumnMapping<F extends string = TargetField>(data: TabularData, options: MappingOptions<F> = {}): Promise<F[] | null> {
  return (await askTableMapping(data, options))?.mapping ?? null;
}

/** The same, with the table of the sheet that was chosen (`chooseSheet`). */
export function askTableMapping<F extends string = TargetField>(data: TabularData, options: MappingOptions<F> = {}): Promise<{ mapping: F[]; table: TabularData } | null> {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    getPortalTarget().appendChild(el);
    const root = createRoot(el);
    let done = false;
    const finish = (result: { mapping: F[]; table: TabularData } | null) => {
      if (done) return; // sluiten na bevestigen mag niet nog eens annuleren
      done = true;
      resolve(result);
      // Na de huidige render opruimen; unmount tijdens een event-handler waarschuwt React.
      queueMicrotask(() => { root.unmount(); el.remove(); });
    };
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <ColumnMappingDialog<F>
          {...options}
          open={open}
          data={data}
          onClose={() => { setOpen(false); finish(null); }}
          onConfirm={(mapping, table) => { setOpen(false); finish({ mapping, table }); }}
        />
      );
    }
    root.render(<Host />);
  });
}
