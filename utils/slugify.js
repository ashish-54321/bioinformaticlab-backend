const News = require('../models/News');
const { NEWS_LIMITS } = require('../config/constants');

function slugify(input) {
    return String(input || '')
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, NEWS_LIMITS.slug)
        .replace(/-+$/g, '');
}

function escapeRegex(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Returns a slug that no other news post uses, now or in its slug history.
// Titles with no Latin letters (e.g. Hindi only) get a dated fallback slug.
async function uniqueSlug(source, excludeId) {
    let base = slugify(source);
    if (!base) {
        base = `news-${new Date().toISOString().slice(0, 10)}`;
    }

    const pattern = new RegExp(`^${escapeRegex(base)}(-\\d+)?$`);
    const filter = { $or: [{ slug: pattern }, { previousSlugs: pattern }] };
    if (excludeId) filter._id = { $ne: excludeId };

    const taken = new Set();
    const docs = await News.find(filter).select('slug previousSlugs').lean();
    for (const doc of docs) {
        taken.add(doc.slug);
        (doc.previousSlugs || []).forEach((s) => taken.add(s));
    }

    if (!taken.has(base)) return base;
    for (let i = 2; i < 1000; i += 1) {
        const candidate = `${base}-${i}`;
        if (!taken.has(candidate)) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
}

module.exports = { slugify, uniqueSlug, escapeRegex };
