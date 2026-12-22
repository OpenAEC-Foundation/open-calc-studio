/** The sample is bundled so it also works below a subpath and in an opaque iframe. */
export async function loadSampleBudgetText(lang: string): Promise<string> {
  const baseLang = (lang || 'en').split('-')[0];
  const mod = baseLang === 'nl'
    ? await import('@/data/samples/voorbeeld.ifcx?raw')
    : baseLang === 'pt'
      ? await import('@/data/samples/sample-pt.ifcx?raw')
      : await import('@/data/samples/sample-en.ifcx?raw');
  return mod.default;
}
