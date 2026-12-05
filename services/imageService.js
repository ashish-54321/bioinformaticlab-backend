const sharp = require('sharp');
const cloudinary = require('../utils/cloudinary');

const NEWS_FOLDER = process.env.CLOUDINARY_NEWS_FOLDER || 'bioinformaticlab/news';
const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 78;

// Resize (never enlarge), fix phone-camera rotation, strip metadata and
// re-encode as WebP. A 5 MB phone photo usually ends up around 150-300 KB.
async function compressImage(buffer) {
    const { data, info } = await sharp(buffer, { failOn: 'none' })
        .rotate()
        .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY, effort: 4 })
        .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
}

function uploadBuffer(buffer) {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: NEWS_FOLDER, resource_type: 'image', format: 'webp', overwrite: false },
            (error, result) => (error ? reject(error) : resolve(result))
        );
        stream.end(buffer);
    });
}

async function processAndUpload(file) {
    let compressed;
    try {
        compressed = await compressImage(file.buffer);
    } catch {
        const err = new Error(`"${file.originalname}" is not a valid image or is damaged.`);
        err.status = 400;
        throw err;
    }
    const result = await uploadBuffer(compressed.data);
    return {
        url: result.secure_url,
        publicId: result.public_id,
        width: result.width || compressed.width,
        height: result.height || compressed.height,
        bytes: result.bytes || compressed.data.length,
    };
}

// Uploads in parallel. If any upload fails, the ones that succeeded are removed
// again so nothing is left orphaned in Cloudinary.
async function uploadMany(files) {
    const results = await Promise.allSettled(files.map(processAndUpload));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) {
        const uploaded = results.filter((r) => r.status === 'fulfilled').map((r) => r.value.publicId);
        await deleteMany(uploaded);
        throw failed.reason;
    }
    return results.map((r) => r.value);
}

async function deleteMany(publicIds) {
    const ids = (publicIds || []).filter(Boolean);
    await Promise.allSettled(ids.map((id) => cloudinary.uploader.destroy(id, { invalidate: true })));
}

module.exports = { uploadMany, deleteMany, compressImage, NEWS_FOLDER };
