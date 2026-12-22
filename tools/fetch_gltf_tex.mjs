import fs from 'fs'; import path from 'path';
const OUT = '/sdcard/dsh_work/emberfall/assets/models';
let ok = 0; const fail = [];
for (const id of fs.readdirSync(OUT)) {
  const dir = path.join(OUT, id);
  const g = fs.readdirSync(dir).find(f => f.endsWith('.gltf')); if (!g) continue;
  const j = JSON.parse(fs.readFileSync(path.join(dir, g), 'utf8'));
  for (const im of j.images || []) {
    if (!im.uri || im.uri.startsWith('data:')) continue;
    const dest = path.join(dir, decodeURIComponent(im.uri));
    if (fs.existsSync(dest)) continue;
    const name = path.basename(im.uri);
    const cands = [
      `https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/${id}/${name}`,
      `https://dl.polyhaven.org/file/ph-assets/Models/png/1k/${id}/${name.replace(/\.jpg$/, '.png')}`,
    ];
    let done = false;
    for (const u of cands) {
      try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(90000) }); if (!r.ok) continue; const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(dest, b); ok++; done = true; break; }
      catch (e) { }
    }
    if (!done) fail.push(id + '/' + name);
  }
}
console.log('tex ok', ok, 'fail', fail.length); for (const f of fail) console.log('F', f);
