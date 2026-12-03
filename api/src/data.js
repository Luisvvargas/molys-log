// Every query that reads or writes pet data takes the owner's profile ID and filters by it.
// Records and attachments have no owner column of their own: they are reached through their pet.
const { randomUUID } = require('node:crypto');

const RECORD_COLUMNS = `r.id, r.pet_id AS "petId", r.record_type AS "recordType", r.title,
  r.occurred_on AS "occurredOn", r.notes, r.weight_kg::float AS "weightKg",
  r.next_due_date AS "nextDueDate", r.created_at AS "createdAt"`;

async function listPets(client, ownerId) {
  const result = await client.query(
    `SELECT p.id, p.name, p.species, p.breed,
            p.birth_date AS "birthDate", p.created_at AS "createdAt",
            COUNT(r.id)::int AS "recordCount"
     FROM pets p
     LEFT JOIN health_records r ON r.pet_id = p.id
     WHERE p.owner_id = $1
     GROUP BY p.id
     ORDER BY p.created_at ASC`,
    [ownerId],
  );
  return result.rows;
}

async function createPet(client, ownerId, pet) {
  const result = await client.query(
    `INSERT INTO pets (id, owner_id, name, species, breed, birth_date)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, species, breed, birth_date AS "birthDate", created_at AS "createdAt"`,
    [randomUUID(), ownerId, pet.name, pet.species, pet.breed, pet.birthDate],
  );
  return { ...result.rows[0], recordCount: 0 };
}

async function ownsPet(client, ownerId, petId) {
  const result = await client.query('SELECT 1 FROM pets WHERE id = $1 AND owner_id = $2', [petId, ownerId]);
  return result.rowCount > 0;
}

// null when the pet does not exist for this owner.
async function listRecords(client, ownerId, petId) {
  if (!(await ownsPet(client, ownerId, petId))) return null;
  const result = await client.query(
    `SELECT ${RECORD_COLUMNS},
            COALESCE(
              json_agg(json_build_object(
                'id', a.id, 'fileName', a.original_name,
                'contentType', a.content_type, 'sizeBytes', a.size_bytes
              ) ORDER BY a.created_at) FILTER (WHERE a.id IS NOT NULL),
              '[]'::json
            ) AS attachments
     FROM health_records r
     JOIN pets p ON p.id = r.pet_id AND p.owner_id = $2
     LEFT JOIN attachments a ON a.record_id = r.id
     WHERE r.pet_id = $1
     GROUP BY r.id
     ORDER BY r.occurred_on DESC, r.created_at DESC`,
    [petId, ownerId],
  );
  return result.rows;
}

// Inserts only when the pet belongs to the owner, in one statement; null otherwise.
async function createRecord(client, ownerId, petId, record) {
  const result = await client.query(
    `INSERT INTO health_records
       (id, pet_id, record_type, title, occurred_on, notes, weight_kg, next_due_date)
     SELECT $1, p.id, $3, $4, $5, $6, $7, $8 FROM pets p WHERE p.id = $2 AND p.owner_id = $9
     RETURNING id, pet_id AS "petId", record_type AS "recordType", title,
               occurred_on AS "occurredOn", notes, weight_kg::float AS "weightKg",
               next_due_date AS "nextDueDate", created_at AS "createdAt"`,
    [randomUUID(), petId, record.recordType, record.title, record.occurredOn,
      record.notes, record.weightKg, record.nextDueDate, ownerId],
  );
  return result.rowCount ? { ...result.rows[0], attachments: [] } : null;
}

async function listAlerts(client, ownerId) {
  const result = await client.query(
    `SELECT r.id, r.pet_id AS "petId", p.name AS "petName", r.title,
            r.next_due_date AS "nextDueDate",
            (r.next_due_date - CURRENT_DATE)::int AS "daysUntilDue"
     FROM health_records r
     JOIN pets p ON p.id = r.pet_id
     WHERE p.owner_id = $1
       AND r.record_type = 'vaccine'
       AND r.next_due_date IS NOT NULL
       AND r.next_due_date <= CURRENT_DATE + INTERVAL '30 days'
     ORDER BY r.next_due_date ASC`,
    [ownerId],
  );
  return result.rows;
}

async function ownsRecord(client, ownerId, recordId) {
  const result = await client.query(
    `SELECT 1 FROM health_records r JOIN pets p ON p.id = r.pet_id
     WHERE r.id = $1 AND p.owner_id = $2`,
    [recordId, ownerId],
  );
  return result.rowCount > 0;
}

// Re-checks ownership inside the INSERT, so a record moved or deleted meanwhile is not attached to.
async function createAttachment(client, ownerId, recordId, file) {
  const result = await client.query(
    `INSERT INTO attachments (id, record_id, blob_name, original_name, content_type, size_bytes)
     SELECT $1, r.id, $3, $4, $5, $6
     FROM health_records r JOIN pets p ON p.id = r.pet_id
     WHERE r.id = $2 AND p.owner_id = $7
     RETURNING id, original_name AS "fileName", content_type AS "contentType", size_bytes AS "sizeBytes"`,
    [randomUUID(), recordId, file.blobName, file.originalName, file.contentType, file.sizeBytes, ownerId],
  );
  return result.rows[0] ?? null;
}

async function findAttachment(client, ownerId, attachmentId) {
  const result = await client.query(
    `SELECT a.blob_name, a.original_name, a.content_type
     FROM attachments a
     JOIN health_records r ON r.id = a.record_id
     JOIN pets p ON p.id = r.pet_id
     WHERE a.id = $1 AND p.owner_id = $2`,
    [attachmentId, ownerId],
  );
  return result.rows[0] ?? null;
}

module.exports = {
  listPets, createPet, ownsPet, listRecords, createRecord, listAlerts,
  ownsRecord, createAttachment, findAttachment,
};
