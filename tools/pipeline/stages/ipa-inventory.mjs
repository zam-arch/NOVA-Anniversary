// Stage: list every .pack inside the IPA and count files by extension and container signature.
// Output contains names, sizes and hashes only (no content).
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {openZip, sha256} from '../../lib/zip.mjs';

const SIGS = [['BRES', b => b[0] === 0x42 && b[1] === 0x52 && b[2] === 0x45 && b[3] === 0x53], ['RIFF', b => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46], ['PVR!', b => b[44] === 0x50 && b[45] === 0x56 && b[46] === 0x52 && b[47] === 0x21], ['xml', b => b[0] === 0x3c]];
const sig = b => (SIGS.find(([, f]) => b.length > 48 && f(b)) ?? ['other'])[0];

export default {
  id: 'ipa-inventory',
  async run(ctx) {
    const ipa = openZip(ctx.ipaBytes), packs = [], byExt = {}, bySig = {};
    for (const e of ipa.entries.filter(e => e.name.endsWith('.pack'))) {
      const pack = openZip(ipa.read(e.name)), files = [];
      for (const f of pack.entries.filter(f => !f.dir)) {
        const b = pack.read(f.name), ext = path.extname(f.name).toLowerCase() || '(none)', s = sig(b);
        byExt[ext] = (byExt[ext] ?? 0) + 1; bySig[s] = (bySig[s] ?? 0) + 1;
        files.push({name: f.name, bytes: f.size, sha256: sha256(b), signature: s});
      }
      packs.push({pack: e.name.split('/').pop(), bytes: e.size, files});
    }
    const total = packs.reduce((n, p) => n + p.files.length, 0);
    writeFileSync(path.join(ctx.dir('ipa-inventory'), 'ipa-inventory.json'), JSON.stringify({source_sha256: ctx.ipaSha, packs}, null, 1));
    return {ok: true, summary: {packs: packs.length, files: total, byExt, bySignature: bySig}};
  },
};
