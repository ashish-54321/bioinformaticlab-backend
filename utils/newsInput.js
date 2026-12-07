const { NEWS_CATEGORIES, NEWS_LIMITS } = require('../config/constants');

const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

function parseTags(raw) {
    let list = [];
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'string' && raw.trim().startsWith('[')) {
        try { list = JSON.parse(raw); } catch { list = []; }
    } else if (typeof raw === 'string') list = raw.split(',');

    const seen = new Set();
    const tags = [];
    for (const t of list) {
        const tag = str(t).trim().replace(/\s+/g, ' ').slice(0, NEWS_LIMITS.tagLength);
        const key = tag.toLowerCase();
        if (tag && !seen.has(key)) {
            seen.add(key);
            tags.push(tag);
        }
    }
    return tags.slice(0, NEWS_LIMITS.tags);
}

function parseImageOrder(raw) {
    if (!raw) return null;
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list.map(str) : null;
    } catch {
        return null;
    }
}

// The editor sends the video as a JSON string. Field missing = keep the
// current video; unreadable = an error object the route reports.
function parseVideoInput(raw) {
    if (raw === undefined) return undefined;
    if (raw === '' || raw === 'null') return { kind: 'none' };
    try {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object') return { kind: 'invalid' };
        return {
            kind: str(v.kind),
            id: v.id === undefined ? undefined : str(v.id).slice(0, 300),
            url: v.url === undefined ? undefined : str(v.url).slice(0, 300),
            publicId: v.publicId === undefined ? undefined : str(v.publicId).slice(0, 220),
            duration: v.duration,
        };
    } catch {
        return { kind: 'invalid' };
    }
}

function isHttpUrl(value) {
    try {
        const u = new URL(value);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
}

function readingMinutes(text) {
    const words = str(text).trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 200));
}

// Validates the text fields of a create/update request.
// Returns { errors, data } where errors maps a field name to a message.
function validateNewsInput(body) {
    const errors = {};
    const data = {
        title: str(body.title).trim().replace(/\s+/g, ' '),
        slug: str(body.slug).trim(),
        category: str(body.category).trim() || 'General',
        summary: str(body.summary).trim(),
        content: str(body.content).replace(/\r\n/g, '\n').trim(),
        author: str(body.author).trim().replace(/\s+/g, ' ') || 'BioinformaticLab Team',
        sourceUrl: str(body.sourceUrl).trim(),
        status: str(body.status).trim() === 'draft' ? 'draft' : 'published',
        tags: parseTags(body.tags),
    };

    if (data.title.length < 5) errors.title = 'Title must be at least 5 characters.';
    else if (data.title.length > NEWS_LIMITS.title) errors.title = `Title can be at most ${NEWS_LIMITS.title} characters.`;

    if (data.summary.length < 20) errors.summary = 'Summary must be at least 20 characters.';
    else if (data.summary.length > NEWS_LIMITS.summary) errors.summary = `Summary can be at most ${NEWS_LIMITS.summary} characters.`;

    if (data.content.length < 50) errors.content = 'Article content must be at least 50 characters.';
    else if (data.content.length > NEWS_LIMITS.content) errors.content = `Article content can be at most ${NEWS_LIMITS.content} characters.`;

    if (!NEWS_CATEGORIES.includes(data.category)) errors.category = 'Please choose a valid category.';
    if (data.author.length > NEWS_LIMITS.author) errors.author = `Author name can be at most ${NEWS_LIMITS.author} characters.`;
    if (data.slug.length > NEWS_LIMITS.slug + 20) errors.slug = 'URL is too long.';
    if (data.sourceUrl && !isHttpUrl(data.sourceUrl)) errors.sourceUrl = 'Source link must start with http:// or https://';

    data.readingMinutes = readingMinutes(data.content);
    return { errors, data };
}

module.exports = { validateNewsInput, parseImageOrder, parseVideoInput, readingMinutes };
