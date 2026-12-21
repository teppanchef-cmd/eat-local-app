#!/usr/bin/env python3
"""Eat Local — standalone mobile web app server (Python stdlib only).

Serves the PWA, the email sign-up API, Google OAuth sign-in, and the
owner-only member CSV export. All secrets come from environment variables:
  GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, ADMIN_PASSWORD
Optional: PORT (default 8000), DATA_DIR (default ./data).
"""
import csv
import io
import json
import os
import re
import secrets
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(BASE, "static")
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(BASE, "data"))
MEMBERS_FILE = os.path.join(DATA_DIR, "members.jsonl")
COVERAGE_FILE = os.path.join(DATA_DIR, "coverage-requests.jsonl")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")
GOOGLE_REDIRECT_URI = os.environ.get("GOOGLE_REDIRECT_URI", "")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")

MIME = {".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "application/javascript",
        ".json": "application/json", ".webmanifest": "application/manifest+json",
        ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


_ZIPS = None


def _load_zips():
    global _ZIPS
    if _ZIPS is None:
        try:
            with open(os.path.join(BASE, "zips.json"), encoding="utf-8") as f:
                _ZIPS = json.load(f)
        except Exception:
            _ZIPS = {}
    return _ZIPS


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def load_members():
    members = []
    if os.path.exists(MEMBERS_FILE):
        with open(MEMBERS_FILE, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        members.append(json.loads(line))
                    except json.JSONDecodeError:
                        pass
    return members


def save_member(email, name, zip_code, source):
    """Dedupe by email (case-insensitive): update name/zip/source if blank, else append."""
    email = (email or "").strip().lower()
    if not EMAIL_RE.match(email):
        return None
    os.makedirs(DATA_DIR, exist_ok=True)
    members = load_members()
    for m in members:
        if m.get("email", "").lower() == email:
            if name and not m.get("name"):
                m["name"] = name
            if zip_code and not m.get("zip"):
                m["zip"] = zip_code
            _rewrite(members)
            return m
    rec = {"email": email, "name": (name or "").strip(), "zip": (zip_code or "").strip(),
           "source": source, "ts": now_iso()}
    with open(MEMBERS_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")
    return rec


def load_coverage():
    reqs = []
    if os.path.exists(COVERAGE_FILE):
        with open(COVERAGE_FILE, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        reqs.append(json.loads(line))
                    except json.JSONDecodeError:
                        pass
    return reqs


def save_coverage_request(zip_code, city, state, lat, lng):
    """Record an uncovered-ZIP scan request. One row per ZIP; repeat searches
    bump hits/last_seen instead of duplicating the queue entry."""
    zip_code = (zip_code or "").strip()
    if not re.fullmatch(r"\d{5}", zip_code):
        return None
    os.makedirs(DATA_DIR, exist_ok=True)
    reqs = load_coverage()
    for r in reqs:
        if r.get("zip") == zip_code:
            r["hits"] = int(r.get("hits", 1)) + 1
            r["last_seen"] = now_iso()
            tmp = COVERAGE_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                for x in reqs:
                    f.write(json.dumps(x) + "\n")
            os.replace(tmp, COVERAGE_FILE)
            return r
    rec = {"zip": zip_code, "city": (city or "").strip(), "state": (state or "").strip(),
           "lat": lat, "lng": lng, "first_seen": now_iso(), "last_seen": now_iso(),
           "hits": 1, "status": "queued"}
    with open(COVERAGE_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")
    return rec


def _rewrite(members):
    tmp = MEMBERS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        for m in members:
            f.write(json.dumps(m) + "\n")
    os.replace(tmp, MEMBERS_FILE)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json", headers=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code, obj, headers=None):
        self._send(code, json.dumps(obj), "application/json", headers)

    def _redirect(self, location, headers=None):
        h = {"Location": location}
        h.update(headers or {})
        self.send_response(302)
        for k, v in h.items():
            self.send_header(k, v)
        self.end_headers()

    # ---------- GET ----------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/config":
            return self._json(200, {"googleEnabled": bool(GOOGLE_CLIENT_ID)})
        if path == "/api/signup-status":
            return self._json(200, {"ok": True})
        if path == "/api/zip":
            zc = (qs.get("zip") or [""])[0].strip()
            zips = _load_zips()
            row = zips.get(zc)
            if not row:
                return self._json(404, {"found": False, "zip": zc})
            return self._json(200, {"found": True, "zip": zc, "lat": row[0], "lng": row[1],
                                    "city": row[2], "state": row[3]})
        if path == "/api/nearest-zip":
            try:
                lat = float((qs.get("lat") or [""])[0]); lng = float((qs.get("lng") or [""])[0])
            except Exception:
                return self._json(400, {"error": "lat/lng required"})
            best, bestd = None, 1e18
            for zc, row in _load_zips().items():
                dd = (row[0] - lat) ** 2 + (row[1] - lng) ** 2
                if dd < bestd:
                    bestd, best = dd, (zc, row)
            if not best:
                return self._json(404, {"found": False})
            zc, row = best
            return self._json(200, {"found": True, "zip": zc, "lat": row[0], "lng": row[1],
                                    "city": row[2], "state": row[3]})
        if path == "/auth/google":
            return self.google_start()
        if path == "/auth/google/callback":
            return self.google_callback(qs)
        if path == "/admin/members":
            return self.admin_members(qs)
        if path == "/admin/coverage":
            return self.admin_coverage(qs)
        if path in ("/", "/index.html"):
            return self.serve_file(os.path.join(STATIC, "index.html"))
        if path == "/deals.json":
            return self.serve_file(os.path.join(BASE, "deals.json"))
        # static files (no path traversal)
        safe = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if safe.startswith(STATIC) and os.path.isfile(safe):
            return self.serve_file(safe)
        return self._json(404, {"error": "not found"})

    def serve_file(self, filepath):
        if not os.path.isfile(filepath):
            return self._json(404, {"error": "not found"})
        ext = os.path.splitext(filepath)[1]
        with open(filepath, "rb") as f:
            body = f.read()
        # Code files (html/js/css/sw/manifest) must revalidate on every load so
        # deploys reach returning visitors immediately — a 1h edge cache on
        # app.js served the old version for an hour after the Dec 21 deploy.
        # Images keep the long cache; they change by filename.
        code_files = ("index.html", "app.js", "styles.css", "sw.js", "manifest.webmanifest")
        cache = "no-cache" if filepath.endswith(code_files) else "public, max-age=3600"
        self._send(200, body, MIME.get(ext, "application/octet-stream"), {"Cache-Control": cache})

    # ---------- POST ----------
    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/request-coverage":
            length = int(self.headers.get("Content-Length", 0) or 0)
            raw = self.rfile.read(length) if length else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception:
                return self._json(400, {"error": "bad request"})
            zc = (data.get("zip") or "").strip()
            # Resolve city/state/coords server-side from the ZIP DB — never
            # trust client-supplied place names for the research queue.
            row = _load_zips().get(zc)
            if not row:
                return self._json(404, {"error": "unknown zip"})
            rec = save_coverage_request(zc, row[2], row[3], row[0], row[1])
            return self._json(200, {"ok": True, "queued": True, "zip": zc,
                                    "city": row[2], "state": row[3],
                                    "message": f"Scanning {row[2]}, {row[3]} — this ZIP is in the research queue."})
        if parsed.path == "/api/signup":
            length = int(self.headers.get("Content-Length", 0) or 0)
            raw = self.rfile.read(length) if length else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception:
                return self._json(400, {"error": "bad request"})
            email = (data.get("email") or "").strip()
            if not EMAIL_RE.match(email):
                return self._json(400, {"error": "Please enter a valid email address."})
            rec = save_member(email, data.get("name", ""), data.get("zip", ""), "email")
            if not rec:
                return self._json(400, {"error": "Please enter a valid email address."})
            return self._json(200, {"ok": True, "message": "You're on the list!"})
        return self._json(404, {"error": "not found"})

    # ---------- Google OAuth 2.0 (authorization code flow) ----------
    def google_start(self):
        if not GOOGLE_CLIENT_ID:
            return self._redirect("/?google=unavailable")
        state = secrets.token_urlsafe(24)
        params = {
            "client_id": GOOGLE_CLIENT_ID,
            "redirect_uri": GOOGLE_REDIRECT_URI,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "online",
            "prompt": "select_account",
            "state": state,
        }
        url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode(params)
        cookie = f"oauth_state={state}; HttpOnly; Path=/; Max-Age=600; SameSite=Lax"
        self._redirect(url, {"Set-Cookie": cookie})

    def google_callback(self, qs):
        cookie_state = ""
        for part in (self.headers.get("Cookie") or "").split(";"):
            part = part.strip()
            if part.startswith("oauth_state="):
                cookie_state = part.split("=", 1)[1]
        state = (qs.get("state") or [""])[0]
        if not state or state != cookie_state:
            return self._redirect("/?google=error")
        code = (qs.get("code") or [""])[0]
        if not code:
            return self._redirect("/?google=error")
        try:
            token_body = urllib.parse.urlencode({
                "code": code,
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "redirect_uri": GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
            }).encode()
            req = urllib.request.Request("https://oauth2.googleapis.com/token", data=token_body,
                                         headers={"Content-Type": "application/x-www-form-urlencoded"})
            with urllib.request.urlopen(req, timeout=15) as r:
                token = json.loads(r.read().decode())
            access = token.get("access_token", "")
            req = urllib.request.Request("https://openidconnect.googleapis.com/v1/userinfo",
                                         headers={"Authorization": f"Bearer {access}"})
            with urllib.request.urlopen(req, timeout=15) as r:
                info = json.loads(r.read().decode())
        except Exception:
            return self._redirect("/?google=error")
        email = info.get("email", "")
        if not email or info.get("email_verified") is False:
            return self._redirect("/?google=error")
        save_member(email, info.get("name", ""), "", "google")
        self._redirect("/?google=success")

    # ---------- Owner export ----------
    def admin_members(self, qs):
        pw = (qs.get("password") or [""])[0]
        if not ADMIN_PASSWORD or not secrets.compare_digest(pw, ADMIN_PASSWORD):
            return self._json(403, {"error": "forbidden"})
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow(["email", "name", "zip", "source", "joined"])
        for m in load_members():
            w.writerow([m.get("email", ""), m.get("name", ""), m.get("zip", ""),
                        m.get("source", ""), m.get("ts", "")])
        self._send(200, out.getvalue(), "text/csv; charset=utf-8",
                   {"Content-Disposition": "attachment; filename=eat-local-members.csv"})

    def admin_coverage(self, qs):
        pw = (qs.get("password") or [""])[0]
        if not ADMIN_PASSWORD or not secrets.compare_digest(pw, ADMIN_PASSWORD):
            return self._json(403, {"error": "forbidden"})
        return self._json(200, {"queue": load_coverage()})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
