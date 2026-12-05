const siteStatus = require('../services/siteStatus');

// Blocks the public API once the website plan has expired. If the status
// cannot be read (e.g. a database hiccup) the request is let through, so a
// temporary fault never takes a paid-up website offline.
async function siteGuard(req, res, next) {
    try {
        const settings = await siteStatus.getSettings();
        if (siteStatus.isExpired(settings)) {
            res.set('Cache-Control', 'no-store');
            return res.status(503).json({
                code: 'SITE_EXPIRED',
                message: 'This website is temporarily unavailable.',
            });
        }
    } catch (err) {
        console.error('siteGuard: could not read site status:', err.message);
    }
    return next();
}

module.exports = siteGuard;
