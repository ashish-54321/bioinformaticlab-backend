const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { ROLES } = require('../config/constants');
const siteStatus = require('../services/siteStatus');

const TOKEN_TTL = '12h';
const MIN_KEY_LENGTH = 16;

function jwtSecret() {
    return process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET;
}

function sha256(value) {
    return crypto.createHash('sha256').update(String(value)).digest();
}

// Keys come from the environment so they can be rotated on the host without a
// code change. A key shorter than MIN_KEY_LENGTH is treated as not configured.
function configuredKeys() {
    const keys = [];
    const superKey = process.env.SUPER_ADMIN_KEY || '';
    const adminKey = process.env.ADMIN_KEY || '';
    if (superKey.length >= MIN_KEY_LENGTH) keys.push({ role: ROLES.SUPER_ADMIN, key: superKey });
    // The two keys must differ, otherwise the client's key would also be the super admin key.
    if (adminKey.length >= MIN_KEY_LENGTH && adminKey !== superKey) keys.push({ role: ROLES.ADMIN, key: adminKey });
    return keys;
}

// Short fingerprint of the key a token was issued for. Changing a key on the
// server makes every token issued for the old key invalid.
function keyFingerprint(role) {
    const entry = configuredKeys().find((k) => k.role === role);
    return entry ? sha256(entry.key).toString('hex').slice(0, 16) : null;
}

// Constant-time comparison against every configured key.
function roleForKey(candidate) {
    if (typeof candidate !== 'string' || !candidate) return null;
    const candidateHash = sha256(candidate.trim());
    let match = null;
    for (const { role, key } of configuredKeys()) {
        if (crypto.timingSafeEqual(candidateHash, sha256(key))) match = role;
    }
    return match;
}

function issueToken(role) {
    return jwt.sign({ role, kid: keyFingerprint(role) }, jwtSecret(), {
        expiresIn: TOKEN_TTL,
        subject: 'admin-panel',
    });
}

async function requireAdmin(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
        return res.status(401).json({ code: 'NO_TOKEN', message: 'Please sign in to continue.' });
    }

    let payload;
    try {
        payload = jwt.verify(token, jwtSecret(), { subject: 'admin-panel' });
    } catch {
        return res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Your session has expired. Please sign in again.' });
    }

    const validRole = Object.values(ROLES).includes(payload.role);
    if (!validRole || !payload.kid || payload.kid !== keyFingerprint(payload.role)) {
        return res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Your access key was changed. Please sign in again.' });
    }

    // The client's admin is locked out together with the website once the plan
    // expires; only the super admin can still get in to renew it.
    if (payload.role === ROLES.ADMIN) {
        try {
            const settings = await siteStatus.getSettings();
            if (siteStatus.isExpired(settings)) {
                return res.status(503).json({
                    code: 'SITE_EXPIRED',
                    message: 'Your website plan has expired. Please contact your developer to renew it.',
                });
            }
        } catch (err) {
            return next(err);
        }
    }

    req.admin = { role: payload.role, exp: payload.exp };
    return next();
}

function requireSuperAdmin(req, res, next) {
    if (!req.admin || req.admin.role !== ROLES.SUPER_ADMIN) {
        return res.status(403).json({ code: 'FORBIDDEN', message: 'Only the super admin can do this.' });
    }
    return next();
}

module.exports = { requireAdmin, requireSuperAdmin, roleForKey, issueToken, configuredKeys, MIN_KEY_LENGTH };
