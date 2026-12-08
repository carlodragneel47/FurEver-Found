// Pet photos and profile pictures uploaded by members are stored in Supabase
// Storage (bucket "pet-photos"; pets/ and avatars/ folders). The sample photos
// in public/img/pets stay as files.
const crypto = require('crypto');
const { admin } = require('../lib/supabase');
const { supabase: cfg } = require('../config');

// The stored extension comes from the (whitelisted) MIME type, never from the
// client-supplied file name.
const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const FOLDERS = ['pets', 'avatars'];

const bucket = () => admin().storage.from(cfg.bucket);
const publicPrefix = () => `${cfg.url}/storage/v1/object/public/${cfg.bucket}/`;

// Uploads a multer file (memory storage) and returns its public URL.
async function uploadPhoto(file, folder = 'pets') {
  const name = `${folder}/${crypto.randomBytes(10).toString('hex')}${IMAGE_EXT[file.mimetype]}`;
  const { error } = await bucket().upload(name, file.buffer, { contentType: file.mimetype, cacheControl: '31536000', upsert: false });
  if (error) throw new Error('Photo upload failed: ' + error.message);
  return bucket().getPublicUrl(name).data.publicUrl;
}

// Only photos uploaded to our bucket are ever deleted (never the bundled
// sample photos). A failed delete is logged, not thrown: the record change
// that triggered it has already been saved.
async function removePhoto(url) {
  if (!url || !String(url).startsWith(publicPrefix())) return;
  const objectPath = decodeURIComponent(String(url).slice(publicPrefix().length));
  const { error } = await bucket().remove([objectPath]);
  if (error) console.error('Could not delete photo', objectPath, error.message);
}

// Uploads the request's photo (if any), then runs save(photoUrl). If saving
// fails, the new photo is deleted so no orphan files are left behind.
async function withUploadedPhoto(file, save, folder = 'pets') {
  const photo = file ? await uploadPhoto(file, folder) : null;
  try { return await save(photo); } catch (err) { await removePhoto(photo); throw err; }
}

// Deletes every uploaded photo (reset script only).
async function removeAllPhotos() {
  for (const folder of FOLDERS) {
    for (;;) {
      const { data, error } = await bucket().list(folder, { limit: 1000 });
      if (error) throw new Error('Could not list photos: ' + error.message);
      const files = data.filter((f) => f.id).map((f) => `${folder}/${f.name}`);
      if (!files.length) break;
      const res = await bucket().remove(files);
      if (res.error) throw new Error('Could not delete photos: ' + res.error.message);
    }
  }
}

module.exports = { IMAGE_EXT, removePhoto, withUploadedPhoto, removeAllPhotos };
