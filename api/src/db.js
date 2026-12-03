const { randomUUID } = require('node:crypto');
const { Client } = require('pg');

let schemaReady;

function createClient(env = process.env) {
  return new Client({
    host: env.DB_HOST,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    port: 5432,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 8000,
    query_timeout: 8000,
  });
}

async function ensureSchema(client) {
  if (!schemaReady) {
    schemaReady = client.query(`
    CREATE TABLE IF NOT EXISTS pets (
      id UUID PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      species VARCHAR(40) NOT NULL,
      breed VARCHAR(80),
      birth_date DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS health_records (
      id UUID PRIMARY KEY,
      pet_id UUID NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      record_type VARCHAR(24) NOT NULL CHECK (
        record_type IN ('vaccine', 'vet_visit', 'medication', 'weight', 'note')
      ),
      title VARCHAR(120) NOT NULL,
      occurred_on DATE NOT NULL,
      notes TEXT,
      weight_kg NUMERIC(6, 2),
      next_due_date DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id UUID PRIMARY KEY,
      record_id UUID NOT NULL REFERENCES health_records(id) ON DELETE CASCADE,
      blob_name VARCHAR(300) NOT NULL UNIQUE,
      original_name VARCHAR(180) NOT NULL,
      content_type VARCHAR(80) NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_health_records_pet_date
      ON health_records (pet_id, occurred_on DESC);
    CREATE INDEX IF NOT EXISTS idx_attachments_record
      ON attachments (record_id);

    -- Guest profiles (non-destructive): rows from before profiles become 'legacy',
    -- which no profile ID can match. Records and attachments are owned through their pet.
    ALTER TABLE pets ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64) NOT NULL DEFAULT 'legacy';
    CREATE INDEX IF NOT EXISTS idx_pets_owner
      ON pets (owner_id, created_at);
    `).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
}

async function withDatabase(callback, env = process.env) {
  const client = createClient(env);
  try {
    await client.connect();
    await ensureSchema(client);
    return await callback(client);
  } finally {
    await client.end().catch(() => {});
  }
}

module.exports = { createClient, ensureSchema, withDatabase, randomUUID };
