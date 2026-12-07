// Shared limits and lists for the news feature and admin panel.

const NEWS_CATEGORIES = [
    'Announcements',
    'Research',
    'Events & Workshops',
    'Courses',
    'Achievements',
    'Industry News',
    'General',
];

const NEWS_LIMITS = {
    title: 150,
    summary: 300,
    content: 30000,
    author: 60,
    slug: 80,
    tags: 8,
    tagLength: 30,
    images: 3,
    // Raw upload limit per image. The admin panel compresses images in the browser
    // first, and the server compresses again before anything reaches Cloudinary.
    imageBytes: 15 * 1024 * 1024,
    // One video per post (YouTube link or uploaded file). Uploads go straight
    // from the browser to Cloudinary; 100 MB is Cloudinary's free-plan limit.
    videoBytes: 100 * 1024 * 1024,
};

const ROLES = {
    SUPER_ADMIN: 'superadmin',
    ADMIN: 'admin',
};

module.exports = { NEWS_CATEGORIES, NEWS_LIMITS, ROLES };
