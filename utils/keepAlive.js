const axios = require("axios");

// Render's free plan puts a service to sleep after 15 minutes without traffic,
// and the next visitor then waits ~50 s. Pinging our own "/" every 11 minutes
// keeps it awake.
const INTERVAL_MS = 11 * 60 * 1000; // 11 minutes
const DEFAULT_URL = "https://bioinformaticlab-backend.onrender.com";

// KEEP_ALIVE_URL overrides the address. On Render, RENDER_EXTERNAL_URL (set by
// Render itself) is used. Off when running locally.
function pingUrl() {
    const base = process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || (process.env.RENDER ? DEFAULT_URL : "");
    return base ? `${base.replace(/\/+$/, "")}/` : null;
}

function keepAlive() {
    const url = pingUrl();
    if (!url) {
        console.log("Keep-alive: off (not running on Render and KEEP_ALIVE_URL is not set)");
        return null;
    }

    const timer = setInterval(async () => {
        try {
            await axios.get(url, { timeout: 30 * 1000 });
            console.log("Ping success");
        } catch (err) {
            console.error("Ping failed:", err.message);
        }
    }, INTERVAL_MS);

    console.log(`Keep-alive: pinging ${url} every 11 minutes`);
    return timer;
}

module.exports = keepAlive;
