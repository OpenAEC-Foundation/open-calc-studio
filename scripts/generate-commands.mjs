/** Makes src/commands/commands.json and docs/commands.md from scripts/commands/definitions.mjs. With --check it only compares. */
import fs from 'node:fs';
import { commands, leftOut } from './commands/definitions.mjs';

/** `optional` is our own mark in the definitions; it decides what is in `required` and is no part of the schema. */
function clean(schema) {
  if (Array.isArray(schema)) return schema.map(clean);
  if (!schema || typeof schema !== 'object') return schema;
  const { optional, ...rest } = schema;
  return Object.fromEntries(Object.entries(rest).map(([key, value]) => [key,
    key === 'properties' ? Object.fromEntries(Object.entries(value).map(([name, field]) => [name, clean(field)])) : clean(value)]));
}

const output = commands.map(([id, description, params, marks = {}]) => ({
  id, description,
  params: { type: 'object', properties: clean(params), required: Object.keys(params).filter(name => !params[name].optional), additionalProperties: false },
  needsApp: !!marks.needsApp, changes: !!marks.changes, ...(marks.desktopOnly ? { desktopOnly: true } : {}),
})).sort((a, b) => group(a) === group(b) ? 0 : order(a) - order(b));
function group(command) { return command.id.split('.')[0]; }
/** Groups in the order in which they first appear. */
function order(command) { return commands.findIndex(([id]) => id.startsWith(group(command) + '.')); }

const problems = output.flatMap(({ id }, index) => [
  ...(/^[a-z][A-Za-z]*\.[a-z][A-Za-z]*$/.test(id) ? [] : [`${id}: not group.name`]),
  ...(output.findIndex(other => other.id === id) === index ? [] : [`${id}: twice`]),
]);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

const json = `{\n  "commands": [\n${output.map(command => '    ' + JSON.stringify(command)).join(',\n')}\n  ],\n  "leftOut": ${JSON.stringify(leftOut)}\n}\n`;
const names = command => Object.keys(command.params.properties).map(name => command.params.required.includes(name) ? name : `${name}?`).join(', ');
const groups = [...new Set(output.map(group))];
const page = `# Commands

What Open Calc Studio does is a command with a fixed name (#236). An AI assistant finds them with \`calc_command_list\`
and runs them with \`calc_command_run\`; in the code it is \`execute(id, params)\` in \`src/commands/execute.ts\`. Names of
commands, parameters and values do not change any more once they are released.

A \`?\` means that a parameter may be left out. \`calc_command_list\` gives the full parameters with their explanation.
Made by \`npm run generate:commands\` from \`scripts/commands/definitions.mjs\`; do not edit this page.

${groups.map(name => `## ${name}\n\n| Command | Parameters | What |\n|---|---|---|\n${output.filter(c => group(c) === name).map(c => `| \`${c.id}\` | ${names(c)} | ${c.description.replaceAll('|', '\\|')} |`).join('\n')}`).join('\n\n')}
`;

let stale = false;
for (const [file, content] of [['src/commands/commands.json', json], ['docs/commands.md', page]]) {
  if (!process.argv.includes('--check')) { fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true }); fs.writeFileSync(file, content); continue; }
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== content) { stale = true; console.error(`${file} is out of date; run npm run generate:commands`); }
}
if (stale) process.exit(1);
console.log(`${output.length} commands in ${groups.length} groups`);
