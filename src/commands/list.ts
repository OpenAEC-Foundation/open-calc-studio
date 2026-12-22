/**
 * The list of commands (#236) and the check of a call. Without the store: the MCP server and calc-cli read the same file,
 * so an assistant can look at the list while the app is closed. The rules are those of the OpenAEC Blueprint
 * (`openaec-command`): an unknown command or parameter is an error that says what there is.
 */
import source from './commands.json';

export interface Schema {
  type?: string | string[]; enum?: unknown[]; description?: string;
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean | Schema; minProperties?: number;
  items?: Schema; minItems?: number; maxItems?: number;
  minimum?: number; maximum?: number; exclusiveMinimum?: number; minLength?: number; pattern?: string;
}
export interface Command { id: string; description: string; params: Schema; needsApp: boolean; changes: boolean; desktopOnly?: boolean }
export type Params = Record<string, unknown>;

export const commands = source.commands as unknown as Command[];
/** Actions of the store without a command, with the reason. */
export const leftOut: Record<string, string> = source.leftOut;

/** A list for an assistant stops here; what does not fit comes without its parameters. */
const LIST_CHARS = 30000;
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

/** What a search looks through in the parameters: names, descriptions and the values to choose from. */
function wordsOf(schema: Schema): string {
  return [schema.description, ...(schema.enum ?? []), ...Object.entries(schema.properties ?? {}).flatMap(([name, value]) => [name, wordsOf(value)]),
    ...[schema.items, schema.additionalProperties].map(inner => inner && typeof inner === 'object' ? wordsOf(inner) : '')].join(' ');
}

/**
 * Commands with every word of `search` in their name, description or parameters, with their parameters; without `search`
 * all of them, without. Those with the words in their name come first, then those with them in their description.
 */
export function searchCommands(search = '', from: Command[] = commands): { total: number; commands: Partial<Command>[]; note?: string } {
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
    if (room > 0) return command;
    cut = true;
    return short(command);
  });
  return { total: found.length, commands: listed, ...(cut ? { note: 'The last ones are without their parameters; search for the name to get these.' } : {}) };
}
