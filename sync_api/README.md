# Adret sync server

Optional. Nearby, over Wi-Fi, a hotspot or USB tethering, the phone and PC connect directly. Run this server to link them on any network.

It is a FastAPI service for pairing the Adret desktop app with the Android app, syncing daily routines, wake/sleep timers, objectives, tasks, notes, focus state, close reasons, distraction events, and mobile wellbeing usage.

## Endpoints

- `GET /health`
- `GET /me` — device info for the calling token
- `GET /devices` / `DELETE /devices/{id}` — list / revoke pairings (admin or any device token)
- `GET /focus` / `PUT /focus` — live focus-block state; desktop publishes (Zen + productive timers), the phone polls it to run its distraction blocker; auto-expires past `ends_at`
- `POST /pairing-codes` with `Authorization: Bearer <ADRET_SYNC_ADMIN_TOKEN>` (rate-limited)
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
- `POST /relay/ask`, `GET /relay/answer/{id}` — the phone asks the PC something and waits for the answer
- `GET /relay/next?wait=`, `POST /relay/answer` — the PC picks up questions and answers them (desktop tokens only)

All non-pairing endpoints except `/health`, `/pair`, and the QR image require `Authorization: Bearer <device token>`.

## Relay

The phone uses it to open notes, past days and the journal on the PC when the two are on different networks. Both sides connect out to the server, so no port needs opening at home. Requests and answers are encrypted by the devices, up to 8 MB each, kept in memory for three minutes at most and never written to the database. `POST /relay/ask` answers 409 when no PC is connected. Run a single worker process: the queue is not shared between processes.

A server from before version 1.45 has no relay. Adret then shows **Update your sync server to use this** in **Settings > Phone**, and everything else keeps working.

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
ADRET_SYNC_ADMIN_TOKEN=change-this-long-random-token
ADRET_SYNC_PUBLIC_BASE=https://adret.example.com
ADRET_SYNC_DB=/data/adret_sync.sqlite
ADRET_SYNC_PORT=8787
ADRET_SYNC_PAIRING_TTL_MINUTES=15
ADRET_SYNC_CORS_ORIGINS=
# User's wall-clock timezone — the server runs UTC, but reminder windows
# ("wake at 07:00") are local times. Defaults to UTC.
ADRET_SYNC_TZ=Europe/Paris
```

## Local Run

```bash
cd sync_api
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
set ADRET_SYNC_ADMIN_TOKEN=change-this
set ADRET_SYNC_PUBLIC_BASE=http://localhost:8787
uvicorn adret_sync_api:app --host 0.0.0.0 --port 8787
```

Create a pairing code:

```bash
curl -X POST http://localhost:8787/pairing-codes -H "Authorization: Bearer change-this"
```

The response includes a six digit code, a JSON QR payload, and a QR PNG URL. The mobile app scans the QR payload or submits the code to `POST /pair`.

## Deploy to a server

`deploy/oracle/` sets up a small Ubuntu server (1 GB of memory is enough) with Docker and Caddy, which gets the HTTPS certificate. Point a domain at the server and open ports 80 and 443 in the provider's firewall first.

```bash
ssh ubuntu@<host> mkdir -p /tmp/adret-deploy
scp -r sync_api deploy/oracle/* ubuntu@<host>:/tmp/adret-deploy/
ssh ubuntu@<host> 'bash /tmp/adret-deploy/setup.sh adret.example.com'
curl https://adret.example.com/health
```

The first run creates `/opt/adret/.env` with a random admin token. Enter that token and the address in **Settings > Phone** on the PC. To update, copy the files again and run `setup.sh` without a domain. The database and `.env` are kept.

A server set up under the app's earlier name keeps working as it is. To move it, run `FROM=/opt/<old folder> bash setup.sh`: it copies the database, certificate and settings, and leaves the old folder in place.

## Pterodactyl Docker

1. Create a new Python or custom Docker server.
2. Mount a persistent volume to `/data`.
3. Set the startup command to:

```bash
uvicorn adret_sync_api:app --host 0.0.0.0 --port ${SERVER_PORT:-8787}
```

4. Set variables:

```bash
ADRET_SYNC_ADMIN_TOKEN=<long random value>
ADRET_SYNC_PUBLIC_BASE=https://adret.example.com
ADRET_SYNC_DB=/data/adret_sync.sqlite
```

5. Upload this folder or build from the included `Dockerfile`.
6. Allocate the local port you want Pterodactyl to expose. The app respects `SERVER_PORT`, which Pterodactyl usually injects.

## Nginx

Use `nginx.example.conf` as the base reverse proxy and point it at the Pterodactyl allocation/local port. Add TLS with Certbot:

```bash
sudo certbot --nginx -d adret.example.com
```

For mobile reminders and auth, use HTTPS on the public subdomain. Keep `ADRET_SYNC_ADMIN_TOKEN` private; device tokens are generated only after a valid pairing code is used.
