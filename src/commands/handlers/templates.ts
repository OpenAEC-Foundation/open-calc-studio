/** Company templates (#234): estimates to start from, kept on this computer. file.new starts an estimate from one. */
import { uiText } from '@/i18n/uiText';
import { startFromFile, startWithStabuChapters, templateText } from '@/services/templates/estimateTemplate';
import { getTemplate, listTemplates, removeTemplate, sameName, saveTemplate, type CompanyTemplate } from '@/services/templates/templateStore';
import { byId, fail, store, type Handlers } from './common';

/** Comes with the app; the chapters are those of the code list. */
export const STABU_TEMPLATE = 'stabu';

const own = async (id: string): Promise<CompanyTemplate> => {
  if (id === STABU_TEMPLATE) fail('this template comes with the app; it cannot be changed.');
  return await getTemplate(id) ?? byId<CompanyTemplate>([], id, 'template', 'template.list');
};

export async function startFromTemplate(id: string, name: string): Promise<string> {
  return id === STABU_TEMPLATE ? startWithStabuChapters(name) : startFromFile((await own(id)).file, name);
}

export const templateHandlers: Handlers = {
  'template.list': async () => ({
    templates: [...await listTemplates(), { id: STABU_TEMPLATE, name: uiText('templates.stabu', 'STABU chapters (Dutch)'), builtIn: true }],
  }),

  'template.save': async ({ name: given, keepQuantities = true, overwrite }: { name: string; keepQuantities?: boolean; overwrite?: boolean }) => {
    const { activeDocumentId, schedule, items } = store();
    if (!activeDocumentId) fail('no estimate is open. file.new opens one.');
    const name = given.trim();
    // Before anything is waited for: the person can go on working.
    const file = templateText({ schedule, items }, name, keepQuantities);
    const same = sameName(await listTemplates(), name);
    if (same && !overwrite) fail(`there is a template ${same.name} already. Choose another name, or give overwrite: true.`);
    const id = same?.id ?? crypto.randomUUID();
    await saveTemplate({ id, name, savedAt: new Date().toISOString(), file });
    return { id, name };
  },

  'template.rename': async ({ id, name: given }: { id: string; name: string }) => {
    const template = await own(id), name = given.trim();
    const same = sameName(await listTemplates(), name);
    if (same && same.id !== id) fail(`there is a template ${same.name} already. Choose another name.`);
    await saveTemplate({ ...template, name });
    return { id, before: template.name, after: name };
  },

  'template.remove': async ({ id }: { id: string }) => {
    await own(id);
    await removeTemplate(id);
    return { removedIds: [id] };
  },
};
