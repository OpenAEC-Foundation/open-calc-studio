import { uiText } from '../../i18n/uiText';
import {
  parseXml,
  getText,
  getNumber,
  getNumberOrDefault,
  children,
  descendants,
  normalizeUnit,
  makeCostItem,
} from './xmlHelpers';
import { parseAmount, readNumber, withUnreadableNumbers } from './core';
import { COST_ROW_TYPES, type ResourceType, type RowType } from '@/types/costModel';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import type { ImportResult } from './types';
import type { CostItem } from '@/types/costModel';

/**
 * CUF-XML importer (Calculatie Uitwisselings Formaat 4.003).
 *
 * Ondersteunt twee varianten:
 *  1. Het standaard CUF-schema: <CUF> met <PROJECTGEGEVENS> en een <BEGROTING>
 *     met geneste <BUNDELING>-knopen (hoofdstukken/posten) en <BEGROTINGSREGEL>-
 *     regels. Alle gegevens staan in hoofdletter-attributen. Dit is het formaat
 *     dat externe calculatiepakketten uitwisselen.
 *  2. Het eenvoudige OCS-eigen schema (<Calculatie><Hoofdstuk><Post>…), zoals
 *     OCS zelf exporteert, voor round-trips en oudere bestanden.
 *
 * De juiste variant wordt automatisch herkend aan het wortelelement.
 */
export function importCuf(xml: string): ImportResult {
  const doc = parseXml(xml);
  const root = doc.documentElement;

  const looksLikeStandardCuf =
    root.localName === 'CUF' ||
    descendants(root, 'BEGROTING').length > 0 ||
    descendants(root, 'BUNDELING').length > 0;

  return withUnreadableNumbers(() => (looksLikeStandardCuf ? importStandardCuf(doc) : importLegacyCuf(doc)));
}

// ── Standaard CUF 4.003 (BUNDELING / BEGROTINGSREGEL) ───────────────────────

/** Getal uit een attribuut (NL- of EN-decimaal); leeg → 0, onleesbaar → 0 met een melding (knownbug 278). */
function attrNum(el: Element, name: string): number {
  return readNumber(el.getAttribute(name));
}

/** Vermenigvuldiger uit een attribuut: leeg of 0 telt niet mee (1); onleesbaar wordt 0, zoals de melding zegt. */
function attrFactor(el: Element, name: string): number {
  const value = attrNum(el, name);
  return value === 0 && !parseAmount(el.getAttribute(name)).invalid ? 1 : value;
}

/**
 * Het uurtarief staat in CUF als attribuut UUR_TARIEF, maar zonder
 * decimaalteken (bv. "513" = € 51,30) en zonder losse tarieventabel. Breng een
 * overduidelijk te hoog geheel tarief terug naar een realistisch uurtarief.
 */
function normalizeTarief(raw: number): number {
  let t = raw;
  while (t > 200) t /= 10;
  return t;
}

interface RegelComponent {
  resourceType: ResourceType;
  normQuantity: number;
  normUnitPrice: number;
}

/**
 * Eén BEGROTINGSREGEL kan meerdere kostencomponenten dragen (uren én materiaal).
 * Per niet-lege kolom één component, met dezelfde regelformule als elders:
 *   - arbeid (UUR_NORM = uren/eenheid): normQuantity = UUR_NORM, prijs = uurtarief
 *   - materiaal / materieel / onderaanneming: normQuantity = 1, prijs = de
 *     eenheidsprijs uit MATERIAALPRIJS / MATERIEELPRIJS / ONDERAANNEMINGSPRIJS
 */
