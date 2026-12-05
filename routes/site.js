const express = require('express');
const siteStatus = require('../services/siteStatus');

const router = express.Router();

const MAX_RECHECK_MS = 10 * 60 * 1000;

// GET /api/site/status
// Tells the website whether to show itself or the server-down page. The exact
// expiry date is not exposed to visitors; instead the site is told when to ask
// again, which is never later than the moment the plan expires.
router.get('/status', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const settings = await siteStatus.getSettings();
    const expired = siteStatus.isExpired(settings);
    let checkAgainInMs = MAX_RECHECK_MS;
    if (!expired && settings.expiryDate) {
        const untilExpiry = new Date(settings.expiryDate).getTime() - Date.now();
        checkAgainInMs = Math.max(1000, Math.min(MAX_RECHECK_MS, untilExpiry));
    }
    res.json({ status: expired ? 'expired' : 'active', checkAgainInMs, serverTime: new Date().toISOString() });
});

module.exports = router;
