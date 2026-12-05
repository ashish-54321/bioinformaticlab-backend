const express = require('express');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { ROLES } = require('../../config/constants');
const { roleForKey, issueToken, configuredKeys, requireAdmin } = require('../../middleware/adminAuth');
const siteStatus = require('../../services/siteStatus');
const { logActivity } = require('../../utils/activity');

const router = express.Router();

// 10 wrong keys per 15 minutes per IP. Successful sign-ins do not count.
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Please try again after 15 minutes.' },
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

router.post('/login', loginLimiter, async (req, res) => {
    if (!configuredKeys().length) {
        return res.status(503).json({ message: 'Admin access is not configured on the server yet.' });
    }

    const role = roleForKey(req.body && req.body.key);
    if (!role) {
        await wait(500); // slows down guessing
        logActivity(req, 'unknown', 'login_failed', 'Wrong access key');
        return res.status(401).json({ code: 'INVALID_KEY', message: 'That access key is not valid.' });
    }

    if (role === ROLES.ADMIN) {
        const settings = await siteStatus.getSettings();
        if (siteStatus.isExpired(settings)) {
            logActivity(req, role, 'login_blocked', 'Plan expired');
            return res.status(403).json({
                code: 'SITE_EXPIRED',
                message: 'Your website plan has expired. Please contact your developer to renew it.',
                expiredOn: settings.expiryDate,
            });
        }
    }

    const token = issueToken(role);
    const { exp } = jwt.decode(token);
    logActivity(req, role, 'login', 'Signed in');
    return res.json({ token, role, expiresAt: new Date(exp * 1000).toISOString() });
});

router.get('/me', requireAdmin, async (req, res) => {
    const settings = await siteStatus.getSettings();
    res.json({
        role: req.admin.role,
        expiresAt: new Date(req.admin.exp * 1000).toISOString(),
        site: siteStatus.publicSummary(settings),
    });
});

module.exports = router;
