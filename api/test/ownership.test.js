// Guest-profile isolation. The handler tests run everywhere with an in-memory stand-in for the
// database; the PostgreSQL tests also run when TEST_DATABASE_URL points at a disposable database:
//   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/postgres npm test
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { profileIdFrom, isUuid, LEGACY_OWNER } = require('../src/profile');
const { ensureSchema } = require('../src/db'); // the real one, kept before the handlers get a stub

const A = randomUUID();
const B = randomUUID();
const request = (method, { profileId, params = {}, body } = {}) => ({
  method,
  params,
  query: new URLSearchParams(profileId === undefined ? {} : { profileId }),
  json: async () => body,
});

// Loads the Function handlers with the database and blob storage swapped for test doubles.
function loadHandlers({ withDatabase }) {
  const handlers = {};
  const blobs = new Map();
  const stub = (file, exports) => {
    const id = require.resolve(file);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  };
  stub('@azure/functions', { app: { http: (name, options) => { handlers[name] = options.handler; } } });
  stub(path.join(__dirname, '../src/storage.js'), {
    uploadPrivateBlob: async (name, buffer) => { blobs.set(name, buffer); },
    downloadPrivateBlob: async (name) => blobs.get(name),
    deletePrivateBlob: async (name) => { blobs.delete(name); },
  });
  stub(path.join(__dirname, '../src/db.js'), { withDatabase, randomUUID });
  for (const file of ['pets', 'records', 'attachments']) {
    const id = require.resolve(`../src/functions/${file}.js`);
    delete require.cache[id];
    require(id);
  }
  const context = { error() {}, warn() {} };
  const call = (name, req) => handlers[name](req, context);
  return { call, blobs };
}

describe('profileIdFrom', () => {
  it('accepts a UUID and normalizes it to lower case', () => {
    assert.equal(profileIdFrom(request('GET', { profileId: A.toUpperCase() })), A);
  });
  it('rejects a missing, legacy, malformed or injected value', () => {
    for (const value of [undefined, '', LEGACY_OWNER, 'not-a-uuid', `${A}' OR '1'='1`, `${A} `, '00000000-0000-0000-0000-000000000000']) {
      assert.equal(profileIdFrom(request('GET', { profileId: value })), null, String(value));
    }
  });
  it('isUuid never accepts the legacy owner', () => {
    assert.equal(isUuid(LEGACY_OWNER), false);
  });
});

describe('handlers without a profile', () => {
  const touched = [];
  const { call } = loadHandlers({ withDatabase: async () => { touched.push(true); throw new Error('database must not be reached'); } });
  const cases = [
    ['pets', request('GET')],
    ['pets', request('POST', { body: { name: 'Moly', species: 'Dog' } })],
    ['records', request('GET', { params: { petId: randomUUID() } })],
    ['alerts', request('GET', { profileId: 'legacy' })],
    ['recordAttachments', request('POST', { params: { recordId: randomUUID() }, body: {} })],
    ['attachmentById', request('GET', { params: { attachmentId: randomUUID() } })],
  ];
  for (const [name, req] of cases) {
    it(`${name} ${req.method} answers 400 before touching the database`, async () => {
      const response = await call(name, req);
      assert.equal(response.status, 400);
      assert.match(response.jsonBody.error, /profileId/);
    });
  }
  it('never reached the database', () => assert.equal(touched.length, 0));

  it('treats a malformed pet or record id as not found', async () => {
    assert.equal((await call('records', request('GET', { profileId: A, params: { petId: '1 OR 1=1' } }))).status, 404);
    assert.equal((await call('attachmentById', request('GET', { profileId: A, params: { attachmentId: 'x' } }))).status, 404);
  });
});

