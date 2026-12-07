const mongoose = require('mongoose');
const { NEWS_CATEGORIES, NEWS_LIMITS } = require('../config/constants');

const imageSchema = new mongoose.Schema({
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    width: Number,
    height: Number,
    bytes: Number,
}, { _id: false });

// Optional video shown at the top of the article instead of the cover photo.
//   kind 'youtube': only the 11-character video id is stored, never raw embed HTML
//   kind 'upload':  a file uploaded to Cloudinary; url is the compressed MP4,
//                   originalUrl the uploaded file (player fallback)
const videoSchema = new mongoose.Schema({
    kind: { type: String, enum: ['youtube', 'upload'], required: true },
    youtubeId: String,
    title: String,
    publicId: String,
    url: String,
    originalUrl: String,
    thumbnail: String,
    width: Number,
    height: Number,
    bytes: Number,
    duration: Number,
}, { _id: false });

const newsSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: NEWS_LIMITS.title },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Old slugs are kept so that links shared before a rename still resolve.
    previousSlugs: { type: [String], default: [], index: true },
    category: { type: String, enum: NEWS_CATEGORIES, default: 'General' },
    summary: { type: String, required: true, trim: true, maxlength: NEWS_LIMITS.summary },
    content: { type: String, required: true, maxlength: NEWS_LIMITS.content },
    author: { type: String, trim: true, maxlength: NEWS_LIMITS.author, default: 'BioinformaticLab Team' },
    images: {
        type: [imageSchema],
        default: [],
        validate: {
            validator: (arr) => arr.length <= NEWS_LIMITS.images,
            message: `A news post can have at most ${NEWS_LIMITS.images} images.`,
        },
    },
    video: { type: videoSchema, default: null },
    tags: { type: [String], default: [] },
    sourceUrl: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['published', 'draft'], default: 'published', index: true },
    publishedAt: { type: Date, default: null },
    readingMinutes: { type: Number, default: 1 },
    views: { type: Number, default: 0 },
    createdByRole: String,
    updatedByRole: String,
}, { timestamps: true });

newsSchema.index({ status: 1, publishedAt: -1 });
newsSchema.index({ status: 1, category: 1, publishedAt: -1 });
newsSchema.index({ 'video.publicId': 1 }, { sparse: true });

module.exports = mongoose.model('News', newsSchema);
