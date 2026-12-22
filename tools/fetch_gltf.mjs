import fs from 'fs'; import path from 'path';
const IDS = ['gothic_statue','antique_estoc','kite_shield','lantern_chandelier_01','brass_candleholders','horse_statue_01','marble_bust_01'];
const OUT = '/sdcard/dsh_work/emberfall/assets/models';
let ok = 0, fail = [];
for (const id of IDS) {
  const dir = path.join(OUT, id); fs.mkdirSync(dir, { recursive: true });
  const base = `https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/${id}/`;
  const gl = base + `${id}_1k.gltf`;
  let txt;
  try { const r = await fetch(gl, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(r.status); txt = await r.text(); }
  catch (e) { fail.push([id, 'gltf', String(e.message)]); continue; }
  fs.writeFileSync(path.join(dir, `${id}_1k.gltf`), txt);
  const j = JSON.parse(txt);
  const uris = new Set();
  for (const b of j.buffers || []) if (b.uri && !b.uri.startsWith('data:')) uris.add(b.uri);
  for (const im of j.images || []) if (im.uri && !im.uri.startsWith('data:')) uris.add(im.uri);
  for (const u of uris) {
    const dest = path.join(dir, decodeURIComponent(u));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try { const r = await fetch(base + u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(r.status); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(dest, b); ok++; }
    catch (e) { fail.push([id, u, String(e.message)]); }
  }
}
console.log('files', ok, 'fail', fail.length); for (const f of fail) console.log('F', f.join(' '));
