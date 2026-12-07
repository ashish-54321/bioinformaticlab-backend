const axios = require('axios');
const cloudinary = require('../utils/cloudinary');
const News = require('../models/News');
const { NEWS_LIMITS } = require('../config/constants');

// Uploaded videos live in their own folder. Until a news post that uses a
// video is saved, the video carries PENDING_TAG; the cleanup below deletes
// pending videos nobody saved (e.g. the editor tab was closed).
const VIDEO_FOLDER = (process.env.CLOUDINARY_NEWS_VIDEO_FOLDER || 'bioinformaticlab/news-videos').replace(/\/+$/, '');
const PENDING_TAG = 'bil_pending_video';
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Cloudinary builds this compressed copy in the background right after the
// upload: at most 1280 px on the long side, H.264/AAC MP4 (plays everywhere).
const DELIVERY_TRANSFORMATION = 'c_limit,h_1280,w_1280,q_auto,vc_h264,ac_aac';
const EAGER = `${DELIVERY_TRANSFORMATION}/mp4`;

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const PUBLIC_ID = /^[A-Za-z0-9/_-]{1,200}$/;

function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

// --------------------------------------------------------------- YouTube

// Accepts watch, youtu.be, shorts, embed, live and mobile links, or a bare id.
function parseYouTubeId(input) {
    const raw = String(input || '').trim();
    if (YT_ID.test(raw)) return raw;
    let url;
    try {
        url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
        return null;
    }
    const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') {
        id = url.pathname.split('/')[1];
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        if (url.pathname === '/watch') id = url.searchParams.get('v');
        else {
            const m = url.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
            if (m) id = m[2];
        }
    }
    return id && YT_ID.test(id) ? id : null;
}

function youTubeThumbnail(id) {
    return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

// hqdefault always exists but is 4:3 with black bars; most videos also have a
// sharp 16:9 maxresdefault (1280x720), which looks better on news cards.
async function bestYouTubeThumbnail(id) {
    const maxres = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
    try {
        const res = await axios.head(maxres, { timeout: 5000, validateStatus: () => true });
        if (res.status === 200) return maxres;
    } catch {
        /* fall back below */
    }
    return youTubeThumbnail(id);
}

// Asks YouTube whether the video exists and may be embedded. If YouTube cannot
// be reached, the link is accepted (unverified) rather than blocking the editor.
async function youTubeInfo(id) {
    try {
        const { data } = await axios.get('https://www.youtube.com/oembed', {
            params: { url: `https://www.youtube.com/watch?v=${id}`, format: 'json' },
            timeout: 8000,
        });
        return { ok: true, title: String(data.title || '').slice(0, 200), author: String(data.author_name || '').slice(0, 100) };
    } catch (err) {
        const status = err.response && err.response.status;
        if (status === 400 || status === 404) {
            return { ok: false, message: 'This YouTube video does not exist. Please check the link.' };
        }
        if (status === 401 || status === 403) {
            return { ok: false, message: 'This YouTube video is private or its owner does not allow it to be shown on other websites.' };
        }
        return { ok: true, unverified: true, title: '', author: '' };
    }
}

// --------------------------------------------------------------- Uploads

function cloudConfig() {
    const c = cloudinary.config();
    return { cloudName: c.cloud_name, apiKey: c.api_key, apiSecret: c.api_secret };
}

// Signed parameters that let the admin's browser upload ONE video straight to
// our Cloudinary folder (valid for 1 hour). The file never touches our server.
function signVideoUpload() {
    const { cloudName, apiKey, apiSecret } = cloudConfig();
    const params = {
        eager: EAGER,
        eager_async: 'true',
        folder: VIDEO_FOLDER,
        tags: PENDING_TAG,
        timestamp: String(Math.round(Date.now() / 1000)),
    };
    const signature = cloudinary.utils.api_sign_request(params, apiSecret);
    return {
        uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`,
        params: { ...params, api_key: apiKey, signature },
        maxBytes: NEWS_LIMITS.videoBytes,
    };
}

function isOurVideoId(publicId) {
    return typeof publicId === 'string' && PUBLIC_ID.test(publicId) && publicId.startsWith(`${VIDEO_FOLDER}/`) && !publicId.includes('..');
}

async function fetchVideo(publicId) {
    try {
        return await cloudinary.api.resource(publicId, { resource_type: 'video' });
    } catch (err) {
        const code = (err.error && err.error.http_code) || err.http_code;
        if (code === 404) return null;
        throw err;
    }
}

function deliveryUrls(resource, duration) {
    const { cloudName } = cloudConfig();
    const base = `https://res.cloudinary.com/${cloudName}/video/upload`;
    const offset = duration && duration < 2 ? 0 : 1; // poster frame
    return {
        url: `${base}/${DELIVERY_TRANSFORMATION}/v${resource.version}/${resource.public_id}.mp4`,
        originalUrl: resource.secure_url,
        thumbnail: `${base}/so_${offset},c_limit,w_1280,h_1280,q_auto/v${resource.version}/${resource.public_id}.jpg`,
    };
}

async function deleteVideo(publicId) {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: 'video', invalidate: true });
    } catch (err) {
        console.error('video delete failed:', publicId, err.message || err);
    }
}

