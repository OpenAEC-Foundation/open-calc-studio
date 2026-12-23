// Saving an IFCX file without losing anything (architecture/saving-and-merging.md), for a tool in TypeScript. The same
// in the browser, in a worker and in Node; the caller gets the bytes of ifcx-save.wasm its own way:
//
//   const { save, saveCopy, saveOnto } = await loadSave(bytes);
//
// `opened` and `current` are files as text, never through JSON.parse. `base` and `ours` are JSON text too: what the tool
// would write right after opening, and what it writes now. Every function returns the text to write, and throws an Error
// with the reason when nothing may be written. `separate` names the attributes whose fields say something each by itself.

/**
 * @param {BufferSource} bytes
 * @returns {Promise<{ save(opened: string, base: string, ours: string): string, saveCopy(opened: string, base: string, ours: string): string, saveOnto(current: string, opened: string, base: string, ours: string, separate?: string[]): string }>}
 */
export async function loadSave(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const { memory, ifcx_save_alloc, ifcx_save_free, ifcx_save_call } = /** @type {any} */ (instance.exports);
  // Without ignoreBOM a file that starts with a byte order mark would come back without it.
  const [encoder, decoder] = [new TextEncoder(), new TextDecoder("utf-8", { ignoreBOM: true })];
  const call = (...texts) => {
    const parts = texts.map((text) => encoder.encode(text));
    const size = parts.reduce((sum, part) => sum + 4 + part.length, 0);
    const pointer = ifcx_save_alloc(size) >>> 0;
    let at = pointer;
    for (const part of parts) {
      new DataView(memory.buffer).setUint32(at, part.length, true);
      new Uint8Array(memory.buffer).set(part, at + 4);
      at += 4 + part.length;
    }
    const block = ifcx_save_call(pointer, size) >>> 0;
    ifcx_save_free(pointer, size);
    // The call may have made the memory larger, so look at it again.
    const length = new DataView(memory.buffer).getUint32(block, true);
    const answer = new Uint8Array(memory.buffer, block + 4, length);
    const [failed, text] = [answer[0] === 1, decoder.decode(answer.slice(1))];
    ifcx_save_free(block, 4 + length);
    if (failed) throw new Error(text);
    return text;
  };
  return {
    save: (opened, base, ours) => call("save", opened, base, ours),
    saveCopy: (opened, base, ours) => call("save_copy", opened, base, ours),
    saveOnto: (current, opened, base, ours, separate = []) => call("save_onto", current, opened, base, ours, JSON.stringify(separate)),
  };
}
