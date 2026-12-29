import type { Handlers } from './common';
import { estimateHandlers } from './estimate';
import { fileHandlers } from './files';
import { markupHandlers } from './markups';
import { priceHandlers } from './prices';
import { rowHandlers } from './rows';
import { screenHandlers } from './screen';
import { sheetHandlers } from './sheets';
import { sourceHandlers } from './sources';
import { templateHandlers } from './templates';
import { termHandlers } from './terms';

/** What each command does. src/test/commands.test.ts checks that these are the commands of the list. */
export const handlers: Handlers = {
  ...fileHandlers, ...templateHandlers, ...rowHandlers, ...markupHandlers, ...estimateHandlers, ...sheetHandlers, ...priceHandlers, ...sourceHandlers, ...screenHandlers, ...termHandlers,
};
