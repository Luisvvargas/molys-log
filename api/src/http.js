function json(status, body) {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    jsonBody: body,
  };
}

function badRequest(message) {
  return json(400, { error: message });
}

function notFound(message = 'Not found') {
  return json(404, { error: message });
}

function missingProfile() {
  return badRequest('A valid profileId is required.');
}

function serverError(context, error) {
  context.error(`request failed: ${error?.code ?? error?.name ?? 'Error'}`);
  return json(500, { error: 'The request could not be completed.' });
}

module.exports = { json, badRequest, notFound, missingProfile, serverError };
