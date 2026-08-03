const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');

/**
 * Singleton Cloudflare R2 S3-compatible client.
 */
const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.CLOUDFLARE_ACCESS_KEY_ID,
    secretAccessKey: process.env.CLOUDFLARE_SECRET_ACCESS_KEY,
  },
});

/**
 * Upload a local file to Cloudflare R2 and return its public URL.
 * @param {string} filePath - Absolute path to the local temp file
 * @param {string} fileName - Original file name (used in key)
 * @param {string} contentType - MIME type of the file
 * @returns {Promise<string>} Public URL of the uploaded file
 */
async function uploadToR2(filePath, fileName, contentType) {
  const fileContent = fs.readFileSync(filePath);
  const key = `uploads/${Date.now()}_${fileName}`;

  await r2Client.send(new PutObjectCommand({
    Bucket: process.env.CLOUDFLARE_BUCKET_NAME,
    Key: key,
    Body: fileContent,
    ContentType: contentType,
  }));

  return `${process.env.CLOUDFLARE_PUBLIC_URL}/${key}`;
}

module.exports = { r2Client, uploadToR2 };
