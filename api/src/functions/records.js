const { app } = require('@azure/functions');
const { withDatabase } = require('../db');
const { listRecords, createRecord, listAlerts } = require('../data');
const { json, badRequest, notFound, missingProfile, serverError } = require('../http');
const { isUuid, profileIdFrom } = require('../profile');
const { validateRecord } = require('../validation');

app.http('records', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'pets/{petId}/records',
  handler: async (request, context) => {
    const ownerId = profileIdFrom(request);
    if (!ownerId) return missingProfile();
    const { petId } = request.params;
    // Another profile's pet answers exactly like a pet that does not exist.
    if (!isUuid(petId)) return notFound('Pet not found.');
    try {
      if (request.method === 'GET') {
        const records = await withDatabase((client) => listRecords(client, ownerId, petId));
        return records ? json(200, records) : notFound('Pet not found.');
      }

      let record;
      try {
        record = validateRecord(await request.json());
      } catch (error) {
        return badRequest(error.message);
      }
      const created = await withDatabase((client) => createRecord(client, ownerId, petId, record));
      return created ? json(201, created) : notFound('Pet not found.');
    } catch (error) {
      return serverError(context, error);
    }
  },
});

app.http('alerts', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'alerts',
  handler: async (request, context) => {
    const ownerId = profileIdFrom(request);
    if (!ownerId) return missingProfile();
    try {
      return json(200, await withDatabase((client) => listAlerts(client, ownerId)));
    } catch (error) {
      return serverError(context, error);
    }
  },
});
