const RECORD_TYPES = new Set(['vaccine', 'vet_visit', 'medication', 'weight', 'note']);
const FILE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function cleanText(value, maxLength, required = false) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) throw new Error('A required field is missing.');
  if (result.length > maxLength) throw new Error(`Text must be ${maxLength} characters or fewer.`);
  return result || null;
}

function cleanDate(value, required = false) {
  if (!value && !required) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Dates must use YYYY-MM-DD.');
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('The date is invalid.');
  }
  return value;
}

function validatePet(body = {}) {
  return {
    name: cleanText(body.name, 80, true),
    species: cleanText(body.species, 40, true),
    breed: cleanText(body.breed, 80),
    birthDate: cleanDate(body.birthDate),
  };
}

function validateRecord(body = {}) {
  const recordType = cleanText(body.recordType, 24, true);
  if (!RECORD_TYPES.has(recordType)) throw new Error('The record type is invalid.');

  let weightKg = null;
  if (body.weightKg !== undefined && body.weightKg !== null && body.weightKg !== '') {
    weightKg = Number(body.weightKg);
    if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 999) {
      throw new Error('Weight must be a positive number below 1000 kg.');
    }
  }

  return {
    recordType,
    title: cleanText(body.title, 120, true),
    occurredOn: cleanDate(body.occurredOn, true),
    notes: cleanText(body.notes, 4000),
    weightKg,
    nextDueDate: cleanDate(body.nextDueDate),
  };
}

function decodeAttachment(body = {}) {
  const originalName = cleanText(body.fileName, 180, true);
  const contentType = cleanText(body.contentType, 80, true);
  if (!FILE_TYPES.has(contentType)) throw new Error('Only PDF, JPG and PNG files are allowed.');
  if (typeof body.dataBase64 !== 'string' || !body.dataBase64) throw new Error('The file is empty.');

  const buffer = Buffer.from(body.dataBase64, 'base64');
  if (!buffer.length) throw new Error('The file is empty.');
  if (buffer.length > MAX_FILE_BYTES) throw new Error('The file must be 5 MB or smaller.');

  return { originalName, contentType, buffer };
}

function safeBlobName(recordId, fileName, id) {
  const sanitized = fileName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(-100);
  return `${recordId}/${id}-${sanitized}`;
}

module.exports = {
  RECORD_TYPES,
  FILE_TYPES,
  MAX_FILE_BYTES,
  cleanDate,
  validatePet,
  validateRecord,
  decodeAttachment,
  safeBlobName,
};
