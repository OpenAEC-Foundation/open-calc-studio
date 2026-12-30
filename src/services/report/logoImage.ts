/** Langste zijde van een rapportlogo. 800 px is ruim 280 dpi bij 7 cm, de
 *  grootste maat waarop een rapport het logo zet. */
const LOGO_MAX_SIDE = 800;

/**
 * Een rapportlogo uit een bestand: PNG (transparantie blijft), verkleind tot
 * hoogstens 800 px aan de langste zijde en nooit vergroot (#192).
 */
export async function createLogoImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = dataUrl;
  });
  if (!img.width || !img.height) throw new Error('Leeg plaatje');
  const scale = Math.min(1, LOGO_MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

/** Rapportlogo uit een pad van het bestandsvenster van de desktop-app. */
export async function createLogoImageFromPath(filePath: string): Promise<string> {
  const { readFile } = await import('@tauri-apps/plugin-fs');
  const bytes = await readFile(filePath);
  return createLogoImage(new File([new Blob([bytes])], filePath.split(/[/\\]/).pop() || 'logo'));
}