const url = process.env.TEST_DATABASE_URL;
describe('PostgreSQL ownership', { skip: url ? false : 'set TEST_DATABASE_URL to run against PostgreSQL' }, () => {
  let client;
  let call;
  let blobs;
  const schema = `ownership_${process.pid}_${Date.now()}`;
  const legacyPet = randomUUID();

  before(async () => {
    const { Client } = require('pg');
    client = new Client({ connectionString: url });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}`);
    // The tables as they were before profiles, with one existing row.
    await client.query(`
      CREATE TABLE pets (id UUID PRIMARY KEY, name VARCHAR(80) NOT NULL, species VARCHAR(40) NOT NULL,
        breed VARCHAR(80), birth_date DATE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      INSERT INTO pets (id, name, species) VALUES ('${legacyPet}', 'Old pet', 'Dog');`);
    await ensureSchema(client);
    ({ call, blobs } = loadHandlers({ withDatabase: (callback) => callback(client) }));
  });
  after(async () => {
    if (!client) return;
    await client.query(`DROP SCHEMA ${schema} CASCADE`).catch(() => {});
    await client.end();
  });

  it('migrates without losing rows and marks them legacy', async () => {
    const rows = await client.query('SELECT owner_id FROM pets WHERE id = $1', [legacyPet]);
    assert.deepEqual(rows.rows, [{ owner_id: LEGACY_OWNER }]);
    const index = await client.query(`SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'idx_pets_owner'`, [schema]);
    assert.equal(index.rowCount, 1);
  });

  it('is safe to run the migration again', async () => {
    await client.query(`ALTER TABLE pets ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64) NOT NULL DEFAULT 'legacy'`);
    assert.equal((await client.query('SELECT COUNT(*)::int AS n FROM pets')).rows[0].n, 1);
  });

  it('starts a new profile empty: legacy rows are not visible', async () => {
    const response = await call('pets', request('GET', { profileId: A }));
    assert.equal(response.status, 200);
    assert.deepEqual(response.jsonBody, []);
    assert.equal((await call('records', request('GET', { profileId: A, params: { petId: legacyPet } }))).status, 404);
  });

  let pet;
  let vaccine;
  let file;
  it('lets a profile create and read its own pet, records, alerts and files', async () => {
    const created = await call('pets', request('POST', { profileId: A, body: { name: 'Moly', species: 'Dog', breed: 'Schnauzer' } }));
    assert.equal(created.status, 201);
    pet = created.jsonBody;
    const soon = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
    const record = await call('records', request('POST', { profileId: A, params: { petId: pet.id },
      body: { recordType: 'vaccine', title: 'Rabies', occurredOn: '2026-01-10', nextDueDate: soon } }));
    assert.equal(record.status, 201);
    vaccine = record.jsonBody;
    const upload = await call('recordAttachments', request('POST', { profileId: A, params: { recordId: vaccine.id },
      body: { fileName: 'card.pdf', contentType: 'application/pdf', dataBase64: Buffer.from('%PDF-1.4').toString('base64') } }));
    assert.equal(upload.status, 201);
    file = upload.jsonBody;

    const pets = (await call('pets', request('GET', { profileId: A }))).jsonBody;
    assert.deepEqual(pets.map((item) => [item.id, item.recordCount]), [[pet.id, 1]]);
    const records = (await call('records', request('GET', { profileId: A, params: { petId: pet.id } }))).jsonBody;
    assert.equal(records[0].attachments[0].id, file.id);
    const alerts = (await call('alerts', request('GET', { profileId: A }))).jsonBody;
    assert.deepEqual(alerts.map((alert) => alert.id), [vaccine.id]);
    const download = await call('attachmentById', request('GET', { profileId: A, params: { attachmentId: file.id } }));
    assert.equal(download.status, 200);
  });

  it('hides every one of them from another profile', async () => {
    assert.deepEqual((await call('pets', request('GET', { profileId: B }))).jsonBody, []);
    assert.deepEqual((await call('alerts', request('GET', { profileId: B }))).jsonBody, []);
    assert.equal((await call('records', request('GET', { profileId: B, params: { petId: pet.id } }))).status, 404);
    assert.equal((await call('attachmentById', request('GET', { profileId: B, params: { attachmentId: file.id } }))).status, 404);
  });

  it('refuses writes into another profile and leaves no trace', async () => {
    const blobsBefore = blobs.size;
    const record = await call('records', request('POST', { profileId: B, params: { petId: pet.id },
      body: { recordType: 'note', title: 'Intruder', occurredOn: '2026-02-01' } }));
    assert.equal(record.status, 404);
    const upload = await call('recordAttachments', request('POST', { profileId: B, params: { recordId: vaccine.id },
      body: { fileName: 'x.png', contentType: 'image/png', dataBase64: Buffer.from('png').toString('base64') } }));
    assert.equal(upload.status, 404);
    assert.equal(blobs.size, blobsBefore);
    const count = await client.query('SELECT COUNT(*)::int AS n FROM health_records WHERE pet_id = $1', [pet.id]);
    assert.equal(count.rows[0].n, 1);
  });

  it('keeps pets created by one profile out of the other after both write', async () => {
    await call('pets', request('POST', { profileId: B, body: { name: 'Nube', species: 'Cat' } }));
    const names = async (owner) => (await call('pets', request('GET', { profileId: owner }))).jsonBody.map((item) => item.name);
    assert.deepEqual(await names(A), ['Moly']);
    assert.deepEqual(await names(B), ['Nube']);
  });
});
