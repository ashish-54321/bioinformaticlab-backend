const express = require('express');
const mongoose = require('mongoose');
const News = require('../../models/News');
const { newsImages } = require('../../middleware/newsUpload');
const { validateNewsInput, parseImageOrder } = require('../../utils/newsInput');
const { uniqueSlug, slugify, escapeRegex } = require('../../utils/slugify');
const { uploadMany, deleteMany } = require('../../services/imageService');
const { logActivity } = require('../../utils/activity');
const { NEWS_LIMITS } = require('../../config/constants');

const router = express.Router();

const COVER_REQUIRED = 'Add at least one image before publishing. The first image is used as the cover.';

function badRequest(res, errors, message = 'Please fix the highlighted fields.') {
    return res.status(400).json({ message, errors });
}

async function findNews(id) {
    if (!mongoose.isValidObjectId(id)) return null;
    return News.findById(id);
}

// imageOrder is a JSON list such as ["existing:<publicId>", "new:0", "new:1"].
// It lets the editor keep, drop, reorder and add images in a single request.
// Returns { plan, newFiles } or { error }.
function planImages(order, existingImages, files) {
    const tokens = order || [
        ...existingImages.map((img) => `existing:${img.publicId}`),
        ...files.map((_, i) => `new:${i}`),
    ];
    if (tokens.length > NEWS_LIMITS.images) return { error: `You can use at most ${NEWS_LIMITS.images} images.` };

    const byId = new Map(existingImages.map((img) => [img.publicId, img]));
    const used = new Set();
    const newFiles = [];
    const plan = [];
    for (const token of tokens) {
        const sep = token.indexOf(':');
        const kind = token.slice(0, sep);
        const ref = token.slice(sep + 1);
        if (used.has(token)) return { error: 'The same image was listed twice.' };
        used.add(token);
        if (kind === 'existing' && byId.has(ref)) {
            plan.push({ existing: byId.get(ref) });
        } else if (kind === 'new' && /^\d+$/.test(ref) && files[Number(ref)]) {
            plan.push({ newIndex: newFiles.length });
            newFiles.push(files[Number(ref)]);
        } else {
            return { error: 'One of the images could not be found. Please reload the page and try again.' };
        }
    }
    return { plan, newFiles };
}

const listFields = 'title slug category status views images publishedAt createdAt updatedAt readingMinutes';

function toListItem(doc) {
    return {
        _id: doc._id,
        title: doc.title,
        slug: doc.slug,
        category: doc.category,
        status: doc.status,
        views: doc.views,
        cover: doc.images && doc.images[0] ? doc.images[0] : null,
        imageCount: (doc.images || []).length,
        publishedAt: doc.publishedAt,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
    };
}

