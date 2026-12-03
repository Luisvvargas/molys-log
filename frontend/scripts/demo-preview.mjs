// Local preview tool: serves frontend/dist with an in-memory mock of the API. Nothing leaves this machine.
// Not used by the build or the deployment, and not a substitute for the real API in demos or videos.
//   node scripts/demo-preview.mjs              → http://127.0.0.1:4173, every new browser profile starts empty
//   SAMPLE=1 node scripts/demo-preview.mjs     → each new profile starts with two sample pets
//   API_URL=https://… node scripts/demo-preview.mjs → no mock: /api is forwarded to that API
// Data lives per guest profile (?profileId=), like the real API. Restarting clears it.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, '../dist'), apiDir = path.join(here, '../../api'), port = process.env.PORT ?? 4173;
const lastGood = new Map(); // a rebuild empties dist for a moment; keep serving what we had
const readFile = (file) => { try { const body = fs.readFileSync(file); lastGood.set(file, body); return body; } catch { return lastGood.get(file) ?? null; } };
const load = createRequire(import.meta.url);
const V = load(path.join(apiDir, 'src/validation.js')); // real validation rules
const { profileIdFrom } = load(path.join(apiDir, 'src/profile.js')); // real profile rules
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10) + 'T00:00:00.000Z';
let n = 100; const id = (prefix) => `${prefix}${n++}`;
const files = new Map(); // attachment id → { owner, type, body }

const rec = (petId, recordType, title, occurredOn, x = {}) => ({ id: id('r'), petId, recordType, title, occurredOn, notes: null, weightKg: null, nextDueDate: null, attachments: [], ...x });
function sample(owner) {
  const moly = { id: id('p'), name: 'Moly', species: 'Dog', breed: 'Miniature schnauzer', birthDate: '2021-04-12T00:00:00.000Z' };
  const nube = { id: id('p'), name: 'Nube', species: 'Cat', breed: null, birthDate: null };
  const file = { id: id('f'), fileName: 'annual-checkup-results-and-recommendations.pdf', contentType: 'application/pdf', sizeBytes: 184320 };
  files.set(file.id, { owner, type: 'text/plain', body: 'Mock attachment' });
  return { pets: [moly, nube], records: [
    rec(moly.id, 'weight', 'Monthly weigh-in', d(-6), { weightKg: 7.85 }),
    rec(moly.id, 'vet_visit', 'Annual checkup', d(-21), { notes: 'Healthy teeth and heart. Trim the beard every six weeks.', attachments: [file] }),
    rec(moly.id, 'weight', 'Weigh-in', d(-36), { weightKg: 7.6 }),
    rec(moly.id, 'vaccine', 'Rabies', d(-353), { nextDueDate: d(12) }),
    rec(moly.id, 'note', 'Afraid of fireworks', d(-400)),
    rec(nube.id, 'vaccine', 'Triple feline', d(-370), { nextDueDate: d(-5) }),
  ] };
}
const profiles = new Map();
const storeOf = (owner) => { if (!profiles.has(owner)) profiles.set(owner, process.env.SAMPLE ? sample(owner) : { pets: [], records: [] }); return profiles.get(owner); };

const read = async (q) => { let s = ''; for await (const c of q) s += c; return JSON.parse(s); };
async function mock(q, u, query, json) {
  if (u === '/api/health') return json(200, { status: 'ok', checks: {} });
  const owner = profileIdFrom({ query });
  if (!owner) return json(400, { error: 'A valid profileId is required.' });
  const { pets, records } = storeOf(owner);
  const post = q.method === 'POST'; let m;
  if (u === '/api/pets' && post) { const p = { id: id('p'), ...V.validatePet(await read(q)) }; pets.push(p); return json(201, { ...p, recordCount: 0 }); }
  if (u === '/api/pets') return json(200, pets.map((p) => ({ ...p, recordCount: records.filter((x) => x.petId === p.id).length })));
  if (u === '/api/alerts') return json(200, records.filter((x) => x.recordType === 'vaccine' && x.nextDueDate && x.nextDueDate <= d(31)).sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate)).map((x) => ({ id: x.id, petId: x.petId, petName: pets.find((p) => p.id === x.petId).name, title: x.title, nextDueDate: x.nextDueDate, daysUntilDue: Math.round((Date.parse(x.nextDueDate.slice(0, 10)) - Date.parse(d(0).slice(0, 10))) / 864e5) })));
  if ((m = u.match(/^\/api\/pets\/(\w+)\/records$/))) {
    if (!pets.some((p) => p.id === m[1])) return json(404, { error: 'Pet not found.' });
    if (!post) return json(200, records.filter((x) => x.petId === m[1]).sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)));
    const x = { id: id('r'), petId: m[1], ...V.validateRecord(await read(q)), attachments: [] }; records.unshift(x); return json(201, x);
  }
  if ((m = u.match(/^\/api\/records\/(\w+)\/attachments$/)) && post) {
    const record = records.find((x) => x.id === m[1]);
    if (!record) return json(404, { error: 'Record not found.' });
    const f = V.decodeAttachment(await read(q)); const a = { id: id('f'), fileName: f.originalName, contentType: f.contentType, sizeBytes: f.buffer.length };
    files.set(a.id, { owner, type: f.contentType, body: f.buffer }); record.attachments.push(a); return json(201, a);
  }
  if ((m = u.match(/^\/api\/attachments\/(\w+)$/))) {
    const f = files.get(m[1]);
    if (!f || f.owner !== owner) return json(404, { error: 'Attachment not found.' });
    return f;
  }
  return json(404, { error: 'Not found' });
}

async function forward(q, r) {
  let body = ''; for await (const c of q) body += c;
  const upstream = await fetch(new URL(q.url, process.env.API_URL), { method: q.method, headers: { 'content-type': q.headers['content-type'] ?? 'application/json' }, body: q.method === 'GET' ? undefined : body });
  r.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream' });
  r.end(Buffer.from(await upstream.arrayBuffer()));
}

http.createServer(async (q, r) => {
  const url = new URL(q.url, 'http://x'); const u = url.pathname;
  const json = (s, b) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(b)); };
  if (u.startsWith('/api/')) {
    try {
      if (process.env.API_URL) return await forward(q, r);
      const file = await mock(q, u, url.searchParams, json);
      if (file) { r.writeHead(200, { 'content-type': file.type }); r.end(file.body); }
      return undefined;
    } catch (e) { return json(400, { error: e.message }); }
  }
  if (u === '/qa.js' && process.env.QA) { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end(fs.readFileSync(process.env.QA)); }
  const page = readFile(path.join(dist, 'index.html'))?.toString();
  const build = page?.match(/assets\/index-[\w-]+\.js/)?.[0];
  if (!build) { r.writeHead(503); return r.end('Run "npm run build" in frontend first.'); }
  if (u === '/__build') { r.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return r.end(build); }
  if (u === '/') { // never cached, and open tabs reload when a new build appears
    r.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store', 'clear-site-data': '"cache"' });
    return r.end(page.replace('</body>', `<script>setInterval(function(){var x=new XMLHttpRequest();x.open('GET','/__build');x.onload=function(){if(x.status===200&&x.responseText!=='${build}')location.reload()};x.send()},4000)</script></body>`));
  }
  const f = path.join(dist, path.normalize(u));
  const body = f.startsWith(dist) && path.extname(f) ? readFile(f) : null;
  if (!body) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); r.end(body);
}).listen(Number(port), '127.0.0.1', () => console.log(`ready on http://127.0.0.1:${port}${process.env.API_URL ? ` (API: ${process.env.API_URL})` : ' (mock API)'}`));
