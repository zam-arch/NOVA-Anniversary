// Carga los scripts clásicos del motor en el contexto actual de Node.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const here = new URL('../../engine/', import.meta.url);
for (const f of ['nova-ai-formats.js', 'nova-cff-runtime.js'])
  if (!globalThis[f === 'nova-ai-formats.js' ? 'NovaAIFormats' : 'NovaCFFRuntime'])
    vm.runInThisContext(readFileSync(new URL(f, here), 'utf8'), { filename: f });
export const F = globalThis.NovaAIFormats;
export const R = globalThis.NovaCFFRuntime;
