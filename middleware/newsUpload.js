const multer = require('multer');
const { NEWS_LIMITS } = require('../config/constants');

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);

// Files are kept in memory only long enough to be compressed and sent to
// Cloudinary; nothing is written to the server's disk.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: NEWS_LIMITS.imageBytes,
        files: NEWS_LIMITS.images,
        fields: 20,
        fieldSize: 64 * 1024,
    },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_TYPES.has(file.mimetype)) return cb(null, true);
        const err = new Error(`"${file.originalname}" is not supported. Use JPG, PNG, WebP or AVIF images.`);
        err.status = 400;
        return cb(err);
    },
});

const MULTER_MESSAGES = {
    LIMIT_FILE_SIZE: `Each image must be smaller than ${NEWS_LIMITS.imageBytes / (1024 * 1024)} MB.`,
    LIMIT_FILE_COUNT: `You can upload at most ${NEWS_LIMITS.images} images.`,
    LIMIT_UNEXPECTED_FILE: `You can upload at most ${NEWS_LIMITS.images} images.`,
};

// Wraps multer so its errors come back as friendly 400 responses.
function newsImages(req, res, next) {
    upload.array('images', NEWS_LIMITS.images)(req, res, (err) => {
        if (!err) return next();
        if (err instanceof multer.MulterError) {
            return res.status(400).json({ message: MULTER_MESSAGES[err.code] || err.message });
        }
        return res.status(err.status || 400).json({ message: err.message });
    });
}

module.exports = { newsImages };
