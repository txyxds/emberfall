// Asset pipeline: Poly Haven (CC0) textures/props/HDR -> local project
import fs from 'fs';
import path from 'path';
const ROOT = '/sdcard/dsh_work/emberfall';
const TEX = ROOT + '/assets/tex', MOD = ROOT + '/assets/models', HDR = ROOT + '/assets/hdr';
for (const d of [TEX, MOD, HDR, ROOT + '/docs']) fs.mkdirSync(d, { recursive: true });
const log = [];
async function get(url, dest, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(dest, b);
      if (b.length < 1000) throw new Error('tiny ' + b.length);
      log.push(['OK', path.basename(dest), b.length]); return true;
    } catch (e) {
      if (i === tries - 1) log.push(['FAIL', url, String(e.message)]);
      else await new Promise(r => setTimeout(r, 1200));
    }
  }
  return false;
}
const texJobs = [
  ['stone_pavers', ['diff', 'nor_gl', 'rough', 'ao']],
  ['rusty_metal_02', ['diff', 'nor_gl', 'rough', 'metal']],
  ['dark_wood', ['diff', 'nor_gl', 'rough']],
  ['fabric_leather_01', ['diff', 'nor_gl', 'rough']],
  ['bamboo_veneer', ['diff']],
  ['ribbed_metal', ['diff', 'nor_gl', 'rough']],
];
const texUrls = [];
for (const [id, maps] of texJobs) for (const m of maps)
  texUrls.push([`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_${m}_1k.jpg`, `${TEX}/${id}_${m}.jpg`]);
const manifestIds = ['gothic_statue', 'antique_estoc', 'kite_shield', 'lantern_chandelier_01', 'brass_candleholders', 'horse_statue_01', 'marble_bust_01'];
const modelUrls = [];
for (const id of manifestIds) {
  const mPath = `${process.env.TMPDIR}/ph/${id}.json`;
  if (!fs.existsSync(mPath)) { log.push(['MISSING_MANIFEST', id]); continue; }
  const j = JSON.parse(fs.readFileSync(mPath, 'utf8'));
  let found = null;
  const walk = (o, pref) => {
    if (!o || found || typeof o !== 'object') return;
    if (typeof o.url === 'string' && o.url.endsWith('.glb') && o.url.includes('1k')) { found = o.url; return; }
    for (const k in o) walk(o[k]);
  };
  walk(j);
  if (!found) { const w2 = (o) => { if (!o || found || typeof o !== 'object') return; if (typeof o.url === 'string' && o.url.endsWith('.glb')) { found = o.url; return; } for (const k in o) w2(o[k]); }; w2(j); }
  if (found) modelUrls.push([found, `${MOD}/${id}.glb`]); else log.push(['NO_GLB', id]);
}
const hdrUrls = [
  ['https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/moonless_golf_1k.hdr', HDR + '/moonless_golf_1k.hdr'],
  ['https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/dikhololo_night_1k.hdr', HDR + '/dikhololo_night_1k.hdr'],
];
const all = [...texUrls, ...modelUrls, ...hdrUrls];
let i = 0;
async function worker() { while (i < all.length) { const [u, d] = all[i++]; await get(u, d); } }
await Promise.all([worker(), worker(), worker(), worker()]);
fs.writeFileSync(ROOT + '/docs/fetch_log.json', JSON.stringify(log, null, 1));
const ok = log.filter(l => l[0] === 'OK'), fail = log.filter(l => l[0] !== 'OK');
console.log('OK', ok.length, 'FAIL', fail.length, 'MB', (ok.reduce((a, b) => a + b[2], 0) / 1e6).toFixed(1));
for (const f of fail) console.log('FAIL', f[1], f[2] || '');
