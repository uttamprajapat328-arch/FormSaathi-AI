const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOADS_DIR = path.join(__dirname, '..', '..', 'uploads');
const MAX_FILE_SIZE_MB = Number(process.env.MAX_FILE_SIZE_MB) || 10;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadsDir();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
    const uniqueName = `${Date.now()}-${crypto.randomUUID()}${safeExt}`;
    cb(null, uniqueName);
  },
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(mime)) {
    const err = new Error(
      'Invalid file type. Please upload a PDF, JPG, or PNG file.'
    );
    err.statusCode = 400;
    return cb(err);
  }

  return cb(null, true);
}

const MAX_MULTI_FILES = 6;

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_MULTI_FILES,
  },
  fileFilter,
});

/**
 * Checks magic bytes of the uploaded file so spoofed extensions are rejected.
 */
async function validateMagicBytes(filePath, mimeType) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(8);
    const { bytesRead } = await handle.read(buffer, 0, 8, 0);
    if (bytesRead < 4) {
      return false;
    }

    if (mimeType === 'application/pdf') {
      return buffer.subarray(0, 4).toString('ascii') === '%PDF';
    }
    if (mimeType === 'image/jpeg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      return bytesRead >= 8 && pngSig.every((byte, idx) => buffer[idx] === byte);
    }
    return false;
  } finally {
    await handle.close();
  }
}

async function removeTempFile(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Failed to delete temp upload:', err.message);
    }
  }
}

function handleMulterError(err, res) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        error: `Each file must be ${MAX_FILE_SIZE_MB} MB or smaller.`,
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        error: `You can upload up to ${MAX_MULTI_FILES} documents at a time.`,
      });
    }
    return res.status(400).json({
      error: `Upload error: ${err.message}`,
    });
  }

  return res.status(err.statusCode || 400).json({
    error: err.message || 'Invalid file upload.',
  });
}

function uploadSingleDocument(req, res, next) {
  const single = upload.single('document');
  single(req, res, (err) => {
    if (!err) return next();
    return handleMulterError(err, res);
  });
}

function uploadMultipleDocuments(req, res, next) {
  const multi = upload.array('documents', MAX_MULTI_FILES);
  multi(req, res, (err) => {
    if (!err) return next();
    return handleMulterError(err, res);
  });
}

async function removeTempFiles(files) {
  if (!Array.isArray(files)) return;
  await Promise.all(files.map((f) => removeTempFile(f?.path)));
}

async function cleanupStaleUploads() {
  if (!fs.existsSync(UPLOADS_DIR)) return;
  try {
    const entries = await fs.promises.readdir(UPLOADS_DIR);
    await Promise.all(
      entries.map((name) => removeTempFile(path.join(UPLOADS_DIR, name)))
    );
  } catch (err) {
    console.error('Failed to clean temporary uploads folder:', err.message);
  }
}

module.exports = {
  MAX_FILE_SIZE_MB,
  MAX_MULTI_FILES,
  uploadSingleDocument,
  uploadMultipleDocuments,
  validateMagicBytes,
  removeTempFile,
  removeTempFiles,
  cleanupStaleUploads,
};
