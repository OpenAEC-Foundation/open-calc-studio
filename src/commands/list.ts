/**
 * The list of commands (#236) and the check of a call. Without the store: the MCP server and calc-cli read the same file,
 * so an assistant can look at the list while the app is closed. The rules are those of the OpenAEC Blueprint
 * (`openaec-command`): an unknown command or parameter is an error that says what there is.
 */
import source from './commands.json';
import { rank } from './rank';

export interface Schema {
  type?: string | string[]; enum?: unknown[]; description?: string;
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean | Schema; minProperties?: number;
  items?: Schema; minItems?: number; maxItems?: number;
  minimum?: number; maximum?: number; exclusiveMinimum?: number; minLength?: number; pattern?: string;
}
export interface Command { id: string; description: string; keywords: string[]; params: Schema; needsApp: boolean; changes: boolean; desktopOnly?: boolean }
export type Params = Record<string, unknown>;

export const commands = source.commands as unknown as Command[];
/** Actions of the store without a command, with the reason. */
export const leftOut: Record<string, string> = source.leftOut;

/** How many commands a search gives when nobody says how many. */
const FOUND = 20;
/** An answer for an assistant stays below 30000 characters; what does not fit comes without its parameters. */
const LIST_CHARS = 29500;
const UNSAFE = ['__proto__', 'constructor', 'prototype'];

export function findCommand(id: string): Command {
  const found = commands.find(command => command.id === id);
  if (found) return found;
  const near = commands.filter(command => command.id.split('.')[0] === String(id).split('.')[0]).map(command => command.id);
  throw new Error(`Unknown command ${id}. ${near.length ? `There are: ${near.join(', ')}.` : 'The list of commands has them all.'}`);
}

/** The parameters as they are used: checked, and without those that are null (null at the top is "not given"). */
export function checkParams(command: Command, params: unknown = {}): Params {
  const fail = (why: string): never => { throw new Error(`${command.id}: ${why}`); };
  if (params !== null && (typeof params !== 'object' || Array.isArray(params))) fail('the parameters are an object.');
  // Before null is dropped, or a wrong name with null in it would go by unseen.
  const unknown = Object.keys(params ?? {}).map(key => unknownName(command.params, key, key)).find(Boolean);
  if (unknown) fail(unknown);
  const given = Object.fromEntries(Object.entries(params ?? {}).filter(([, value]) => value !== null && value !== undefined));
  const why = problem(command.params, given, '');
  return why ? fail(why) : given;
}

const TYPES: Record<string, (value: unknown) => boolean> = {
  string: value => typeof value === 'string',
  number: value => typeof value === 'number' && Number.isFinite(value),
  integer: value => Number.isInteger(value),
  boolean: value => typeof value === 'boolean',
  array: Array.isArray,
  object: value => !!value && typeof value === 'object' && !Array.isArray(value),
  null: value => value === null,
};
const NAMES: Record<string, string> = {
  string: 'a text', number: 'a number', integer: 'a whole number', boolean: 'true or false', array: 'a list', object: 'an object', null: 'null',
};

function unknownName(schema: Schema, key: string, at: string): string | undefined {
  if (UNSAFE.includes(key)) return `${at} is not allowed.`;
  const known = Object.keys(schema.properties ?? {});
  if (schema.additionalProperties !== false || known.includes(key)) return undefined;
  return `${at} is not a parameter. ${known.length ? `It takes: ${known.join(', ')}.` : 'It takes none.'}`;
}

