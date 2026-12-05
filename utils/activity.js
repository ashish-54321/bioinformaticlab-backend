const AdminActivity = require('../models/AdminActivity');

// Fire-and-forget: an audit write must never fail or slow down the request.
function logActivity(req, role, action, detail = '') {
    AdminActivity.create({
        role,
        action,
        detail: String(detail).slice(0, 200),
        ip: (req.ip || '').replace(/^::ffff:/, ''),
    }).catch((err) => console.error('activity log failed:', err.message));
}

module.exports = { logActivity };
