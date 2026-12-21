# Eat Local — mobile web app (deploy guide)

A self-contained package: a mobile-first installable web app (PWA) for Eat Local deals, with email sign-up and "Continue with Google" — every sign-up email is saved to **your** member list for marketing. No build step, no packages to install: the server is one Python file using only the standard library.

## What's inside

| File | What it is |
|---|---|
| `server.py` | The whole server: app pages + sign-up API + Google sign-in + member export |
| `static/` | The phone app itself (pages, styles, manifest, service worker, icons) |
| `deals.json` | The deal list the app shows (edit this file to add/change deals) |
| `data/members.jsonl` | Created automatically — one line per member sign-up (your marketing list) |
| `.env.example` | The settings the server needs (see below) |

## Step 1 — Put it on a host (Render is easiest)

1. Create a free account at render.com (sign in with Google is fine).
2. Put this `eat-local-app` folder in a GitHub repo (or use Render's "deploy from repo"), then in Render: **New → Web Service**, pick the repo.
3. Settings: Runtime **Python 3**, Build Command: *(leave empty)*, Start Command: `python3 server.py`.
4. Under **Environment**, add the variables from Step 2 and Step 3 below. Also add `DATA_DIR=/var/data` and attach a small **persistent disk** mounted at `/var/data` (Render free services wipe local files on restart — the disk keeps your member list safe; on the Starter plan this is a few dollars/month).
5. Deploy. Render gives you a URL like `https://eat-local-xxxx.onrender.com`. You can add your own domain later in Render's Settings → Custom Domains.

Any other host works the same way: run `python3 server.py` with the environment variables set, behind HTTPS.

## Step 2 — Turn on Google sign-in (one-time, ~10 minutes)

The "Continue with Google" button is already built — it just needs **your** Google OAuth client:

1. Go to **console.cloud.google.com** (sign in with your own Google account).
2. Create a project (name it "Eat Local").
3. **APIs & Services → OAuth consent screen**: choose **External**, app name "Eat Local", your email for support/developer contact. Save.
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
5. Under **Authorized redirect URIs**, add exactly:
   `https://YOUR-DOMAIN/auth/google/callback`
   (replace YOUR-DOMAIN with your Render URL or custom domain — it must match `GOOGLE_REDIRECT_URI` exactly).
6. Copy the **Client ID** and **Client secret** into your host's environment variables:
   - `GOOGLE_CLIENT_ID=...`
   - `GOOGLE_CLIENT_SECRET=...`
   - `GOOGLE_REDIRECT_URI=https://YOUR-DOMAIN/auth/google/callback`
7. Restart/redeploy the service. The button now works: customers tap it, pick their Google account, and their verified email + name land in your member list automatically.

Until these are set, the button simply shows "Google sign-in coming soon" and email sign-up still works — nothing breaks.

## Step 3 — Set your owner password

Add environment variable `ADMIN_PASSWORD=` *(a password you choose)*.

## Step 4 — Download your email list (marketing)

Open in a browser (or click the link and save the file):

```
https://YOUR-DOMAIN/admin/members?password=YOUR_ADMIN_PASSWORD
```

You get a CSV download: `email, name, zip, source, joined` — ready to import into any email marketing tool. Without the correct password, the list is refused (403) and never shown publicly.

## How sign-ups are saved

- **Email form:** email (required, format-checked), name and home ZIP (optional). Saved with source `email`.
- **Google:** after Google confirms the person's verified email, it's saved with their Google name, source `google`.
- Same email signing up twice is **updated, not duplicated**.
- Stored in `$DATA_DIR/members.jsonl` (default `./data/members.jsonl`).

## How customers install it on their phones

- **iPhone:** open the site in Safari → **Share** → **Add to Home Screen**. It installs as "Eat Local" with its own icon, full-screen, no browser bars.
- **Android:** open in Chrome → menu → **Install app** (or the install prompt that appears). Same full-screen app experience.

## Updating deals

Edit `deals.json` and redeploy (or just replace the file on the host). Each deal: business, offer title, price, description, address, hours, and the source it was checked from. Local deals have `lat`/`lng` (city-center is fine) so the app can show distance from the ZIP a customer types. Only add deals you've verified — the app shows the source on every card.

## Run it locally (for testing)

```
cd eat-local-app
PORT=8000 python3 server.py
# open http://localhost:8000
```
