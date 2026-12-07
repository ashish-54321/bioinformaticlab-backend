require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('./config/db');
const authRoutes = require('./routes/auth');
const newsRoutes = require('./routes/news');
const siteRoutes = require('./routes/site');
const adminRoutes = require('./routes/admin');
const siteGuard = require('./middleware/siteGuard');
const { configuredKeys } = require('./middleware/adminAuth');
const keepAlive = require('./utils/keepAlive');
const { startVideoCleanup } = require('./services/videoService');

const app = express();

// Render / Netlify sit behind one proxy: needed for correct client IPs in rate limiting.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Middleware
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// ALLOWED_ORIGINS (comma separated) restricts which websites may call the API.
// When it is not set, every origin is allowed, as before.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : {}));
app.use(express.json({ limit: '1mb' }));

// Connect DB
connectDB();

// Routes
// Root: shows the API is up. Also the target of the keep-alive ping, so it is
// never blocked by the website expiry.
app.get('/', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
        status: 'ok',
        message: 'BioinformaticLab API is working',
        uptimeSeconds: Math.round(process.uptime()),
        time: new Date().toISOString(),
    });
});
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/site', siteRoutes);
app.use('/api/admin', adminRoutes);
// Public routes go offline together with the website when the plan expires.
app.use('/api/auth', siteGuard, authRoutes);
app.use('/api/news', siteGuard, newsRoutes);

app.use((req, res) => {
    res.status(404).json({ message: 'Not found.' });
});

// Express 5 passes errors from async handlers here.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'Invalid request body.' });
    }
    if (err.name === 'ValidationError') {
        return res.status(400).json({ message: Object.values(err.errors)[0]?.message || 'Invalid data.' });
    }
    // Cloudinary errors carry http_code; they are reported as a failed upload
    // (502) so a Cloudinary 401 is never mistaken for an expired admin session.
    if (err.http_code) {
        console.error('Cloudinary error:', err.message);
        return res.status(502).json({ message: 'Image upload failed. Please try again in a moment.' });
    }
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status >= 400 && status < 600 ? status : 500).json({
        message: status < 500 ? err.message : 'Something went wrong on the server. Please try again.',
    });
});

const roles = configuredKeys().map((k) => k.role);
if (!roles.length) console.warn('Admin panel: SUPER_ADMIN_KEY / ADMIN_KEY are not set, admin login is disabled.');
else console.log(`Admin panel keys loaded for: ${roles.join(', ')}`);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    keepAlive();
    // removes videos uploaded in the editor but never saved in a news post
    startVideoCleanup();
});
