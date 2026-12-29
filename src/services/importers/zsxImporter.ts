import { uiText } from '../../i18n/uiText';
import { parseXml, getText, children } from './xmlHelpers';
import { matchUnit, parseAmount, REC20_UNITS } from './core';
import type { CostUnit, ResourceLibraryItem, ResourceType } from '@/types/costModel';

export interface ZsxImportResult {
  resources: ResourceLibraryItem[];
  warnings: string[];
}

function mapType(raw: string): ResourceType {
  const t = raw.toLowerCase().trim();
  if (t === 'arbeid') return 'arbeid';
  if (t === 'materiaal') return 'materiaal';
  if (t === 'materieel') return 'materieel';
  if (t === 'onderaanneming' || t === 'onderaannemer') return 'onderaannemer';
  return 'overig';
}

let idCounter = 0;
function genId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `zsx-${Date.now()}-${++idCounter}`;
}

/**
 * ZSX prijzenbestand importer.
 * Reads a CROW/Dutch-industry style price list XML and returns
 * a list of ResourceLibraryItem entries suitable for the resource library.
 */
export function importZsx(xml: string): ZsxImportResult {
  const doc = parseXml(xml);
  const root = doc.documentElement;
  const warnings: string[] = [];
  const resources: ResourceLibraryItem[] = [];

  if (!root) {
    warnings.push(uiText("diagnostics.zsxImporter.theZSXDocumentHasNoRootElement", "The ZSX document has no root element."));
    return { resources, warnings };
  }

  const middelen = children(root, 'Middel');
  if (middelen.length === 0) {
    warnings.push(uiText("diagnostics.zsxImporter.zsxContainsNoMiddelElements", "ZSX contains no <Middel> elements."));
  }

  middelen.forEach((m) => {
    const code = m.getAttribute('code') ?? '';
    // `||`, niet `??`: getText geeft '' (geen null) als het element
    // ontbreekt, en dan viel <Omschrijving> weg (knownbug 98).
    const naam =
      m.getAttribute('naam') ||
      m.getAttribute('omschrijving') ||
      getText(m, 'Naam') ||
      getText(m, 'Omschrijving') ||
      '';
    const typeAttr = m.getAttribute('type') || getText(m, 'Type');
    const resourceType = mapType(typeAttr);
    // An unknown unit (ROL, PAK) stays as written, never pieces (#339).
    const rawUnit = (getText(m, 'Eenheid') ?? '').trim();
    const unit: CostUnit = !rawUnit ? 'st' : matchUnit(rawUnit) ?? REC20_UNITS[rawUnit.toUpperCase()] ?? rawUnit as CostUnit;
    // Geen of onleesbare prijs: leeg laten in plaats van € 0 (knownbug 98).
    const priceText = getText(m, 'Prijs');
    const parsed = priceText ? parseAmount(priceText) : null;
    const price = parsed && !parsed.invalid ? parsed.value : null;

    resources.push({
      id: genId(),
      code,
      description: naam,
      unit,
      resourceType,
      defaultUnitPrice: price,
      category: m.getAttribute('categorie') ?? '',
    });
  });

  return { resources, warnings };
}

