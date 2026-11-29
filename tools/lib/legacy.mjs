// Loads the classic (non-module) v0.112 runtime scripts from engine/ into an isolated VM context,
// exactly as the monolithic HTML concatenates them, so tools and tests exercise the real code.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

export const LEGACY_SCRIPTS = ['skin56-runtime.js', 'fiend82.js', 'character-pose112.js'];

export function loadLegacy(files = LEGACY_SCRIPTS) {
  const ctx = vm.createContext({atob, Uint8Array, DataView, Math, Array, Number, Error, Object, JSON});
  for (const f of files) vm.runInContext(readFileSync(new URL('../../engine/' + f, import.meta.url), 'utf8'), ctx, {filename: 'engine/' + f});
  const fn = name => { const f = vm.runInContext(`typeof ${name}==='function'?${name}:undefined`, ctx); if (!f) throw new Error(`legacy function missing: ${name}`); return f; };
  // Values crossing the VM boundary have foreign prototypes; normalise through JSON for comparisons.
  const plain = v => JSON.parse(JSON.stringify(v));
  return {ctx, fn, plain};
}
