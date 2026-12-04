// Etapa del pipeline del hilo 5 (tools/pipeline/run.mjs): IA, eventos y sonidos → NAP v1.
// Requiere el arnés de integración (tools/lib/napwriter.mjs); registrar en STAGES al fusionarlo.
import { recoverAll, summarize } from '../../../reverse-engineering/ai/recover-ai.mjs';
import { eventAssets, aiAssets } from '../../../reverse-engineering/ai/to-nap.mjs';

export default {
  id: 'ai-events',
  needs: [],
  async run(ctx) {
    const { PackWriter } = await import('../../lib/napwriter.mjs');
    const r = recoverAll(ctx.ipa), s = summarize(r);
    if (s.ipa.sha256 !== ctx.ipaSha) return { ok: false, error: 'source hash mismatch' };
    const w = new PackWriter({ source: { sha256: ctx.ipaSha }, generator: { tool: 'reverse-engineering/ai/recover-ai.mjs' } });
    for (const a of [...eventAssets(r), ...aiAssets(r)]) w.add(a);
    const { report } = w.write(ctx.dir('ai-events'));
    return { ok: report.ok, summary: { events: report.counts.event, ai: report.counts.ai, cff: s.cff.files, consts: s.consts.params, warnings: report.warnings.length } };
  },
};
