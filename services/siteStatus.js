const SiteSettings = require('../models/SiteSettings');

// The status is read on every public API request, so it is cached in memory
// for a short time. Any write through this module refreshes the cache at once.
const CACHE_TTL_MS = 15 * 1000;
let cache = { settings: null, loadedAt: 0 };

async function getSettings({ fresh = false } = {}) {
    const now = Date.now();
    if (!fresh && cache.settings && now - cache.loadedAt < CACHE_TTL_MS) {
        return cache.settings;
    }
    const settings = await SiteSettings.findOneAndUpdate(
        { key: 'site' },
        { $setOnInsert: { key: 'site' } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    cache = { settings, loadedAt: now };
    return settings;
}

function invalidate() {
    cache = { settings: null, loadedAt: 0 };
}

function isExpired(settings, now = Date.now()) {
    return Boolean(settings && settings.expiryDate && new Date(settings.expiryDate).getTime() <= now);
}

function daysLeft(settings, now = Date.now()) {
    if (!settings || !settings.expiryDate) return null;
    const ms = new Date(settings.expiryDate).getTime() - now;
    return ms <= 0 ? 0 : Math.ceil(ms / (24 * 60 * 60 * 1000));
}

// A summary that is safe to show to either admin role.
function publicSummary(settings) {
    const expired = isExpired(settings);
    return {
        siteName: settings.siteName,
        planName: settings.planName,
        expiryDate: settings.expiryDate,
        lastRenewedAt: settings.lastRenewedAt,
        status: expired ? 'expired' : 'active',
        daysLeft: daysLeft(settings),
        neverExpires: !settings.expiryDate,
    };
}

module.exports = { getSettings, invalidate, isExpired, daysLeft, publicSummary };
