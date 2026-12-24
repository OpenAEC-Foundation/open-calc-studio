// Staat alles wat Calc in een .ifcx schrijft ook in het gedeelde schema waar het bestand naar verwijst? (#232)
//
//   node scripts/check-ifcx-schema.mjs            schrijft een verslag in Markdown
//   node scripts/check-ifcx-schema.mjs --strict   eindigt met 1 als er iets te doen is
//
// `docs/ifcx/open-calc-studio.ifcx` komt uit de code (ifcxFullProject.test.ts bewaakt dat).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const REPO = 'OpenAEC-Foundation/ifcx-schema';
const version = /IFCX_SCHEMA_VERSION = '([^']+)'/.exec(readFileSync(join(ROOT, 'src/services/ifcx/schemaVersion.ts'), 'utf8'))[1];
const own = JSON.parse(readFileSync(join(ROOT, 'docs/ifcx/open-calc-studio.ifcx'), 'utf8')).schemas;

/** De paden waarop `ours` iets heeft wat niet of anders in `shared` staat. De volgorde van sleutels telt niet. */
function different(ours, shared, path) {
  if (shared === undefined) return [`\`${path}\` is missing`];
  if (ours === null || typeof ours !== 'object') return ours === shared ? [] : [`\`${path}\` differs`];
  if (shared === null || typeof shared !== 'object') return [`\`${path}\` differs`];
  return [
    ...Object.keys(ours).flatMap((key) => different(ours[key], shared[key], `${path}.${key}`)),
    ...Object.keys(shared).filter((key) => !(key in ours)).map((key) => `\`${path}.${key}\` is only in the shared schema`),
  ];
}
const load = async (url) => {
  const response = await fetch(url, { headers: url.startsWith('https://api.') && process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {}, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return response.json();
};
const short = (path) => path.replaceAll('.value.objectRestrictions.values', '').replaceAll('.value.arrayRestrictions.value', '[]');

const report = ['### Shared IFCX schema', ''];
let todo = true;
try {
  const { schemas } = await load(`https://github.com/${REPO}/releases/download/v${version}/openaec.ifcx`);
  const found = Object.keys(own).flatMap((name) => different(own[name], schemas[name], name)).map(short);
  const latest = (await load(`https://api.github.com/repos/${REPO}/releases/latest`)).tag_name.replace(/^v/, '');
  todo = found.length > 0;
  report.push(todo
    ? `Calc writes data that schema version ${version} does not describe:\n\n${found.slice(0, 30).map((line) => `- ${line}`).join('\n')}${found.length > 30 ? `\n- and ${found.length - 30} more` : ''}\n\n`
      + `Before the release: run \`node scripts/generate-ifcx-schema.mjs <ifcx-schema folder>\`, open a PR there, and raise the number in \`src/services/ifcx/schemaVersion.ts\` once that schema is released.`
    : `Schema version ${version} describes everything Calc writes.`);
  if (latest !== version) report.push('', `The newest schema version is ${latest}; Calc uses ${version}.`);
} catch (error) {
  report.push(`Not checked: ${error.message}. Run \`node scripts/check-ifcx-schema.mjs\` yourself.`);
}
console.log(report.join('\n'));
if (todo && process.argv.includes('--strict')) process.exitCode = 1;
