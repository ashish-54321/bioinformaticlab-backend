const express = require('express');
const rateLimit = require('express-rate-limit');
const News = require('../models/News');
const { escapeRegex } = require('../utils/slugify');
const { NEWS_CATEGORIES } = require('../config/constants');
const { coverOf, videoKind } = require('../utils/newsMedia');

const router = express.Router();

const cardFields = 'title slug category summary images video publishedAt readingMinutes views author';

function toCard(doc) {
    return {
        _id: doc._id,
        title: doc.title,
        slug: doc.slug,
        category: doc.category,
        summary: doc.summary,
        cover: coverOf(doc),
        videoKind: videoKind(doc),
        publishedAt: doc.publishedAt,
        readingMinutes: doc.readingMinutes,
        views: doc.views,
        author: doc.author,
    };
}

function shortCache(res) {
    res.set('Cache-Control', 'public, max-age=30');
}

// GET /api/news?page=1&limit=9&category=Research&search=dna
router.get('/', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(24, Math.max(1, parseInt(req.query.limit, 10) || 9));
    const filter = { status: 'published' };
    if (NEWS_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
    const search = String(req.query.search || '').trim().slice(0, 80);
    if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        filter.$or = [{ title: rx }, { summary: rx }, { tags: rx }];
    }

    const [items, total, categories] = await Promise.all([
        News.find(filter).sort({ publishedAt: -1 }).skip((page - 1) * limit).limit(limit).select(cardFields).lean(),
        News.countDocuments(filter),
        News.aggregate([
            { $match: { status: 'published' } },
            { $group: { _id: '$category', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
        ]),
    ]);

    shortCache(res);
    res.json({
        items: items.map(toCard),
        page,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        categories: categories.map((c) => ({ name: c._id, count: c.count })),
    });
});

// GET /api/news/:slug
router.get('/:slug', async (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase().slice(0, 120);
    let news = await News.findOne({ slug, status: 'published' }).select('-previousSlugs -createdByRole -updatedByRole -__v').lean();

    if (!news) {
        // The slug may have been renamed: send the reader to the current URL.
        const moved = await News.findOne({ previousSlugs: slug, status: 'published' }).select('slug').lean();
        if (moved) return res.json({ redirect: moved.slug });
        return res.status(404).json({ message: 'News not found.' });
    }

    let related = await News.find({ status: 'published', category: news.category, _id: { $ne: news._id } })
        .sort({ publishedAt: -1 }).limit(3).select(cardFields).lean();
    if (related.length < 3) {
        const more = await News.find({
            status: 'published',
            _id: { $nin: [news._id, ...related.map((r) => r._id)] },
        }).sort({ publishedAt: -1 }).limit(3 - related.length).select(cardFields).lean();
        related = related.concat(more);
    }

    shortCache(res);
    res.json({ news, related: related.map(toCard) });
});

const viewLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });

// POST /api/news/:slug/view: the site calls this once per visitor session.
router.post('/:slug/view', viewLimiter, async (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase().slice(0, 120);
    await News.updateOne({ slug, status: 'published' }, { $inc: { views: 1 } });
    res.status(204).end();
});

module.exports = router;