function componentsFromRegel(el: Element, uurtarief: number): RegelComponent[] {
  const uurNorm = attrNum(el, 'UUR_NORM');
  const mat = attrNum(el, 'MATERIAALPRIJS');
  const mte = attrNum(el, 'MATERIEELPRIJS');
  const oa = attrNum(el, 'ONDERAANNEMINGSPRIJS');
  const out: RegelComponent[] = [];
  if (uurNorm > 0) out.push({ resourceType: 'arbeid', normQuantity: uurNorm, normUnitPrice: uurtarief });
  if (mat > 0) out.push({ resourceType: 'materiaal', normQuantity: 1, normUnitPrice: mat });
  if (mte > 0) out.push({ resourceType: 'materieel', normQuantity: 1, normUnitPrice: mte });
  if (oa > 0) out.push({ resourceType: 'onderaannemer', normQuantity: 1, normUnitPrice: oa });
  return out;
}

function importStandardCuf(doc: Document): ImportResult {
  const root = doc.documentElement;
  const warnings: string[] = [];
  const items: CostItem[] = [];

  const proj = descendants(root, 'PROJECTGEGEVENS')[0];
  const name = proj?.getAttribute('PROJECTNAAM')?.trim() || 'Geïmporteerde begroting';

  const begroting = descendants(root, 'BEGROTING')[0];
  if (!begroting) {
    warnings.push(uiText("diagnostics.cufImporter.noBEGROTINGFoundInTheCUFFile", "No <BEGROTING> found in the CUF file."));
    return { schedule: { name }, items, warnings, format: 'cuf' };
  }

  // Eén gedeeld uurtarief: uit UUR_TARIEF (geen losse tarieventabel in CUF).
  const firstRegel = descendants(begroting, 'BEGROTINGSREGEL').find(
    (r) => (r.getAttribute('UUR_TARIEF') ?? '').trim() !== '',
  );
  const uurtarief = firstRegel ? normalizeTarief(attrNum(firstRegel, 'UUR_TARIEF')) : 0;
  let usedDerivedTarief = false;

  let sort = 0;

  const addRegels = (bundeling: Element, postId: string, depth: number) => {
    let rsort = 0;
    for (const reg of children(bundeling, 'BEGROTINGSREGEL')) {
      const omschrijving = (reg.getAttribute('OMSCHRIJVING') ?? '').trim();
      const qty =
        attrNum(reg, 'HOEVEELHEID') *
        attrFactor(reg, 'INZET') *
        attrFactor(reg, 'HOEVEELHEID_FACTOR');
      const unit = normalizeUnit(reg.getAttribute('HOEVEELHEID_EENHEID') ?? '');
      const comps = componentsFromRegel(reg, uurtarief);

      if (comps.length === 0) {
        // Regel zonder bedrag (bv. een "incl."-subregel): toon hem informatief.
        if (!omschrijving) continue;
        items.push(
          makeCostItem({
            parentId: postId, sortOrder: rsort++, depth, rowType: 'regel',
            code: (reg.getAttribute('CODE') ?? '').trim(), description: omschrijving,
            unit, quantity: qty || null,
            normQuantity: 0, normFactor: 1, normDivisor: 1, normUnitPrice: 0,
            resourceType: 'overig',
          }),
        );
        continue;
      }

      for (const c of comps) {
        if (c.resourceType === 'arbeid' && uurtarief > 0) usedDerivedTarief = true;
        const label = comps.length > 1 ? `${omschrijving} (${c.resourceType})` : omschrijving;
        items.push(
          makeCostItem({
            parentId: postId, sortOrder: rsort++, depth, rowType: 'regel',
            code: (reg.getAttribute('CODE') ?? '').trim(),
            description: label || '(regel)',
            unit, quantity: qty || null,
            normQuantity: c.normQuantity, normFactor: 1, normDivisor: 1,
            normUnitPrice: c.normUnitPrice, resourceType: c.resourceType,
          }),
        );
      }
    }
  };

  /** Recursief: een BUNDELING met sub-BUNDELINGen = hoofdstuk, anders = post. */
  const walk = (bundeling: Element, parentId: string | null, depth: number) => {
    const subBundels = children(bundeling, 'BUNDELING');
    const code = (bundeling.getAttribute('CODE') ?? '').trim();
    const omschrijving = (bundeling.getAttribute('OMSCHRIJVING') ?? '').trim();

    if (subBundels.length > 0) {
      const chapter = makeCostItem({
        parentId, sortOrder: sort++, depth, rowType: 'chapter',
        code, description: omschrijving,
      });
      items.push(chapter);
      // Eventuele losse regels direct onder een hoofdstuk: hang ze er toch onder.
      if (children(bundeling, 'BEGROTINGSREGEL').length > 0) addRegels(bundeling, chapter.id, depth + 1);
      for (const sub of subBundels) walk(sub, chapter.id, depth + 1);
    } else {
      const post = makeCostItem({
        parentId, sortOrder: sort++, depth, rowType: 'begrotingspost',
        code, description: omschrijving,
        unit: normalizeUnit(bundeling.getAttribute('EENHEID') ?? ''),
        quantity: attrNum(bundeling, 'TERUGDEEL_HOEVEELHEID') || null,
      });
      items.push(post);
      addRegels(bundeling, post.id, depth + 1);
    }
  };

  for (const top of children(begroting, 'BUNDELING')) walk(top, null, 0);

  if (usedDerivedTarief) {
    warnings.push(
      uiText("diagnostics.cufImporter.hourlyRateWasDerivedFromTheFile", "Hourly rate € {{p0}} was derived from the file, which has no rate table. Check the rate if needed.", { p0: uurtarief.toFixed(2) }),
    );
  }
  if (items.length === 0) warnings.push(uiText("diagnostics.cufImporter.theCUFFileContainsNoItemsOr", "The CUF file contains no items or lines."));

  const schedule = uurtarief > 0
    ? { name, projectName: name, tarieven: { A: uurtarief } }
    : { name, projectName: name };
  return { schedule, items, warnings, format: 'cuf' };
}

