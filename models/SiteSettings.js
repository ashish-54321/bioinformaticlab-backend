const mongoose = require('mongoose');

// One record of every change the super admin makes to the expiry date.
const renewalSchema = new mongoose.Schema({
    action: { type: String, enum: ['set', 'extend', 'clear', 'expire_now'], required: true },
    previousExpiry: { type: Date, default: null },
    newExpiry: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    createdAt: { type: Date, default: Date.now },
}, { _id: false });

// Singleton document (key: 'site') that holds the subscription state of the website.
const siteSettingsSchema = new mongoose.Schema({
    key: { type: String, default: 'site', unique: true },
    siteName: { type: String, trim: true, maxlength: 80, default: 'BioinformaticLab' },
    planName: { type: String, trim: true, maxlength: 80, default: 'Website Hosting & Maintenance' },
    // null means the website never expires.
    expiryDate: { type: Date, default: null },
    lastRenewedAt: { type: Date, default: null },
    renewals: { type: [renewalSchema], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('SiteSettings', siteSettingsSchema);
