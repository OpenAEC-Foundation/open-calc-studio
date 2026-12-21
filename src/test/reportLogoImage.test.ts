import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogoImage } from '@/services/offerte/imageService';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Canvas en Image nagebootst: jsdom tekent en laadt geen plaatjes. */
function fakeCanvas(width: number, height: number) {
  const calls: string[] = [];
  const sizes: Array<[number, number]> = [];
  const formats: string[] = [];
  const ctx = {
    fillStyle: '',
    fillRect: vi.fn(() => calls.push('fillRect')),
    drawImage: vi.fn(() => calls.push('drawImage')),
  };
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return realCreate(tag);
    const canvas = realCreate('canvas') as HTMLCanvasElement;
    canvas.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
    canvas.toDataURL = ((type?: string) => {
      sizes.push([canvas.width, canvas.height]);
      formats.push(type ?? '');
      return 'data:image/png;base64,AAAA';
    }) as HTMLCanvasElement['toDataURL'];
    return canvas;
  }) as typeof document.createElement);
  vi.stubGlobal('Image', class {
    width = width; height = height; onload: (() => void) | null = null; onerror: unknown = null;
    set src(_v: string) { setTimeout(() => this.onload?.(), 0); }
  });
  return { calls, sizes, formats };
}

const file = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

describe('rapportlogo (#192)', () => {
  it('bewaart als PNG zonder witte ondergrond, zodat transparantie blijft', async () => {
    const canvas = fakeCanvas(400, 100);
    expect(await createLogoImage(file())).toBe('data:image/png;base64,AAAA');
    expect(canvas.formats).toEqual(['image/png']);
    expect(canvas.calls).toEqual(['drawImage']);
  });

  it('verkleint een groot logo tot 800 px aan de langste zijde', async () => {
    const canvas = fakeCanvas(2400, 600);
    await createLogoImage(file());
    expect(canvas.sizes).toEqual([[800, 200]]);
  });

  it('vergroot een klein logo niet', async () => {
    const canvas = fakeCanvas(300, 120);
    await createLogoImage(file());
    expect(canvas.sizes).toEqual([[300, 120]]);
  });
});
