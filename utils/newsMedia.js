// The image shown on news cards: the first photo, or the video's thumbnail
// for posts that only have a video.
function coverOf(doc) {
    if (doc.images && doc.images[0]) return doc.images[0];
    if (doc.video && doc.video.thumbnail) return { url: doc.video.thumbnail, fromVideo: true };
    return null;
}

function videoKind(doc) {
    return doc.video && doc.video.kind ? doc.video.kind : null;
}

module.exports = { coverOf, videoKind };
