import type { Emulator } from './lib/emu/emulator';
const prefix = 'demonstar-file:';
export function installPersistence(emu: Emulator) {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (!k.startsWith(prefix)) continue;
      const name = k.slice(prefix.length),
        s = atob(localStorage.getItem(k)!);
      const data = Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer;
      emu.fs.virtualFiles.push({ name, size: data.byteLength });
      emu.fs.virtualFileCache.set(name.toUpperCase(), data);
    }
  } catch {}
  emu.fs.onFileSave = (name, data) => {
    if (data.byteLength > 2 * 1024 * 1024) return;
    try {
      const bytes = new Uint8Array(data);
      let s = '';
      for (let i = 0; i < bytes.length; i += 8192)
        s += String.fromCharCode(...bytes.subarray(i, i + 8192));
      localStorage.setItem(prefix + name, btoa(s));
    } catch (e) {
      console.warn('Save storage unavailable', e);
    }
  };
  emu.fs.onFileDelete = (name) => {
    try {
      localStorage.removeItem(prefix + name);
    } catch {}
  };
}