// ── OCS-eigen schema (<Calculatie><Hoofdstuk><Post>…) ───────────────────────

function importLegacyCuf(doc: Document): ImportResult {
  const root = doc.documentElement;
  const warnings: string[] = [];
  const items: CostItem[] = [];

  const name = getText(root, 'Naam') || 'Geïmporteerde begroting';

  const resourceTypeOf = (m: Element): ResourceType => {
    const typeAttr = (m.getAttribute('type') ?? '').toLowerCase();
    return typeAttr === 'arbeid' ? 'arbeid' :
      typeAttr === 'materiaal' ? 'materiaal' :
      typeAttr === 'materieel' ? 'materieel' :
      (typeAttr === 'onderaanneming' || typeAttr === 'onderaannemer') ? 'onderaannemer' :
      'overig';
  };

  /**
   * Een <Middel> (prijs per eenheid) of een <Regel> zoals de OCS-export hem
   * schrijft (prijs = het bedrag van de regel). Voorheen werden <Regel>s
   * genegeerd, dus een eigen export kwam zonder regels terug (knownbug 103).
   */
  const addRegel = (m: Element, postId: string, depth: number): void => {
    const mQty = getNumber(m, 'Hoeveelheid');
    const isRegel = m.localName === 'Regel';
    const amount = getNumber(m, 'Prijs');
    const mPrice = isRegel && mQty !== 0 ? amount / mQty : amount;
    items.push(
      makeCostItem({
        parentId: postId,
        sortOrder: items.length,
        depth,
        rowType: 'regel',
        code: m.getAttribute('code') ?? '',
        description: m.getAttribute('omschrijving') ?? '',
        quantity: mQty,
        unit: normalizeUnit(getText(m, 'Eenheid')),
        // Geen normQuantity: de regel rekent dan als directe prijs
        // (aantal × prijs/middel), zodat het bedrag de herberekening overleeft.
        normUnitPrice: mPrice,
        unitPrice: mQty * mPrice,
        total: mQty * mPrice,
        normFactor: getNumberOrDefault(m, 'Normfactor', 1),
        normDivisor: getNumberOrDefault(m, 'Normdeler', 1),
        resourceType: resourceTypeOf(m),
      }),
    );
  };

  const addPost = (p: Element, chapterId: string, depth: number): void => {
    const qty = getNumber(p, 'Hoeveelheid');
    const price = getNumber(p, 'Prijs');
    const post = makeCostItem({
      parentId: chapterId,
      sortOrder: items.length,
      depth,
      rowType: 'begrotingspost',
      code: p.getAttribute('code') ?? '',
      description: p.getAttribute('omschrijving') ?? '',
      quantity: qty,
      unit: normalizeUnit(getText(p, 'Eenheid')),
      normUnitPrice: price,
      unitPrice: price,
      total: qty * price,
    });
    items.push(post);

    for (const child of Array.from(p.children)) {
      // Middel/Regel (arbeid/materiaal/materieel/onderaannemer/overig)
      if (child.localName === 'Middel' || child.localName === 'Regel') addRegel(child, post.id, depth + 1);
      // Toeslag: warn, don't import (not mapped in OCS model)
      else if (child.localName === 'Toeslag') {
        const tCode = child.getAttribute('code') ?? '?';
        warnings.push(
          uiText("diagnostics.cufImporter.surchargeWasNotImportedItIsUnsupported", "Surcharge \"{{p0}}\" was not imported: it is unsupported by the OCS model.", { p0: tCode }),
        );
      }
    }
  };

  /** Een Hoofdstuk met zijn posten én geneste subhoofdstukken, in bestandsvolgorde (knownbug 103). */
  const addChapter = (h: Element, parentId: string | null, depth: number, fallbackCode: string): void => {
    const chapter = makeCostItem({
      parentId,
      sortOrder: items.length,
      depth,
      rowType: 'chapter',
      code: h.getAttribute('code') ?? fallbackCode,
      description: h.getAttribute('omschrijving') ?? '',
    });
    items.push(chapter);
    for (const child of Array.from(h.children)) {
      if (child.localName === 'Hoofdstuk') addChapter(child, chapter.id, depth + 1, '');
      else if (child.localName === 'Post') addPost(child, chapter.id, depth + 1);
    }
  };

  children(root, 'Hoofdstuk').forEach((h, idx) => addChapter(h, null, 0, `H${idx + 1}`));

  // De staart zoals de OCS-export hem schrijft: <Staart><Opslag type="abk">
  // met een percentage, en als attributen de grondslag en vaste bedragen (knownbug 103).
  const optional = (el: Element, name: string): number | null =>
    (el.getAttribute(name) ?? '').trim() ? readNumber(el.getAttribute(name)) : null;
  for (const staart of children(root, 'Staart')) {
    for (const opslag of children(staart, 'Opslag')) {
      const rowType = `staart_${(opslag.getAttribute('type') ?? '').trim()}` as RowType;
      const description = getText(opslag, 'Omschrijving');
      if (!rowType.startsWith('staart_') || !COST_ROW_TYPES.includes(rowType)) {
        warnings.push(
          uiText("diagnostics.cufImporter.surchargeWasNotImportedItIsUnsupported", "Surcharge \"{{p0}}\" was not imported: it is unsupported by the OCS model.", { p0: description || opslag.getAttribute('type') || '?' }),
        );
        continue;
      }
      const pct = rowType === 'staart_afronding' ? null : getNumber(opslag, 'Percentage');
      const item = { ...makeStaartItem(rowType, description, pct, items.length), code: opslag.getAttribute('code') ?? '' };
      const basis = opslag.getAttribute('grondslag');
      if (basis === 'kostprijs' || basis === 'cumulatief') item.staartBasis = basis;
      if (rowType === 'staart_afronding') {
        item.staartVastBedrag = optional(opslag, 'vastbedrag');
        item.staartDoelbedrag = optional(opslag, 'doelbedrag');
        item.staartAfrondingStap = optional(opslag, 'stap');
      } else if (rowType === 'staart_btw_laag') {
        item.staartBtwBasis = optional(opslag, 'btwgrondslag');
      }
      items.push(item);
    }
  }

  if (items.length === 0) warnings.push(uiText("diagnostics.cufImporter.theCUFFileContainsNoChaptersOr", "The CUF file contains no chapters or items."));

  return { schedule: { name }, items, warnings, format: 'cuf' };
}