async function markVideoSaved(publicId) {
    try {
        await cloudinary.uploader.remove_tag(PENDING_TAG, [publicId], { resource_type: 'video' });
    } catch (err) {
        // harmless: the cleanup never deletes a video that a news post uses
        console.error('could not clear pending tag:', publicId, err.message || err);
    }
}

// --------------------------------------------------------------- Editor input

// input: undefined (keep current video), { kind: 'none' },
//        { kind: 'youtube', id | url }, { kind: 'upload', publicId, duration }
// Returns { video } or { error }. video === undefined means "keep as is".
async function resolveVideoInput(input, existing) {
    if (input === undefined) return { video: undefined };
    if (!input || input.kind === 'none') return { video: null };

    if (input.kind === 'youtube') {
        const id = parseYouTubeId(input.id || input.url);
        if (!id) return { error: 'That is not a valid YouTube link.' };
        if (existing && existing.kind === 'youtube' && existing.youtubeId === id) return { video: existing };
        const info = await youTubeInfo(id);
        if (!info.ok) return { error: info.message };
        return { video: { kind: 'youtube', youtubeId: id, title: info.title, thumbnail: await bestYouTubeThumbnail(id) } };
    }

    if (input.kind === 'upload') {
        const { publicId } = input;
        if (existing && existing.kind === 'upload' && existing.publicId === publicId) return { video: existing };
        if (!isOurVideoId(publicId)) return { error: 'The uploaded video could not be found. Please upload it again.' };
        const resource = await fetchVideo(publicId);
        if (!resource) return { error: 'The uploaded video could not be found. Please upload it again.' };
        if (resource.bytes > NEWS_LIMITS.videoBytes) {
            await deleteVideo(publicId);
            return { error: 'The video is larger than 100 MB.' };
        }
        const duration = Number(input.duration);
        const safeDuration = Number.isFinite(duration) && duration > 0 && duration < 24 * 3600 ? Math.round(duration * 10) / 10 : null;
        return {
            video: {
                kind: 'upload',
                publicId,
                ...deliveryUrls(resource, safeDuration),
                width: resource.width,
                height: resource.height,
                bytes: resource.bytes,
                duration: safeDuration,
                title: '',
            },
        };
    }

    return { error: 'Unknown video type.' };
}

// Deletes an uploaded video the editor no longer wants (removed before saving).
// Only pending videos in our folder that no news post uses can be deleted.
async function discardPendingVideo(publicId) {
    if (!isOurVideoId(publicId)) throw httpError(400, 'Invalid video.');
    const resource = await fetchVideo(publicId);
    if (!resource) return false;
    if (!(resource.tags || []).includes(PENDING_TAG)) return false;
    if (await News.exists({ 'video.publicId': publicId })) return false;
    await deleteVideo(publicId);
    return true;
}

// Deletes pending uploads older than maxAgeMs that no news post uses. Videos a
// post does use only lose their pending tag (in case clearing it failed).
async function cleanupPendingVideos({ maxAgeMs = PENDING_MAX_AGE_MS } = {}) {
    const cutoff = Date.now() - maxAgeMs;
    let cursor;
    let deleted = 0;
    let kept = 0;
    do {
        const page = await cloudinary.api.resources({
            resource_type: 'video',
            type: 'upload',
            prefix: `${VIDEO_FOLDER}/`,
            tags: true,
            max_results: 100,
            next_cursor: cursor,
        });
        for (const r of page.resources || []) {
            if (!(r.tags || []).includes(PENDING_TAG)) continue;
            if (new Date(r.created_at).getTime() > cutoff) continue;
            if (await News.exists({ 'video.publicId': r.public_id })) {
                await markVideoSaved(r.public_id);
                kept += 1;
            } else {
                await deleteVideo(r.public_id);
                deleted += 1;
            }
        }
        cursor = page.next_cursor;
    } while (cursor);
    return { deleted, kept };
}

function startVideoCleanup() {
    const run = () => cleanupPendingVideos()
        .then(({ deleted, kept }) => { if (deleted || kept) console.log(`Video cleanup: deleted ${deleted} unused upload(s), kept ${kept}`); })
        .catch((err) => console.error('Video cleanup failed:', err.message || err));
    setTimeout(run, 2 * 60 * 1000);
    setInterval(run, 6 * 60 * 60 * 1000);
}

module.exports = {
    VIDEO_FOLDER,
    PENDING_TAG,
    parseYouTubeId,
    youTubeInfo,
    youTubeThumbnail,
    bestYouTubeThumbnail,
    signVideoUpload,
    resolveVideoInput,
    deleteVideo,
    markVideoSaved,
    discardPendingVideo,
    cleanupPendingVideos,
    startVideoCleanup,
};
