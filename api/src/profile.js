// Guest profiles: each browser keeps a random UUID and sends it as ?profileId=.
// It separates one browser's data from another's. It is not authentication: anyone who
// learns a profile ID can read that profile, so it must never be shown as a login.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Rows created before profiles existed. No valid profile ID can match it, so they stay hidden.
const LEGACY_OWNER = 'legacy';

function isUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

function profileIdFrom(request) {
  const value = request.query?.get?.('profileId') ?? null;
  return isUuid(value) ? value.toLowerCase() : null;
}

module.exports = { LEGACY_OWNER, isUuid, profileIdFrom };
