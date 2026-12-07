const express = require('express');
const SiteSettings = require('../../models/SiteSettings');
const AdminActivity = require('../../models/AdminActivity');
const News = require('../../models/News');
const { requireSuperAdmin } = require('../../middleware/adminAuth');
const siteStatus = require('../../services/siteStatus');
const { logActivity } = require('../../utils/activity');
const { ROLES } = require('../../config/constants');
const { coverOf, videoKind } = require('../../utils/newsMedia');

const router = express.Router();

// Adds calendar months; 31 Jan + 1 month gives 28/29 Feb, not 2-3 March.
function addMonths(date, months) {
    const d = new Date(date);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, lastDay));
    return d;
}

const fmt = (d) => (d ? new Date(d).toISOString() : 'never');

// GET /api/admin/overview: numbers for the dashboard (both roles)
router.get('/overview', async (req, res) => {
    const [settings, stats, recent] = await Promise.all([
        siteStatus.getSettings({ fresh: true }),
        News.aggregate([
            {
                $group: {
                    _id: null,
                    total: { $sum: 1 },
                    published: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } },
                    drafts: { $sum: { $cond: [{ $eq: ['$status', 'draft'] }, 1, 0] } },
                    views: { $sum: '$views' },
                },
            },
        ]),
        News.find().sort({ createdAt: -1 }).limit(5).select('title slug status views images video createdAt publishedAt category').lean(),
    ]);
    const s = stats[0] || { total: 0, published: 0, drafts: 0, views: 0 };
    res.json({
        stats: { total: s.total, published: s.published, drafts: s.drafts, views: s.views },
        recent: recent.map((n) => ({
            _id: n._id,
            title: n.title,
            slug: n.slug,
            status: n.status,
            views: n.views,
            category: n.category,
            cover: coverOf(n),
            videoKind: videoKind(n),
            createdAt: n.createdAt,
            publishedAt: n.publishedAt,
        })),
        site: siteStatus.publicSummary(settings),
    });
});

// GET /api/admin/settings: account details. The super admin also gets the
// renewal history and recent admin activity.
router.get('/settings', async (req, res) => {
    const settings = await siteStatus.getSettings({ fresh: true });
    const body = { site: siteStatus.publicSummary(settings) };
    if (req.admin.role === ROLES.SUPER_ADMIN) {
        body.renewals = [...(settings.renewals || [])].reverse().slice(0, 25);
        body.activity = await AdminActivity.find().sort({ createdAt: -1 }).limit(30).lean();
    }
    res.json(body);
});

// PUT /api/admin/settings/expiry (super admin only)
// body: { action: 'set' | 'extend' | 'clear' | 'expire_now', expiryDate?, months?, note? }
router.put('/settings/expiry', requireSuperAdmin, async (req, res) => {
    const { action, expiryDate, months } = req.body || {};
    const note = String((req.body && req.body.note) || '').trim().slice(0, 300);
    const current = await siteStatus.getSettings({ fresh: true });
    const previousExpiry = current.expiryDate || null;
    const now = new Date();
    let newExpiry;

    if (action === 'set') {
        const d = new Date(expiryDate);
        if (!expiryDate || Number.isNaN(d.getTime())) {
            return res.status(400).json({ message: 'Please choose a valid expiry date and time.' });
        }
        if (d.getFullYear() > now.getFullYear() + 20) {
            return res.status(400).json({ message: 'Expiry date is too far in the future.' });
        }
        newExpiry = d;
    } else if (action === 'extend') {
        const m = parseInt(months, 10);
        if (!Number.isInteger(m) || m < 1 || m > 60) {
            return res.status(400).json({ message: 'Choose between 1 and 60 months.' });
        }
        // Extending an expired plan starts from today, not from the old date.
        const base = previousExpiry && new Date(previousExpiry) > now ? new Date(previousExpiry) : now;
        newExpiry = addMonths(base, m);
    } else if (action === 'clear') {
        newExpiry = null;
    } else if (action === 'expire_now') {
        newExpiry = now;
    } else {
        return res.status(400).json({ message: 'Unknown action.' });
    }

    const update = {
        $set: { expiryDate: newExpiry },
        $push: { renewals: { $each: [{ action, previousExpiry, newExpiry, note, createdAt: now }], $slice: -50 } },
    };
    if ((action === 'set' || action === 'extend') && newExpiry > now) update.$set.lastRenewedAt = now;

    await SiteSettings.updateOne({ key: 'site' }, update);
    siteStatus.invalidate();
    const settings = await siteStatus.getSettings({ fresh: true });
    logActivity(req, req.admin.role, 'expiry_changed', `${action}: ${fmt(previousExpiry)} -> ${fmt(newExpiry)}${note ? ` (${note})` : ''}`);

    const summary = siteStatus.publicSummary(settings);
    const message = summary.status === 'expired'
        ? 'Website is now OFFLINE. Visitors will see the server-down page.'
        : summary.neverExpires
            ? 'Website is live with no expiry date.'
            : 'Website is live. Expiry date updated.';
    res.json({ message, site: summary, renewals: [...settings.renewals].reverse().slice(0, 25) });
});

// PUT /api/admin/settings/profile (super admin only): names shown in the client's panel
router.put('/settings/profile', requireSuperAdmin, async (req, res) => {
    const siteName = String((req.body && req.body.siteName) || '').trim().slice(0, 80);
    const planName = String((req.body && req.body.planName) || '').trim().slice(0, 80);
    if (!siteName || !planName) {
        return res.status(400).json({ message: 'Website name and plan name are both required.' });
    }
    await SiteSettings.updateOne({ key: 'site' }, { $set: { siteName, planName } });
    siteStatus.invalidate();
    const settings = await siteStatus.getSettings({ fresh: true });
    logActivity(req, req.admin.role, 'profile_updated', `${siteName} / ${planName}`);
    res.json({ message: 'Account details saved.', site: siteStatus.publicSummary(settings) });
});

module.exports = router;
