const mongoose = require('mongoose');

// Lightweight audit trail of admin-panel actions, kept for 180 days.
const adminActivitySchema = new mongoose.Schema({
    role: { type: String, required: true },
    action: { type: String, required: true },
    detail: { type: String, default: '' },
    ip: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 180 },
});

adminActivitySchema.index({ createdAt: -1 });

module.exports = mongoose.model('AdminActivity', adminActivitySchema);
