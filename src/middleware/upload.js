// Accepts one photo per request (a pet photo or a profile picture). Photos are
// held in memory only until they are sent to Supabase Storage (a serverless
// host has no permanent disk).
const multer = require('multer');
const HttpError = require('../lib/http-error');
const config = require('../config');
const { IMAGE_EXT } = require('../services/photos');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxBytes, files: 1 },
  fileFilter: (req, file, cb) => (IMAGE_EXT[file.mimetype]
    ? cb(null, true)
    : cb(new HttpError(400, 'Photo must be a JPG, PNG, WebP or GIF image'))),
});

const uploadPetPhoto = upload.single('photo');
const uploadAvatar = upload.single('avatar');

module.exports = { uploadPetPhoto, uploadAvatar };
