const { app } = require('@azure/functions');
const { withDatabase, randomUUID } = require('../db');
const { uploadPrivateBlob, downloadPrivateBlob, deletePrivateBlob } = require('../storage');
const { json, badRequest, notFound, serverError } = require('../http');
const { decodeAttachment, safeBlobName } = require('../validation');

app.http('recordAttachments', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'records/{recordId}/attachments',
  handler: async (request, context) => {
    try {
      let file;
      try {
        file = decodeAttachment(await request.json());
      } catch (error) {
        return badRequest(error.message);
      }

      return await withDatabase(async (client) => {
        const record = await client.query('SELECT id FROM health_records WHERE id = $1', [request.params.recordId]);
        if (!record.rowCount) return notFound('Record not found.');

        const id = randomUUID();
        const blobName = safeBlobName(request.params.recordId, file.originalName, randomUUID());
        await uploadPrivateBlob(blobName, file.buffer, file.contentType);
        try {
          const result = await client.query(
            `INSERT INTO attachments (id, record_id, blob_name, original_name, content_type, size_bytes)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, original_name AS "fileName", content_type AS "contentType", size_bytes AS "sizeBytes"`,
            [id, request.params.recordId, blobName, file.originalName, file.contentType, file.buffer.length],
          );
          return json(201, result.rows[0]);
        } catch (error) {
          await deletePrivateBlob(blobName).catch(() => {});
          throw error;
        }
      });
    } catch (error) {
      return serverError(context, error);
    }
  },
});

app.http('attachmentById', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'attachments/{attachmentId}',
  handler: async (request, context) => {
    try {
      return await withDatabase(async (client) => {
        const result = await client.query(
          `SELECT blob_name, original_name, content_type FROM attachments WHERE id = $1`,
          [request.params.attachmentId],
        );
        if (!result.rowCount) return notFound('Attachment not found.');
        const file = result.rows[0];
        const body = await downloadPrivateBlob(file.blob_name);
        const safeName = file.original_name.replace(/[\r\n"]/g, '_');
        return {
          status: 200,
          headers: {
            'content-type': file.content_type,
            'content-disposition': `inline; filename="${safeName}"`,
            'cache-control': 'private, no-store',
          },
          body,
        };
      });
    } catch (error) {
      return serverError(context, error);
    }
  },
});
