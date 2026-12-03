const { app } = require('@azure/functions');
const { withDatabase } = require('../db');
const { listPets, createPet } = require('../data');
const { json, badRequest, missingProfile, serverError } = require('../http');
const { profileIdFrom } = require('../profile');
const { validatePet } = require('../validation');

app.http('pets', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'pets',
  handler: async (request, context) => {
    const ownerId = profileIdFrom(request);
    if (!ownerId) return missingProfile();
    try {
      if (request.method === 'GET') return json(200, await withDatabase((client) => listPets(client, ownerId)));

      let pet;
      try {
        pet = validatePet(await request.json());
      } catch (error) {
        return badRequest(error.message);
      }
      return json(201, await withDatabase((client) => createPet(client, ownerId, pet)));
    } catch (error) {
      return serverError(context, error);
    }
  },
});
