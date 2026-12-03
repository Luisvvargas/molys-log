const { DefaultAzureCredential, ManagedIdentityCredential } = require('@azure/identity');
const { BlobServiceClient } = require('@azure/storage-blob');

function getContainer(env = process.env) {
  const url = `https://${env.STORAGE_ACCOUNT_NAME}.blob.core.windows.net`;
  const credential = env.IDENTITY_ENDPOINT ? new ManagedIdentityCredential() : new DefaultAzureCredential();
  return new BlobServiceClient(url, credential).getContainerClient(env.DOCUMENTS_CONTAINER);
}

async function uploadPrivateBlob(blobName, buffer, contentType, env = process.env) {
  const blob = getContainer(env).getBlockBlobClient(blobName);
  await blob.uploadData(buffer, {
    blobHTTPHeaders: { blobContentType: contentType },
  });
}

async function downloadPrivateBlob(blobName, env = process.env) {
  return getContainer(env).getBlockBlobClient(blobName).downloadToBuffer();
}

async function deletePrivateBlob(blobName, env = process.env) {
  await getContainer(env).getBlockBlobClient(blobName).deleteIfExists();
}

module.exports = { uploadPrivateBlob, downloadPrivateBlob, deletePrivateBlob };
