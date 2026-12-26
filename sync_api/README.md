# Apex sync server

Optional. On the same Wi-Fi the phone and PC connect directly. Run this server to sync from anywhere.

It is a FastAPI service for pairing the Apex desktop app with the Android app and the web app, syncing daily routines, wake/sleep timers, objectives, tasks, notes, focus state, close reasons, distraction events, and mobile wellbeing usage.

## Web app

`GET /web` serves `web_app.html` — a single-page browser version of Apex with tasks, notes, activity and focus. It pairs as its own device (`device_type: "web"`); the desktop's **Settings > Phone > Open web app** button mints a one-shot code and opens `/web#pair=CODE` so the browser signs itself in. The token lives in `localStorage`. The page is served with `Cache-Control: no-store`, so redeploys are instant.

## Endpoints

- `GET /health`
- `GET /web` — the browser app (no auth; the page itself pairs)
- `GET /me` — device info for the calling token
- `GET /devices` / `DELETE /devices/{id}` — list / revoke pairings (admin or any device token)
- `GET /focus` / `PUT /focus` — live focus-block state; desktop publishes (Zen + productive timers), the phone polls it to run its distraction blocker; auto-expires past `ends_at`
- `POST /pairing-codes` with `Authorization: Bearer <APEX_SYNC_ADMIN_TOKEN>` (rate-limited)
- `GET /pairing-codes/{code}/qr.png`
- `POST /pair` (rate-limited)
- `GET /bootstrap`
- `GET /sync/pull?since=...`
- `POST /sync/push`
- `GET /routine/today`
- `PUT /routine/today`
- `GET /objectives`
- `POST /objectives`
- `PATCH /objectives/{objective_id}`
- `GET /tasks`
- `POST /tasks`
- `DELETE /tasks/{task_id}`
- `GET /notes`
- `POST /notes`
- `DELETE /notes/{note_id}`
- `POST /events`
- `POST /wellbeing`
- `POST /close-reasons`
- `GET /reminders/due`

All non-pairing endpoints except `/health`, `/pair`, and the QR image require `Authorization: Bearer <device token>`.

## Mobile wellbeing sync

The phone (`POST /wellbeing`) reports each day's *running* foreground total per
app, not deltas. The server therefore **upserts idempotently** per
`(device, date, package_name)` - a re-sync replaces the prior row rather than
accumulating. Rows carry an `updated_at` so `GET /sync/pull?since=<iso>` can
fetch only what changed. `/sync/pull` returns wellbeing across **all** devices
(not scoped to the caller): the desktop is a different device pulling the
phone's data into its `activity_sessions(source='mobile')` table.

## Environment

```bash
APEX_SYNC_ADMIN_TOKEN=change-this-long-random-token
APEX_SYNC_PUBLIC_BASE=https://apex.example.com
APEX_SYNC_DB=/data/apex_sync.sqlite
APEX_SYNC_PORT=8787
APEX_SYNC_PAIRING_TTL_MINUTES=15
APEX_SYNC_CORS_ORIGINS=
# User's wall-clock timezone — the server runs UTC, but reminder windows
# ("wake at 07:00") are local times. Defaults to Asia/Kolkata.
APEX_SYNC_TZ=Asia/Kolkata
```

## Local Run

```bash
cd sync_api
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
set APEX_SYNC_ADMIN_TOKEN=change-this
set APEX_SYNC_PUBLIC_BASE=http://localhost:8787
uvicorn apex_sync_api:app --host 0.0.0.0 --port 8787
```

Create a pairing code:

```bash
curl -X POST http://localhost:8787/pairing-codes -H "Authorization: Bearer change-this"
```

The response includes a six digit code, a JSON QR payload, and a QR PNG URL. The mobile app scans the QR payload or submits the code to `POST /pair`.

## Deploy to a server

`deploy/oracle/` sets up a small Ubuntu server (1 GB of memory is enough) with Docker and Caddy, which gets the HTTPS certificate. Point a domain at the server and open ports 80 and 443 in the provider's firewall first.

```bash
ssh ubuntu@<host> mkdir -p /tmp/apex-deploy
scp -r sync_api deploy/oracle/* ubuntu@<host>:/tmp/apex-deploy/
ssh ubuntu@<host> 'bash /tmp/apex-deploy/setup.sh apex.example.com'
curl https://apex.example.com/health
```

The first run creates `/opt/apex/.env` with a random admin token. Enter that token and the address in **Settings > Phone** on the PC. To update, copy the files again and run `setup.sh` without a domain. The database and `.env` are kept.

## Pterodactyl Docker

1. Create a new Python or custom Docker server.
2. Mount a persistent volume to `/data`.
3. Set the startup command to:

```bash
uvicorn apex_sync_api:app --host 0.0.0.0 --port ${SERVER_PORT:-8787}
```

4. Set variables:

```bash
APEX_SYNC_ADMIN_TOKEN=<long random value>
APEX_SYNC_PUBLIC_BASE=https://apex.example.com
APEX_SYNC_DB=/data/apex_sync.sqlite
```

5. Upload this folder or build from the included `Dockerfile`.
6. Allocate the local port you want Pterodactyl to expose. The app respects `SERVER_PORT`, which Pterodactyl usually injects.

## Nginx

Use `nginx.example.conf` as the base reverse proxy and point it at the Pterodactyl allocation/local port. Add TLS with Certbot:

```bash
sudo certbot --nginx -d apex.example.com
```

For mobile reminders and auth, use HTTPS on the public subdomain. Keep `APEX_SYNC_ADMIN_TOKEN` private; device tokens are generated only after a valid pairing code is used.