// GET /api/admin/news?search=&status=&page=&limit=
router.get('/', async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const filter = {};
    if (req.query.status === 'published' || req.query.status === 'draft') filter.status = req.query.status;
    const search = String(req.query.search || '').trim().slice(0, 80);
    if (search) {
        const rx = new RegExp(escapeRegex(search), 'i');
        filter.$or = [{ title: rx }, { summary: rx }, { tags: rx }, { category: rx }];
    }

    const [items, total, counts] = await Promise.all([
        News.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select(listFields).lean(),
        News.countDocuments(filter),
        News.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    const countBy = Object.fromEntries(counts.map((c) => [c._id, c.n]));

    res.json({
        items: items.map(toListItem),
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        counts: {
            all: (countBy.published || 0) + (countBy.draft || 0),
            published: countBy.published || 0,
            draft: countBy.draft || 0,
        },
    });
});

router.get('/:id', async (req, res) => {
    const news = await findNews(req.params.id);
    if (!news) return res.status(404).json({ message: 'News post not found.' });
    res.json({ news });
});

router.post('/', newsImages, async (req, res) => {
    const { errors, data } = validateNewsInput(req.body);
    const files = req.files || [];
    const { plan, newFiles, error } = planImages(parseImageOrder(req.body.imageOrder), [], files);
    if (error) errors.images = error;
    else if (data.status === 'published' && plan.length === 0) errors.images = COVER_REQUIRED;
    if (Object.keys(errors).length) return badRequest(res, errors);

    const uploaded = await uploadMany(newFiles);
    const images = plan.map((p) => uploaded[p.newIndex]);

    try {
        let slug = await uniqueSlug(data.slug || data.title);
        const doc = {
            ...data,
            slug,
            images,
            publishedAt: data.status === 'published' ? new Date() : null,
            createdByRole: req.admin.role,
            updatedByRole: req.admin.role,
        };
        let news;
        try {
            news = await News.create(doc);
        } catch (err) {
            if (err.code !== 11000) throw err;
            // Another post took the same slug a moment ago: pick a fresh one.
            slug = await uniqueSlug(`${slug}-${Date.now().toString(36)}`);
            news = await News.create({ ...doc, slug });
        }
        logActivity(req, req.admin.role, 'news_created', news.title);
        return res.status(201).json({ message: data.status === 'published' ? 'News published.' : 'Draft saved.', news });
    } catch (err) {
        await deleteMany(images.map((i) => i.publicId));
        throw err;
    }
});

router.put('/:id', newsImages, async (req, res) => {
    const news = await findNews(req.params.id);
    if (!news) return res.status(404).json({ message: 'News post not found.' });

    const { errors, data } = validateNewsInput(req.body);
    const files = req.files || [];
    const { plan, newFiles, error } = planImages(parseImageOrder(req.body.imageOrder), news.images, files);
    if (error) errors.images = error;
    else if (data.status === 'published' && plan.length === 0) errors.images = COVER_REQUIRED;
    if (Object.keys(errors).length) return badRequest(res, errors);

    const uploaded = await uploadMany(newFiles);
    const images = plan.map((p) => (p.existing ? p.existing : uploaded[p.newIndex]));
    const keptIds = new Set(images.map((i) => i.publicId));
    const removedIds = news.images.map((i) => i.publicId).filter((id) => !keptIds.has(id));

    try {
        const requestedSlug = slugify(data.slug);
        if (requestedSlug && requestedSlug !== news.slug) {
            const newSlug = await uniqueSlug(requestedSlug, news._id);
            if (newSlug !== news.slug) {
                news.previousSlugs = [...new Set([...news.previousSlugs, news.slug])].filter((s) => s !== newSlug);
                news.slug = newSlug;
            }
        }

        news.title = data.title;
        news.category = data.category;
        news.summary = data.summary;
        news.content = data.content;
        news.author = data.author;
        news.sourceUrl = data.sourceUrl;
        news.tags = data.tags;
        news.readingMinutes = data.readingMinutes;
        news.images = images;
        news.status = data.status;
        if (data.status === 'published' && !news.publishedAt) news.publishedAt = new Date();
        news.updatedByRole = req.admin.role;
        await news.save();
    } catch (err) {
        await deleteMany(uploaded.map((i) => i.publicId));
        throw err;
    }

    await deleteMany(removedIds);
    logActivity(req, req.admin.role, 'news_updated', news.title);
    return res.json({ message: 'Changes saved.', news });
});

router.patch('/:id/status', async (req, res) => {
    const news = await findNews(req.params.id);
    if (!news) return res.status(404).json({ message: 'News post not found.' });
    const status = req.body && req.body.status === 'draft' ? 'draft' : 'published';
    if (status === 'published' && news.images.length === 0) {
        return badRequest(res, { images: COVER_REQUIRED }, COVER_REQUIRED);
    }
    news.status = status;
    if (status === 'published' && !news.publishedAt) news.publishedAt = new Date();
    news.updatedByRole = req.admin.role;
    await news.save();
    logActivity(req, req.admin.role, status === 'published' ? 'news_published' : 'news_unpublished', news.title);
    res.json({ message: status === 'published' ? 'News is now live on the website.' : 'News moved to drafts.', news: toListItem(news) });
});

router.delete('/:id', async (req, res) => {
    const news = await findNews(req.params.id);
    if (!news) return res.status(404).json({ message: 'News post not found.' });
    await news.deleteOne();
    await deleteMany(news.images.map((i) => i.publicId));
    logActivity(req, req.admin.role, 'news_deleted', news.title);
    res.json({ message: 'News deleted.' });
});

module.exports = router;
