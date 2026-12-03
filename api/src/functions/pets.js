const { app } = require('@azure/functions');
const { withDatabase, randomUUID } = require('../db');
const { json, badRequest, serverError } = require('../http');
const { validatePet } = require('../validation');

app.http('pets', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'pets',
  handler: async (request, context) => {
    try {
      return await withDatabase(async (client) => {
        if (request.method === 'GET') {
          const result = await client.query(`
            SELECT p.id, p.name, p.species, p.breed,
                   p.birth_date AS "birthDate", p.created_at AS "createdAt",
                   COUNT(r.id)::int AS "recordCount"
            FROM pets p
            LEFT JOIN health_records r ON r.pet_id = p.id
            GROUP BY p.id
            ORDER BY p.created_at ASC
          `);
          return json(200, result.rows);
        }

        let pet;
        try {
          pet = validatePet(await request.json());
        } catch (error) {
          return badRequest(error.message);
        }

        const id = randomUUID();
        const result = await client.query(
          `INSERT INTO pets (id, name, species, breed, birth_date)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, name, species, breed, birth_date AS "birthDate", created_at AS "createdAt"`,
          [id, pet.name, pet.species, pet.breed, pet.birthDate],
        );
        return json(201, { ...result.rows[0], recordCount: 0 });
      });
    } catch (error) {
      return serverError(context, error);
    }
  },
});
