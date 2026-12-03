const { app } = require('@azure/functions');
const { withDatabase, randomUUID } = require('../db');
const { ownsRecord, createAttachment, findAttachment } = require('../data');
const { uploadPrivateBlob, downloadPrivateBlob, deletePrivateBlob } = require('../storage');
const { json, badRequest, notFound, missingProfile, serverError } = require('../http');
const { isUuid, profileIdFrom } = require('../profile');
const { decodeAttachment, safeBlobName } = require('../validation');

app.http('recordAttachments', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'records/{recordId}/attachments',
  handler: async (request, context) => {
    const ownerId = profileIdFrom(request);
    if (!ownerId) return missingProfile();
    const { recordId } = request.params;
    if (!isUuid(recordId)) return notFound('Record not found.');
    try {
      let file;
      try {
        file = decodeAttachment(await request.json());
      } catch (error) {
        return badRequest(error.message);
      }

      return await withDatabase(async (client) => {
        if (!(await ownsRecord(client, ownerId, recordId))) return notFound('Record not found.');

        const blobName = safeBlobName(recordId, file.originalName, randomUUID());
        await uploadPrivateBlob(blobName, file.buffer, file.contentType);
        try {
          const created = await createAttachment(client, ownerId, recordId, {
            blobName, originalName: file.originalName, contentType: file.contentType, sizeBytes: file.buffer.length,
          });
          if (created) return json(201, created);
          await deletePrivateBlob(blobName).catch(() => {});
          return notFound('Record not found.');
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
    // Opened from a plain link, so the profile travels in the query string like every other call.
    const ownerId = profileIdFrom(request);
    if (!ownerId) return missingProfile();
    const { attachmentId } = request.params;
    if (!isUuid(attachmentId)) return notFound('Attachment not found.');
    try {
      return await withDatabase(async (client) => {
        const file = await findAttachment(client, ownerId, attachmentId);
        if (!file) return notFound('Attachment not found.');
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
