const multer = require('multer');
const fs = require('fs');
const path = require('path');

// Ensure uploads directory exists at startup
const uploadsDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

/**
 * Multer instance configured for temporary local disk storage.
 * Files land in /uploads and must be explicitly deleted after processing.
 */
const upload = multer({ dest: uploadsDir });

module.exports = { upload };
