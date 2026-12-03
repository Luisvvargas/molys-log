const test = require('node:test');
const assert = require('node:assert');
const { validatePet, validateRecord, decodeAttachment, MAX_FILE_BYTES, safeBlobName } = require('../src/validation');

test('valid pet input is normalized', () => {
  assert.deepStrictEqual(validatePet({ name: '  Moly ', species: 'Dog', breed: '', birthDate: '2021-05-03' }), {
    name: 'Moly',
    species: 'Dog',
    breed: null,
    birthDate: '2021-05-03',
  });
});

test('record validation rejects unknown types and invalid dates', () => {
  assert.throws(() => validateRecord({ recordType: 'secret', title: 'x', occurredOn: '2026-01-01' }), /type/i);
  assert.throws(() => validateRecord({ recordType: 'note', title: 'x', occurredOn: '2026-02-31' }), /date/i);
});

test('vaccine record accepts an upcoming due date', () => {
  const record = validateRecord({
    recordType: 'vaccine',
    title: 'Rabies booster',
    occurredOn: '2026-11-01',
    nextDueDate: '2026-12-15',
  });
  assert.strictEqual(record.nextDueDate, '2026-12-15');
  assert.strictEqual(record.weightKg, null);
});

test('attachment validation allows small PDFs and blocks unsupported content', () => {
  const attachment = decodeAttachment({
    fileName: 'visit.pdf',
    contentType: 'application/pdf',
    dataBase64: Buffer.from('demo').toString('base64'),
  });
  assert.strictEqual(attachment.buffer.toString(), 'demo');
  assert.throws(() => decodeAttachment({ fileName: 'x.exe', contentType: 'application/octet-stream', dataBase64: 'YQ==' }), /PDF/i);
});

test('attachment validation enforces 5 MB limit', () => {
  assert.throws(() => decodeAttachment({
    fileName: 'large.pdf',
    contentType: 'application/pdf',
    dataBase64: Buffer.alloc(MAX_FILE_BYTES + 1).toString('base64'),
  }), /5 MB/i);
});

test('blob names cannot contain path traversal from the original file name', () => {
  const name = safeBlobName('record-id', '../../unsafe file.pdf', '00000000-0000-4000-8000-000000000000');
  assert.match(name, /^record-id\/[0-9a-f-]+-/);
  assert.ok(!name.includes('..'));
  assert.ok(!name.includes(' '));
});
