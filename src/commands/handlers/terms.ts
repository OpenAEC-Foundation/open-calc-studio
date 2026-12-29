import { commitExecution, storedExecution } from '@/components/execution/orderActions';
import { readContractInfo } from '@/services/contract/contractInfo';
import {
  addTerm, buildExecutionStatement, isFrozen, layContract, nextPeriod, periodReversed, removeTerm, setTermQuantities, termNumbers, updateTerm, type ExecutionPostRow,
} from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import { canRelayBaseline } from '@/services/execution/variations';
import { localIsoDate } from '@/utils/localDate';
import type { ExecutionData } from '@/types/costModel';
import { currencyDigits } from '@/utils/formatting';
import { byId, fail, filled, pageOf, store, type Handlers } from './common';
import { realDate } from './estimate';
import { countedRows } from './markups';

/**
 * Billing during construction (#46). Locking a term and agreeing extra work are
 * not here: these settle something with the client, so a person does them.
 */
const termOf = (data: ExecutionData, id: string) => byId(data.terms, id, 'term', 'term.list');

function openTerm(data: ExecutionData, id: string) {
  termOf(data, id);
  if (isFrozen(data, id)) fail(`term ${id} is locked and cannot change; a person can unlock it on the screen.`);
}

const certificateOf = (data: ExecutionData, id: string) => {
  const items = countedRows(), { contract, currency } = store().schedule;
  return buildPaymentCertificate(items, data, id, paymentTermsOf(contract, items), currencyDigits(currency));
};

function head(data: ExecutionData, id: string) {
  const index = data.terms.findIndex(term => term.id === id), term = data.terms[index], certificate = certificateOf(data, id);
  return {
    ...filled({ id, number: termNumbers(data)[index], description: term.description, periodStart: term.periodStart, periodEnd: term.periodEnd }),
    locked: isFrozen(data, id),
    ...(certificate ? { valueToDate: certificate.valueToDate, thisTerm: certificate.thisTerm, payableWithoutVat: certificate.payableExclVat, payableWithVat: certificate.payableInclVat } : {}),
  };
}

const postsOf = (data: ExecutionData, id: string) => buildExecutionStatement(countedRows(), data, id).rows.filter((row): row is ExecutionPostRow => row.kind === 'post');

const output = ({ id, code, description, unit, budgetQuantity, unitPrice, previous, term, toDate, termAmount, inContract, gone }: ExecutionPostRow) => ({
  itemId: id, ...filled({ code, description, unit }), contractQuantity: budgetQuantity, unitPrice, previous, thisTerm: term, toDate, thisTermAmount: termAmount,
  ...(inContract === false ? { inContract } : {}), ...(gone ? { dropped: true } : {}),
});

/** The estimate as it stands becomes the contract, as the screen does with the first term or the first work filled in. */
function withContract(data: ExecutionData): ExecutionData {
  if (data.baseline || !canRelayBaseline(data)) return data;
  const items = countedRows(), { contract } = store().schedule;
  return layContract(data, items, paymentTermsOf(contract, items).contractSum, readContractInfo(contract).contractSum === null, localIsoDate());
}

/** Stores the terms; a period that ends before it starts is refused. */
function commit(next: ExecutionData, id: string) {
  const term = termOf(next, id);
  if (periodReversed(term)) fail(`the period ends (${term.periodEnd}) before it starts (${term.periodStart}).`);
  commitExecution(next);
  return head(storedExecution(), id);
}

export const termHandlers: Handlers = {
  'term.list': () => {
    const data = storedExecution();
    return { terms: data.terms.map(term => head(data, term.id)) };
  },

  'term.get': ({ id, limit, offset }: { id: string; limit?: number; offset?: number }) => {
    const data = storedExecution();
    termOf(data, id);
    const certificate = certificateOf(data, id);
    return {
      ...head(data, id),
      ...(certificate ? { certificate: {
        contractSum: certificate.contractSum, contractSumAfterChanges: certificate.contractSumAfter, orders: certificate.orders, basis: certificate.basis,
        valueToDate: certificate.valueToDate, previousTerms: certificate.previous, thisTerm: certificate.thisTerm, retention: certificate.retention,
        advanceSettled: certificate.advance, payableWithoutVat: certificate.payableExclVat, vat: certificate.vat, payableWithVat: certificate.payableInclVat,
      } } : {}),
      items: pageOf(postsOf(data, id).map(output), { limit, offset }),
    };
  },

  'term.add': ({ description, periodStart, periodEnd }: { description?: string; periodStart?: string; periodEnd?: string }) => {
    realDate(periodStart);
    realDate(periodEnd);
    const data = storedExecution(), id = crypto.randomUUID();
    const added = addTerm(data, id, periodStart || periodEnd ? { periodStart, periodEnd } : nextPeriod(data, localIsoDate()));
    return commit(withContract(description ? updateTerm(added, id, { description }) : added), id);
  },

  'term.set': ({ id, values }: { id: string; values: { description?: string; periodStart?: string | null; periodEnd?: string | null } }) => {
    realDate(values.periodStart);
    realDate(values.periodEnd);
    const data = storedExecution();
    openTerm(data, id);
    const { description } = values;
    // An empty date takes the date off; one that is not given stays.
    const dates = Object.fromEntries((['periodStart', 'periodEnd'] as const).filter(key => values[key] !== undefined).map(key => [key, values[key] ?? '']));
    return commit(updateTerm(data, id, { ...(description !== undefined ? { description } : {}), ...dates }), id);
  },

  'term.fill': ({ id, quantities }: { id: string; quantities: { itemId: string; quantity: number }[] }) => {
    const stored = storedExecution();
    openTerm(stored, id);
    const data = withContract(stored), posts = new Set(postsOf(data, id).map(post => post.id)), { lines } = termOf(data, id);
    for (const { itemId } of quantities) {
      if (!posts.has(itemId)) fail(`${itemId} is no item that can be billed; term.get has the ids.`);
      if (lines?.[itemId]) fail(`${itemId} is measured in lines in this term; its quantity is their sum.`);
    }
    commitExecution(setTermQuantities(data, id, Object.fromEntries(quantities.map(({ itemId, quantity }) => [itemId, quantity]))));
    const after = storedExecution(), asked = new Set(quantities.map(({ itemId }) => itemId));
    return { ...head(after, id), items: postsOf(after, id).filter(post => asked.has(post.id)).map(output) };
  },

  'term.remove': ({ id }: { id: string }) => {
    const data = storedExecution();
    openTerm(data, id);
    commitExecution(removeTerm(data, id));
    return termHandlers['term.list']({});
  },
};
