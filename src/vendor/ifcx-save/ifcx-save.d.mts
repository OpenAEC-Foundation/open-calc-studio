export interface IfcxSave {
  save(opened: string, base: string, ours: string): string;
  saveCopy(opened: string, base: string, ours: string): string;
  saveOnto(current: string, opened: string, base: string, ours: string, separate?: string[]): string;
}
export function loadSave(bytes: BufferSource): Promise<IfcxSave>;