/** What is wrong with a value, as a sentence, or nothing. `at` is where it is: `rows[0].values`. */
function problem(schema: Schema, value: unknown, at: string): string | undefined {
  const types = schema.type === undefined ? [] : [schema.type].flat();
  if (schema.enum && !schema.enum.includes(value)) return `${at} is one of ${schema.enum.map(choice => JSON.stringify(choice)).join(', ')}.`;
  if (types.length && !types.some(type => TYPES[type](value))) return `${at} is ${types.map(type => NAMES[type]).join(' or ')}.`;

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) return `${at} is at least ${schema.minimum}.`;
    if (schema.maximum !== undefined && value > schema.maximum) return `${at} is at most ${schema.maximum}.`;
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return `${at} is more than ${schema.exclusiveMinimum}.`;
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.trim().length < schema.minLength) return `${at} cannot be empty.`;
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${at} does not have the right form${schema.description ? `: ${schema.description}` : '.'}`;
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) return `${at} needs at least ${schema.minItems}.`;
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return `${at} has at most ${schema.maxItems}.`;
    return first(value.map((entry, index) => () => problem(schema.items ?? {}, entry, `${at}[${index}]`)));
  }
  if (value && typeof value === 'object') {
    const known = Object.keys(schema.properties ?? {});
    const name = (key: string) => at ? `${at}.${key}` : key;
    const missing = schema.required?.find(key => (value as Params)[key] === undefined);
    if (missing) return `${name(missing)} is required.`;
    if (schema.minProperties && Object.keys(value).length < schema.minProperties) return `${at} is empty. ${known.length ? `It takes: ${known.join(', ')}.` : ''}`.trim();
    return first(Object.entries(value).map(([key, entry]) => () => {
      const unknown = unknownName(schema, key, name(key));
      if (unknown) return unknown;
      if (known.includes(key)) return problem(schema.properties![key], entry, name(key));
      return problem(typeof schema.additionalProperties === 'object' ? schema.additionalProperties : {}, entry, name(key));
    }));
  }
  return undefined;
}

function first(checks: (() => string | undefined)[]): string | undefined {
  for (const check of checks) { const why = check(); if (why) return why; }
  return undefined;
}

/** The answer of a search. It is the same in every OpenAEC app. */
export interface Found {
  /** Without a search: only the name of every command. */
  names?: string[];
  /** With a search: the commands that match, best first, with their parameters. */
  commands?: Partial<Command>[];
  /** How many match, when there are more than asked for. */
  total?: number;
  /** When nothing matches: the groups there are. */
  groups?: string[];
  note?: string;
}

/** Find commands. All that comes back stays in the context of an assistant, so it never gets the whole list with parameters. */
export function searchCommands(search?: string | null, max?: number | null, from: Command[] = commands): Found {
  if (max !== undefined && max !== null && !(Number.isInteger(max) && max > 0)) throw new Error('max is a whole number from 1.');
  if (!search?.trim()) return { names: from.map(({ id }) => id) };
  // A whole name is always the first; the shared search gives words such as get and set too little weight for that.
  const named = from.filter(({ id }) => id.toLowerCase() === search.trim().toLowerCase());
  const found = [...named, ...rank(from, search).filter(command => !named.includes(command))];
  if (!found.length) return { commands: [], groups: [...new Set(from.map(({ id }) => id.split('.')[0]))] };
  const short = ({ id, description }: Command) => ({ id, description });
  const wanted = found.slice(0, max ?? FOUND);
  let used = 2, cut = false;
  const listed: Partial<Command>[] = [];
  for (const entry of wanted) {
    const summary = short(entry), size = JSON.stringify(summary).length + 1;
    if (used + size > LIST_CHARS) { cut = true; break; }
    listed.push(summary);
    used += size;
  }
  // Reserve the summaries first, so adding a large schema does not hide later matches.
  for (let i = 0; i < listed.length; i++) {
    const { keywords: _keywords, ...command } = wanted[i];
    const extra = JSON.stringify(command).length - JSON.stringify(listed[i]).length;
    if (used + extra <= LIST_CHARS) { listed[i] = command; used += extra; }
    else cut = true;
  }
  return {
    commands: listed, ...(found.length > listed.length ? { total: found.length } : {}),
    ...(cut ? { note: 'Some are without their params, or omitted, because the answer would be too long; search for the name of one to get them.' } : {}),
  };
}

/** Compatibility with the released calc_command_list response and parameter search. */
/** What a search looks through in the parameters: names, descriptions and the values to choose from. */
function wordsOf(schema: Schema): string {
  return [schema.description, ...(schema.enum ?? []), ...Object.entries(schema.properties ?? {}).flatMap(([name, value]) => [name, wordsOf(value)]),
    ...[schema.items, schema.additionalProperties].map(inner => inner && typeof inner === 'object' ? wordsOf(inner) : '')].join(' ');
}

/**
 * Commands with every word of `search` in their name, description or parameters, with their parameters; without `search`
 * all of them, without. Those with the words in their name come first, then those with them in their description.
 */
export function listCommandsLegacy(search = '', from: Command[] = commands): { total: number; commands: Partial<Command>[]; note?: string } {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const short = ({ id, description }: Command) => ({ id, description });
  if (!words.length) return { total: from.length, commands: from.map(short), note: 'Search for a name or a word to get the parameters.' };
  const has = (text: string) => words.every(word => text.toLowerCase().includes(word));
  const found = from.map(command => {
    const { id, description, params } = command;
    return { command, rank: [id, `${id} ${description}`, `${id} ${description} ${wordsOf(params)}`].findIndex(has) };
  }).filter(({ rank }) => rank >= 0).sort((a, b) => a.rank - b.rank).map(({ command }) => command);
  if (!found.length) {
    const groups = [...new Set(from.map(({ id }) => id.split('.')[0]))];
    return { total: 0, commands: [], note: `No command has all these words. Use fewer or other words, or the name of a group: ${groups.join(', ')}.` };
  }
  let room = LIST_CHARS - JSON.stringify(found.map(short)).length;
  let cut = false;
  const listed = found.map(command => {
    room -= JSON.stringify(command).length;
    if (room > 0) { const { keywords: _keywords, ...fields } = command; return fields; }
    cut = true;
    return short(command);
  });
  return { total: found.length, commands: listed, ...(cut ? { note: 'The last ones are without their parameters; search for the name to get these.' } : {}) };
}
