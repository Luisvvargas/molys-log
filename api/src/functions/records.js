const { app } = require('@azure/functions');
const { withDatabase, randomUUID } = require('../db');
const { json, badRequest, notFound, serverError } = require('../http');
const { validateRecord } = require('../validation');

app.http('records', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'pets/{petId}/records',
  handler: async (request, context) => {
    try {
      return await withDatabase(async (client) => {
        const pet = await client.query('SELECT id FROM pets WHERE id = $1', [request.params.petId]);
        if (!pet.rowCount) return notFound('Pet not found.');

        if (request.method === 'GET') {
          const result = await client.query(
            `SELECT r.id, r.pet_id AS "petId", r.record_type AS "recordType", r.title,
                    r.occurred_on AS "occurredOn", r.notes, r.weight_kg::float AS "weightKg",
                    r.next_due_date AS "nextDueDate", r.created_at AS "createdAt",
                    COALESCE(
                      json_agg(
                        json_build_object(
                          'id', a.id,
                          'fileName', a.original_name,
                          'contentType', a.content_type,
                          'sizeBytes', a.size_bytes
                        )
                      ) FILTER (WHERE a.id IS NOT NULL),
                      '[]'::json
                    ) AS attachments
             FROM health_records r
             LEFT JOIN attachments a ON a.record_id = r.id
             WHERE r.pet_id = $1
             GROUP BY r.id
             ORDER BY r.occurred_on DESC, r.created_at DESC`,
            [request.params.petId],
          );
          return json(200, result.rows);
        }

        let record;
        try {
          record = validateRecord(await request.json());
        } catch (error) {
          return badRequest(error.message);
        }

        const id = randomUUID();
        const result = await client.query(
          `INSERT INTO health_records
             (id, pet_id, record_type, title, occurred_on, notes, weight_kg, next_due_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, pet_id AS "petId", record_type AS "recordType", title,
                     occurred_on AS "occurredOn", notes, weight_kg::float AS "weightKg",
                     next_due_date AS "nextDueDate", created_at AS "createdAt"`,
          [
            id,
            request.params.petId,
            record.recordType,
            record.title,
            record.occurredOn,
            record.notes,
            record.weightKg,
            record.nextDueDate,
          ],
        );
        return json(201, { ...result.rows[0], attachments: [] });
      });
    } catch (error) {
      return serverError(context, error);
    }
  },
});

app.http('alerts', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'alerts',
  handler: async (_request, context) => {
    try {
      return await withDatabase(async (client) => {
        const result = await client.query(`
          SELECT r.id, r.pet_id AS "petId", p.name AS "petName", r.title,
                 r.next_due_date AS "nextDueDate",
                 (r.next_due_date - CURRENT_DATE)::int AS "daysUntilDue"
          FROM health_records r
          JOIN pets p ON p.id = r.pet_id
          WHERE r.record_type = 'vaccine'
            AND r.next_due_date IS NOT NULL
            AND r.next_due_date <= CURRENT_DATE + INTERVAL '30 days'
          ORDER BY r.next_due_date ASC
        `);
        return json(200, result.rows);
      });
    } catch (error) {
      return serverError(context, error);
    }
  },
});
