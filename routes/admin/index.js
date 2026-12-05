const express = require('express');
const { requireAdmin } = require('../../middleware/adminAuth');

const router = express.Router();

// Admin responses must never be cached by a browser or proxy.
router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

router.use('/auth', require('./auth'));
router.use('/news', requireAdmin, require('./news'));
router.use('/', requireAdmin, require('./settings'));

module.exports = router;
