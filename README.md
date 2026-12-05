# BioinformaticLab API

Express 5 + MongoDB backend for bioinformaticlab.com: user auth, payments, news and the admin panel (news + website expiry).

## Deploy on Render

| Setting | Value |
| --- | --- |
| Runtime | Node (18.17 or newer) |
| Build command | `npm install` |
| Start command | `npm start` |
| Health check path | `/api/health` |

Set the environment variables listed in [`.env.example`](.env.example). These are required:

- `MONGO_URI`
- `JWT_SECRET`
- `CLOUD_NAME`, `API_KEY`, `API_SECRET` (Cloudinary)
- `SUPER_ADMIN_KEY`, `ADMIN_KEY`, `ADMIN_JWT_SECRET` (admin panel)

Render sets `PORT` itself.

## Local development

```bash
cp .env.example .env   # then fill in the values
npm install
npm run dev            # restarts on file changes
```

## Main routes

| Route | Purpose |
| --- | --- |
| `GET /` | Shows the API is working (also used by the keep-alive ping) |
| `GET /api/site/status` | Is the website active or expired (used by the frontend) |
| `GET /api/news`, `GET /api/news/:slug` | Published news, public |
| `/api/admin/*` | Admin panel; needs a bearer token from `POST /api/admin/auth/login` |
| `/api/auth/*` | Existing user signup, login, dashboard and payment proof |

When the expiry date set by the super admin has passed, `/api/auth/*` and `/api/news/*` answer `503 SITE_EXPIRED`. The client's admin key is refused, but the super admin key keeps working so the plan can be renewed.

## Keep-alive

On Render the server calls its own `/` every 11 minutes (`utils/keepAlive.js`), so the free instance does not go to sleep. It uses `RENDER_EXTERNAL_URL`, which Render sets, unless `KEEP_ALIVE_URL` is set. It is off when running locally.
