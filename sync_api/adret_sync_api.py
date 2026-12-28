from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import secrets
import sqlite3
import threading
import uuid
from collections import deque
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone
from time import monotonic  # NB: `time` name is datetime.time here, so import the fn directly
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


from zoneinfo import ZoneInfo

APP_NAME = "Adret Sync API"
# The user's wall-clock timezone. Routine windows ("wake at 07:00") are local
# times; the server itself runs UTC, so all "what time is it for the user"
# logic must go through USER_TZ.
USER_TZ = ZoneInfo(os.environ.get("ADRET_SYNC_TZ", "UTC"))
DB_PATH = os.environ.get("ADRET_SYNC_DB", "/data/adret_sync.sqlite")
PUBLIC_BASE = os.environ.get("ADRET_SYNC_PUBLIC_BASE", "http://localhost:8787").rstrip("/")
ADMIN_TOKEN = os.environ.get("ADRET_SYNC_ADMIN_TOKEN", "")
PAIRING_TTL_MINUTES = int(os.environ.get("ADRET_SYNC_PAIRING_TTL_MINUTES", "15"))


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def now_iso() -> str:
    return now_utc().isoformat(timespec="seconds")


def today_iso() -> str:
    return datetime.now(USER_TZ).date().isoformat()


def json_dump(value: Any) -> str:
    return json.dumps(value or {}, separators=(",", ":"), ensure_ascii=False)


def json_load(value: str | None, fallback: Any = None) -> Any:
    if not value:
        return fallback if fallback is not None else {}
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return fallback if fallback is not None else {}


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def make_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


@contextmanager
def db() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with db() as conn:
        conn.executescript(
            """
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS devices (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT NOT NULL,
                token_hash TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL,
                last_seen_at TEXT
            );
            CREATE TABLE IF NOT EXISTS pairing_codes (
                code TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                used_by TEXT,
                used_at TEXT
            );
            CREATE TABLE IF NOT EXISTS routines (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                name TEXT NOT NULL,
                wake_time TEXT,
                sleep_time TEXT,
                objective_id TEXT,
                linked_task_id TEXT,
                payload_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS objectives (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'general',
                status TEXT NOT NULL DEFAULT 'active',
                linked_task_id TEXT,
                routine_id TEXT,
                due_date TEXT,
                payload_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                due_at TEXT,
                source TEXT NOT NULL DEFAULT 'desktop',
                payload_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                date TEXT NOT NULL,
                title TEXT,
                body TEXT NOT NULL DEFAULT '',
                kind TEXT NOT NULL DEFAULT 'day_note',
                source TEXT NOT NULL DEFAULT 'mobile',
                payload_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(device_id) REFERENCES devices(id)
            );
            CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                kind TEXT NOT NULL,
                at TEXT NOT NULL,
                payload_json TEXT NOT NULL DEFAULT '{}',
                FOREIGN KEY(device_id) REFERENCES devices(id)
            );
            CREATE TABLE IF NOT EXISTS wellbeing_sessions (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                date TEXT NOT NULL,
                package_name TEXT NOT NULL,
                app_name TEXT,
                category TEXT,
                started_at TEXT,
                ended_at TEXT,
                minutes REAL NOT NULL DEFAULT 0,
                payload_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT,
                FOREIGN KEY(device_id) REFERENCES devices(id)
            );
            CREATE TABLE IF NOT EXISTS focus_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                active INTEGER NOT NULL DEFAULT 0,
                title TEXT,
                mode TEXT,
                intensity TEXT DEFAULT 'strict',
                ends_at TEXT,
                source_device TEXT,
                updated_at TEXT,
                stop_requested_at TEXT
            );
            -- [sentinel] phone-armed desktop speech capture (on/off + counts only)
            CREATE TABLE IF NOT EXISTS sentinel_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                armed INTEGER NOT NULL DEFAULT 0,
                minutes INTEGER,
                requested_at TEXT,
                requested_by TEXT,
                status_json TEXT,
                status_at TEXT
            );
            CREATE TABLE IF NOT EXISTS recall_summaries (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                date TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                frame_count INTEGER NOT NULL DEFAULT 0,
                audio_seconds INTEGER NOT NULL DEFAULT 0,
                model TEXT,
                transcribe_model TEXT,
                summary TEXT,
                transcript TEXT,
                frames_json TEXT,
                source TEXT NOT NULL DEFAULT 'desktop',
                created_at TEXT,
                updated_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_recall_started ON recall_summaries(started_at);
            CREATE TABLE IF NOT EXISTS recall_live (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                active INTEGER NOT NULL DEFAULT 0,
                started_at TEXT,
                ends_at TEXT,
                frames_kept INTEGER NOT NULL DEFAULT 0,
                audio INTEGER NOT NULL DEFAULT 0,
                task TEXT,
                source_device TEXT,
                updated_at TEXT
            );
            -- Phone journal entries waiting for the desktop. A transit queue, not
            -- storage: the desktop imports each into its local journal and acks,
            -- which deletes the row (text and audio included).
            CREATE TABLE IF NOT EXISTS journal_inbox (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                date TEXT NOT NULL,
                created_at TEXT NOT NULL,
                text TEXT NOT NULL DEFAULT '',
                mood INTEGER,
                audio_b64 TEXT,
                audio_mime TEXT,
                audio_seconds INTEGER NOT NULL DEFAULT 0,
                received_at TEXT NOT NULL
            );
            -- Desktop points snapshot (level, streaks, achievements) for the phone.
            CREATE TABLE IF NOT EXISTS progress_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            -- Focus sessions timed on the phone, waiting for the desktop to log them.
            CREATE TABLE IF NOT EXISTS focus_inbox (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                title TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT NOT NULL,
                minutes INTEGER NOT NULL,
                completed INTEGER NOT NULL DEFAULT 0,
                received_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);
            CREATE INDEX IF NOT EXISTS idx_routines_date ON routines(date);
            CREATE INDEX IF NOT EXISTS idx_objectives_updated ON objectives(updated_at);
            CREATE INDEX IF NOT EXISTS idx_tasks_updated ON tasks(updated_at);
            CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at);
            CREATE INDEX IF NOT EXISTS idx_notes_date ON notes(date);
            CREATE INDEX IF NOT EXISTS idx_wellbeing_dev_date_pkg
                ON wellbeing_sessions(device_id, date, package_name);
            """
        )
        # Guarded migration for DBs created before updated_at existed. This MUST
        # run before any index on updated_at, because CREATE TABLE IF NOT EXISTS
        # is a no-op on an existing (pre-column) table.
        cols = {row[1] for row in conn.execute("PRAGMA table_info(wellbeing_sessions)")}
        if "updated_at" not in cols:
            conn.execute("ALTER TABLE wellbeing_sessions ADD COLUMN updated_at TEXT")
            conn.execute("UPDATE wellbeing_sessions SET updated_at = COALESCE(ended_at, date)")
        # Safe now that the column is guaranteed to exist.
        conn.execute("CREATE INDEX IF NOT EXISTS idx_wellbeing_updated ON wellbeing_sessions(updated_at)")
        # focus_state.intensity / stop_requested_at added after the table
        # shipped — backfill on existing DBs.
        fcols = {row[1] for row in conn.execute("PRAGMA table_info(focus_state)")}
        if "intensity" not in fcols:
            conn.execute("ALTER TABLE focus_state ADD COLUMN intensity TEXT DEFAULT 'strict'")
        if "stop_requested_at" not in fcols:
            conn.execute("ALTER TABLE focus_state ADD COLUMN stop_requested_at TEXT")
        # recall_live.task added after the table shipped — backfill.
        rlcols = {row[1] for row in conn.execute("PRAGMA table_info(recall_live)")}
        if "task" not in rlcols:
            conn.execute("ALTER TABLE recall_live ADD COLUMN task TEXT")
        # recall_summaries.frames_json added in P5 — backfill on existing DBs.
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "recall_summaries" in tables:
            rcols = {row[1] for row in conn.execute("PRAGMA table_info(recall_summaries)")}
            if "frames_json" not in rcols:
                conn.execute("ALTER TABLE recall_summaries ADD COLUMN frames_json TEXT")


app = FastAPI(title=APP_NAME, version="1.0.0")

cors_origins = [
    origin.strip()
    for origin in os.environ.get("ADRET_SYNC_CORS_ORIGINS", "").split(",")
    if origin.strip()
]
if cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.on_event("startup")
def on_startup() -> None:
    init_db()


class Device(BaseModel):
    id: str
    name: str
    type: str
    created_at: str
    last_seen_at: str | None = None


class PairingCodeResponse(BaseModel):
    code: str
    expires_at: str
    qr_payload: str
    qr_png_url: str


class PairRequest(BaseModel):
    code: str
    device_name: str = Field(min_length=1, max_length=80)
    device_type: str = Field(default="android", max_length=32)


class PairResponse(BaseModel):
    device: Device
    token: str
    api_base: str


class RoutineIn(BaseModel):
    id: str | None = None
    date: str = Field(default_factory=today_iso)
    name: str = "Daily routine"
    wake_time: str | None = "07:00"
    sleep_time: str | None = "23:30"
    objective_id: str | None = None
    linked_task_id: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class ObjectiveIn(BaseModel):
    id: str | None = None
    title: str = Field(min_length=1, max_length=300)
    kind: str = "general"
    status: str = "active"
    linked_task_id: str | None = None
    routine_id: str | None = None
    due_date: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class TaskIn(BaseModel):
    id: str | None = None
    title: str = Field(min_length=1, max_length=300)
    status: str = "open"
    due_at: str | None = None
    source: str = "desktop"
    payload: dict[str, Any] = Field(default_factory=dict)


class NoteIn(BaseModel):
    id: str | None = None
    date: str = Field(default_factory=today_iso)
    title: str | None = Field(default=None, max_length=160)
    body: str = Field(default="", max_length=8000)
    kind: str = Field(default="day_note", max_length=40)
    source: str = Field(default="mobile", max_length=40)
    payload: dict[str, Any] = Field(default_factory=dict)


class EventIn(BaseModel):
    id: str | None = None
    kind: str = Field(min_length=1, max_length=80)
    at: str = Field(default_factory=now_iso)
    payload: dict[str, Any] = Field(default_factory=dict)


class WellbeingSessionIn(BaseModel):
    id: str | None = None
    date: str = Field(default_factory=today_iso)
    package_name: str = Field(min_length=1, max_length=200)
    app_name: str | None = None
    category: str | None = None
    started_at: str | None = None
    ended_at: str | None = None
    minutes: float = 0
    payload: dict[str, Any] = Field(default_factory=dict)


class SyncPush(BaseModel):
    routines: list[RoutineIn] = Field(default_factory=list)
    objectives: list[ObjectiveIn] = Field(default_factory=list)
    tasks: list[TaskIn] = Field(default_factory=list)
    notes: list[NoteIn] = Field(default_factory=list)
    events: list[EventIn] = Field(default_factory=list)
    wellbeing: list[WellbeingSessionIn] = Field(default_factory=list)


def require_admin(authorization: str | None = Header(default=None)) -> None:
    if not ADMIN_TOKEN:
        raise HTTPException(503, "ADRET_SYNC_ADMIN_TOKEN is not configured")
    token = parse_bearer(authorization)
    if not token or not secrets.compare_digest(token, ADMIN_TOKEN):
        raise HTTPException(401, "Admin token required")


def parse_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    prefix = "Bearer "
    if not authorization.startswith(prefix):
        return None
    return authorization[len(prefix) :].strip()


def admin_or_device(authorization: str | None = Header(default=None)) -> Device | None:
    """Accept either the admin token (returns None) or a paired device's token
    (returns the Device). Single-user system: any paired device may see and
    manage the device list, which is what powers unlink-from-either-side."""
    token = parse_bearer(authorization)
    if ADMIN_TOKEN and token and secrets.compare_digest(token, ADMIN_TOKEN):
        return None
    return current_device(authorization)


def current_device(authorization: str | None = Header(default=None)) -> Device:
    token = parse_bearer(authorization)
    if not token:
        raise HTTPException(401, "Bearer token required")
    with db() as conn:
        row = conn.execute(
            "SELECT id, name, type, created_at, last_seen_at FROM devices WHERE token_hash = ?",
            (hash_token(token),),
        ).fetchone()
        if not row:
            raise HTTPException(401, "Invalid device token")
        conn.execute("UPDATE devices SET last_seen_at = ? WHERE id = ?", (now_iso(), row["id"]))
        return Device(**dict(row))


def routine_from_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["payload"] = json_load(data.pop("payload_json", "{}"))
    return data


def objective_from_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["payload"] = json_load(data.pop("payload_json", "{}"))
    return data


def task_from_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["payload"] = json_load(data.pop("payload_json", "{}"))
    return data


def note_from_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["payload"] = json_load(data.pop("payload_json", "{}"))
    return data


def event_from_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["payload"] = json_load(data.pop("payload_json", "{}"))
    return data


def wellbeing_from_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["payload"] = json_load(data.pop("payload_json", "{}"))
    return data


def upsert_routine(conn: sqlite3.Connection, item: RoutineIn) -> str:
    item_id = item.id or None
    wake_time = item.wake_time
    sleep_time = item.sleep_time
    payload = dict(item.payload or {})

    # Resolve to the existing row for this DATE, not just this id. The desktop
    # pushes a `desktop-<date>` id while a mobile PUT without an id used to
    # mint a fresh `routine_*` row — leaving two rows for the same day, with
    # updated_at deciding which one GET /routine/today returned. The desktop's
    # periodic push always touched its own row last, so the phone's edited wake
    # time silently lost and the alarm reverted. One row per date ends that.
    existing = None
    if item_id:
        existing = conn.execute(
            "SELECT id, wake_time, sleep_time, payload_json FROM routines WHERE id = ?",
            (item_id,),
        ).fetchone()
    if existing is None and item.date:
        existing = conn.execute(
            "SELECT id, wake_time, sleep_time, payload_json FROM routines WHERE date = ? ORDER BY updated_at DESC LIMIT 1",
            (item.date,),
        ).fetchone()
        if existing:
            item_id = existing["id"]
    if not item_id:
        item_id = make_id("routine")

    # Preserve a wake/sleep time the phone (or web) set more recently than this
    # write carries. A desktop's periodic sync pushes its own wakeTime (default
    # 07:00) on every tick; without this guard that push reverts a time the user
    # just set on their phone. lastEditedBy/editedAt are stamped by the mobile
    # PUT and the desktop sync; ISO-8601 UTC strings compare lexicographically.
    if existing:
        ex_pl = json_load(existing["payload_json"] or "{}")
        ex_by = ex_pl.get("lastEditedBy")
        ex_edited = ex_pl.get("editedAt")
        in_edited = payload.get("editedAt")
        if ex_by in ("mobile", "web") and ex_edited and (not in_edited or in_edited < ex_edited):
            wake_time = existing["wake_time"]
            sleep_time = existing["sleep_time"]
            payload["lastEditedBy"] = ex_by
            payload["editedAt"] = ex_edited

    conn.execute(
        """
        INSERT INTO routines (id, date, name, wake_time, sleep_time, objective_id, linked_task_id, payload_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            date = excluded.date,
            name = excluded.name,
            wake_time = excluded.wake_time,
            sleep_time = excluded.sleep_time,
            objective_id = excluded.objective_id,
            linked_task_id = excluded.linked_task_id,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        """,
        (
            item_id,
            item.date,
            item.name,
            wake_time,
            sleep_time,
            item.objective_id,
            item.linked_task_id,
            json_dump(payload),
            now_iso(),
        ),
    )
    return item_id


def upsert_objective(conn: sqlite3.Connection, item: ObjectiveIn) -> str:
    item_id = item.id or make_id("objective")
    conn.execute(
        """
        INSERT INTO objectives (id, title, kind, status, linked_task_id, routine_id, due_date, payload_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            kind = excluded.kind,
            status = excluded.status,
            linked_task_id = excluded.linked_task_id,
            routine_id = excluded.routine_id,
            due_date = excluded.due_date,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        """,
        (
            item_id,
            item.title,
            item.kind,
            item.status,
            item.linked_task_id,
            item.routine_id,
            item.due_date,
            json_dump(item.payload),
            now_iso(),
        ),
    )
    return item_id


def upsert_task(conn: sqlite3.Connection, item: TaskIn) -> str:
    item_id = item.id or make_id("task")
    conn.execute(
        """
        INSERT INTO tasks (id, title, status, due_at, source, payload_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            status = excluded.status,
            due_at = excluded.due_at,
            source = excluded.source,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        """,
        (item_id, item.title, item.status, item.due_at, item.source, json_dump(item.payload), now_iso()),
    )
    return item_id


def upsert_note(conn: sqlite3.Connection, device_id: str | None, item: NoteIn) -> str:
    item_id = item.id or make_id("note")
    stamped = now_iso()
    conn.execute(
        """
        INSERT INTO notes (id, device_id, date, title, body, kind, source, payload_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            device_id = excluded.device_id,
            date = excluded.date,
            title = excluded.title,
            body = excluded.body,
            kind = excluded.kind,
            source = excluded.source,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        """,
        (
            item_id,
            device_id,
            item.date,
            item.title,
            item.body,
            item.kind,
            item.source,
            json_dump(item.payload),
            stamped,
            stamped,
        ),
    )
    return item_id


def insert_event(conn: sqlite3.Connection, device_id: str, item: EventIn) -> str:
    item_id = item.id or make_id("event")
    conn.execute(
        """
        INSERT OR REPLACE INTO events (id, device_id, kind, at, payload_json)
        VALUES (?, ?, ?, ?, ?)
        """,
        (item_id, device_id, item.kind, item.at, json_dump(item.payload)),
    )
    return item_id


def upsert_wellbeing(conn: sqlite3.Connection, device_id: str, item: WellbeingSessionIn) -> str:
    item_id = item.id or make_id("wellbeing")
    # The phone reports each day's running foreground total, not deltas, so a
    # re-sync must REPLACE the prior row for the same (device, day, package)
    # rather than accumulate. Clear any stale match first (covers clients that
    # send a non-deterministic id), then upsert by id.
    conn.execute(
        "DELETE FROM wellbeing_sessions WHERE device_id = ? AND date = ? AND package_name = ?",
        (device_id, item.date, item.package_name),
    )
    conn.execute(
        """
        INSERT OR REPLACE INTO wellbeing_sessions
        (id, device_id, date, package_name, app_name, category, started_at, ended_at, minutes, payload_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            item_id,
            device_id,
            item.date,
            item.package_name,
            item.app_name,
            item.category,
            item.started_at,
            item.ended_at,
            item.minutes,
            json_dump(item.payload),
            now_iso(),
        ),
    )
    return item_id


# ── Rate limiting ────────────────────────────────────────────────────────────
# In-memory fixed-window limiter keyed by client IP. Guards the unauthenticated
# brute-force surfaces: /pair (6-digit codes) and /pairing-codes (admin token).
# Single-process uvicorn, so a process-local dict is sufficient; behind nginx-
# proxy-manager the real client IP arrives via X-Forwarded-For.
def client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# Factory returns a plain closure (not a class instance) so FastAPI can read
# its __globals__ and resolve the `Request` annotation under
# `from __future__ import annotations`.
def make_rate_limiter(limit: int, window_seconds: int, name: str):
    hits: dict[str, deque] = {}
    lock = threading.Lock()

    def limiter(request: Request) -> None:
        key = client_ip(request)
        now = monotonic()
        cutoff = now - window_seconds
        with lock:
            dq = hits.setdefault(key, deque())
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= limit:
                retry = int(dq[0] + window_seconds - now) + 1
                raise HTTPException(429, f"Too many {name} attempts; retry in {retry}s")
            dq.append(now)
            # Opportunistic prune so idle IPs don't accumulate forever.
            if len(hits) > 2048:
                for k in [k for k, v in hits.items() if not v]:
                    hits.pop(k, None)

    return limiter


pair_limiter = make_rate_limiter(limit=12, window_seconds=60, name="pairing")
code_limiter = make_rate_limiter(limit=30, window_seconds=60, name="pairing-code")


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "name": APP_NAME, "time": now_iso()}


@app.get("/me")
def whoami(device: Device = Depends(current_device)) -> Device:
    """Return the calling device - lets a client confirm its token is valid
    and surface the paired device name / last-seen time."""
    return device


@app.get("/devices")
def list_devices(caller: Device | None = Depends(admin_or_device)) -> dict[str, Any]:
    """List every paired device (no token hashes). Works with the admin token
    or any paired device's token; `self` marks the calling device so UIs can
    label "this device"."""
    with db() as conn:
        rows = conn.execute(
            "SELECT id, name, type, created_at, last_seen_at FROM devices ORDER BY created_at"
        ).fetchall()
    return {
        "self": caller.id if caller else None,
        "devices": [dict(row) for row in rows],
    }


@app.delete("/devices/{device_id}")
def revoke_device(device_id: str, caller: Device | None = Depends(admin_or_device)) -> dict[str, Any]:
    """Revoke a device's pairing - its token stops working immediately. Any
    paired device (or the admin) may unlink any device, including itself.
    Synced data (events / wellbeing rows) is kept for history."""
    with db() as conn:
        cur = conn.execute("DELETE FROM devices WHERE id = ?", (device_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, "Device not found")
    return {"ok": True, "revoked": device_id, "was_self": bool(caller and caller.id == device_id)}


class FocusIn(BaseModel):
    active: bool = False
    title: str | None = None
    mode: str = "zen"
    ends_at: str | None = None
    # How hard the phone should enforce this block:
    #   notify  - plain productive timer: gentle notification only
    #   relaxed - Zen relaxed: notification, shorter cooldown
    #   strict  - Zen strict: notification + bounce to home
    #   locked  - Zen locked: aggressive bounce, shortest cooldown
    intensity: str = "strict"


@app.put("/focus")
def put_focus(payload: FocusIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Desktop publishes its focus state here when a timer / Zen mode starts or
    stops; the phone polls it to run the mobile distraction blocker at the
    matching intensity."""
    # A real published state supersedes any pending emergency-stop request:
    # starting a fresh block clears the kill flag so it can't be stopped by a
    # stale request, and a clean stand-down clears it too.
    with db() as conn:
        conn.execute(
            """
            INSERT INTO focus_state (id, active, title, mode, intensity, ends_at, source_device, updated_at, stop_requested_at)
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, NULL)
            ON CONFLICT(id) DO UPDATE SET
                active = excluded.active, title = excluded.title, mode = excluded.mode,
                intensity = excluded.intensity, ends_at = excluded.ends_at,
                source_device = excluded.source_device, updated_at = excluded.updated_at,
                stop_requested_at = NULL
            """,
            (1 if payload.active else 0, payload.title, payload.mode, payload.intensity, payload.ends_at, device.id, now_iso()),
        )
    return {"ok": True, "active": payload.active}


@app.post("/focus/stop")
def stop_focus(device: Device = Depends(current_device)) -> dict[str, Any]:
    """Emergency stop: any paired device (phone, web, desktop) can kill the
    active focus block. Sets active=0 and stamps stop_requested_at; the desktop
    polls this while it has a local timer/Zen running and force-ends it
    (bypassing even a locked Zen). Single-user system, so any device may stop."""
    stamped = now_iso()
    with db() as conn:
        conn.execute(
            """
            INSERT INTO focus_state (id, active, stop_requested_at, source_device, updated_at)
            VALUES (1, 0, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                active = 0, stop_requested_at = excluded.stop_requested_at,
                source_device = excluded.source_device, updated_at = excluded.updated_at
            """,
            (stamped, device.id, stamped),
        )
    return {"ok": True, "stopped_at": stamped}


@app.get("/focus")
def get_focus(device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        row = conn.execute("SELECT * FROM focus_state WHERE id = 1").fetchone()
    if not row:
        return {"active": False, "title": None, "mode": None, "intensity": "strict", "ends_at": None, "stop_requested_at": None}
    data = dict(row)
    active = bool(data.get("active"))
    ends_at = data.get("ends_at")
    # Auto-expire: a stale "active" row past its end time reads as inactive,
    # so a crashed desktop can't leave the phone blocked forever.
    if active and ends_at:
        try:
            if datetime.fromisoformat(ends_at) < now_utc():
                active = False
        except ValueError:
            pass
    return {
        "active": active,
        "title": data.get("title"),
        "mode": data.get("mode"),
        "intensity": data.get("intensity") or "strict",
        "ends_at": ends_at,
        "stop_requested_at": data.get("stop_requested_at"),
        "updated_at": data.get("updated_at"),
    }


# --- [sentinel] test feature ----------------------------------------------
# A paired phone arms/disarms Sentinel on the desktop; the desktop polls
# GET /sentinel and reports a small status (running, counts) back. No audio
# or transcript ever reaches the server.
class SentinelIn(BaseModel):
    armed: bool
    minutes: int | None = None


class SentinelStatusIn(BaseModel):
    running: bool = False
    started_at: str | None = None
    until: str | None = None
    saved: int = 0
    skipped: int = 0
    mic_silent: bool = False
    error: str | None = None


@app.put("/sentinel")
def put_sentinel(payload: SentinelIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    minutes = max(5, min(payload.minutes, 24 * 60)) if payload.minutes else None
    stamped = now_iso()
    with db() as conn:
        conn.execute(
            """
            INSERT INTO sentinel_state (id, armed, minutes, requested_at, requested_by)
            VALUES (1, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET armed = excluded.armed, minutes = excluded.minutes,
                requested_at = excluded.requested_at, requested_by = excluded.requested_by
            """,
            (1 if payload.armed else 0, minutes, stamped, device.id),
        )
    return {"ok": True, "armed": payload.armed, "requested_at": stamped}


@app.put("/sentinel/status")
def put_sentinel_status(payload: SentinelStatusIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        conn.execute(
            """
            INSERT INTO sentinel_state (id, status_json, status_at) VALUES (1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET status_json = excluded.status_json, status_at = excluded.status_at
            """,
            (json.dumps(payload.model_dump()), now_iso()),
        )
    return {"ok": True}


@app.get("/sentinel")
def get_sentinel(device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        row = conn.execute("SELECT * FROM sentinel_state WHERE id = 1").fetchone()
    if not row:
        return {"armed": False, "minutes": None, "requested_at": None, "status": None, "status_at": None}
    data = dict(row)
    try:
        status = json.loads(data.get("status_json") or "null")
    except ValueError:
        status = None
    return {
        "armed": bool(data.get("armed")),
        "minutes": data.get("minutes"),
        "requested_at": data.get("requested_at"),
        "status": status,
        "status_at": data.get("status_at"),
    }


class RecallIn(BaseModel):
    id: str
    date: str
    started_at: str
    ended_at: str | None = None
    frame_count: int = 0
    audio_seconds: int = 0
    model: str | None = None
    transcribe_model: str | None = None
    summary: str | None = None
    transcript: str | None = None
    frames: list[dict[str, Any]] = []   # small thumbnails [{ts,b64,mime}]
    source: str = "desktop"
    created_at: str | None = None


class RecallPush(BaseModel):
    items: list[RecallIn] = []


class RecallLiveIn(BaseModel):
    active: bool = False
    started_at: str | None = None
    ends_at: str | None = None
    frames_kept: int = 0
    audio: bool = False
    task: str | None = None
    source: str = "desktop"


@app.post("/recall")
def push_recall(payload: RecallPush, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Desktop pushes activity-recall recaps (text summary + optional transcript).
    Raw screen/audio NEVER sync — only the derived recap. Single-user, so any
    paired device reads them back via GET /recall. Upsert keyed on client id."""
    stamped = now_iso()
    saved = 0
    with db() as conn:
        for it in payload.items:
            conn.execute(
                """
                INSERT INTO recall_summaries
                    (id, device_id, date, started_at, ended_at, frame_count, audio_seconds,
                     model, transcribe_model, summary, transcript, frames_json, source, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    ended_at=excluded.ended_at, frame_count=excluded.frame_count,
                    audio_seconds=excluded.audio_seconds, model=excluded.model,
                    transcribe_model=excluded.transcribe_model, summary=excluded.summary,
                    transcript=excluded.transcript, frames_json=excluded.frames_json,
                    updated_at=excluded.updated_at
                """,
                (it.id, device.id, it.date, it.started_at, it.ended_at, it.frame_count,
                 it.audio_seconds, it.model, it.transcribe_model, it.summary, it.transcript,
                 json.dumps(it.frames or []), it.source, it.created_at or stamped, stamped),
            )
            saved += 1
    return {"ok": True, "saved": saved}


@app.get("/recall")
def list_recall(
    date: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    device: Device = Depends(current_device),
) -> list[dict[str, Any]]:
    """Review recaps from any paired device (web / phone / desktop)."""
    with db() as conn:
        if date:
            rows = conn.execute(
                "SELECT * FROM recall_summaries WHERE date = ? ORDER BY started_at DESC LIMIT ?",
                (date, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM recall_summaries ORDER BY started_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        try:
            d["frames"] = json.loads(d.get("frames_json") or "[]")
        except (ValueError, TypeError):
            d["frames"] = []
        d.pop("frames_json", None)
        out.append(d)
    return out


@app.delete("/recall")
def clear_recall(
    date: str | None = Query(default=None),
    device: Device = Depends(current_device),
) -> dict[str, Any]:
    """Clear recaps — all, or just one day with ?date=YYYY-MM-DD. Any paired
    device may clear (single-user system)."""
    with db() as conn:
        if date:
            cur = conn.execute("DELETE FROM recall_summaries WHERE date = ?", (date,))
        else:
            cur = conn.execute("DELETE FROM recall_summaries")
    return {"ok": True, "deleted": cur.rowcount}


@app.delete("/recall/{recap_id}")
def delete_recall(recap_id: str, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Delete one recap by its id (matches the /tasks/{id}, /notes/{id} pattern)."""
    with db() as conn:
        cur = conn.execute("DELETE FROM recall_summaries WHERE id = ?", (recap_id,))
    if cur.rowcount == 0:
        raise HTTPException(404, "Recap not found")
    return {"ok": True, "deleted": recap_id}


@app.put("/progress")
def put_progress(payload: dict[str, Any], device: Device = Depends(current_device)) -> dict[str, Any]:
    """Desktop publishes its points snapshot; phones read it to show the same
    level, streaks and achievements."""
    text = json.dumps(payload)
    if len(text) > 200_000:
        raise HTTPException(413, "Snapshot too large")
    with db() as conn:
        conn.execute(
            "INSERT INTO progress_state (id, json, updated_at) VALUES (1, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at",
            (text, now_iso()),
        )
    return {"ok": True}


@app.get("/progress")
def get_progress(device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        row = conn.execute("SELECT json FROM progress_state WHERE id = 1").fetchone()
    if not row:
        raise HTTPException(404, "No progress published yet")
    return json.loads(row["json"])


class FocusSessionIn(BaseModel):
    id: str = Field(min_length=8, max_length=64)
    title: str = Field(default="Focus", max_length=200)
    started_at: str = Field(max_length=40)
    ended_at: str = Field(max_length=40)
    minutes: int = Field(ge=1, le=24 * 60)
    completed: bool = False


class FocusAckIn(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=500)


@app.post("/focus/sessions")
def push_focus_session(payload: FocusSessionIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Phone queues a finished focus session; the desktop logs it as focus time.
    Idempotent on id."""
    with db() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO focus_inbox
                (id, device_id, title, started_at, ended_at, minutes, completed, received_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (payload.id, device.id, payload.title, payload.started_at, payload.ended_at,
             payload.minutes, 1 if payload.completed else 0, now_iso()),
        )
    return {"ok": True, "id": payload.id}


@app.get("/focus/sessions")
def list_focus_sessions(device: Device = Depends(current_device)) -> list[dict[str, Any]]:
    with db() as conn:
        rows = conn.execute("SELECT * FROM focus_inbox ORDER BY started_at LIMIT 100").fetchall()
    return [{**dict(r), "completed": bool(r["completed"])} for r in rows]


@app.post("/focus/sessions/ack")
def ack_focus_sessions(payload: FocusAckIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        deleted = sum(conn.execute("DELETE FROM focus_inbox WHERE id = ?", (i,)).rowcount for i in payload.ids)
    return {"ok": True, "deleted": deleted}


JOURNAL_AUDIO_MAX_B64 = 12 * 1024 * 1024  # ~9 MB of audio, roughly 15 min of AAC
JOURNAL_AUDIO_MIMES = {"audio/mp4", "audio/webm", "audio/ogg"}


class JournalEntryIn(BaseModel):
    id: str = Field(min_length=8, max_length=64)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    created_at: str = Field(max_length=40)
    text: str = Field(default="", max_length=20000)
    mood: int | None = Field(default=None, ge=1, le=5)
    audio_b64: str | None = None
    audio_mime: str | None = None
    audio_seconds: int = Field(default=0, ge=0, le=6 * 3600)


class JournalAckIn(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=500)


@app.post("/journal/inbox")
def push_journal_entry(payload: JournalEntryIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Phone queues a journal entry (text and/or a voice note) for the desktop.
    Idempotent on id, so a retried upload never doubles an entry."""
    audio = payload.audio_b64 or None
    if audio is not None:
        if len(audio) > JOURNAL_AUDIO_MAX_B64:
            raise HTTPException(413, "Voice note too large")
        if payload.audio_mime not in JOURNAL_AUDIO_MIMES:
            raise HTTPException(422, "Unsupported audio format")
    if not payload.text.strip() and audio is None:
        raise HTTPException(422, "Empty journal entry")
    with db() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO journal_inbox
                (id, device_id, date, created_at, text, mood, audio_b64, audio_mime, audio_seconds, received_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (payload.id, device.id, payload.date, payload.created_at, payload.text, payload.mood,
             audio, payload.audio_mime if audio else None, payload.audio_seconds, now_iso()),
        )
    return {"ok": True, "id": payload.id}


@app.get("/journal/inbox")
def list_journal_inbox(
    meta: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=100),
    device: Device = Depends(current_device),
) -> list[dict[str, Any]]:
    """Entries the desktop hasn't imported yet. meta=1 leaves out the audio, so
    the phone can cheaply see which of its entries are still in transit."""
    cols = "id, date, created_at, text, mood, audio_mime, audio_seconds, received_at"
    if not meta:
        cols += ", audio_b64"
    with db() as conn:
        rows = conn.execute(
            f"SELECT {cols} FROM journal_inbox ORDER BY created_at LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/journal/inbox/ack")
def ack_journal_inbox(payload: JournalAckIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Desktop confirms it saved these entries locally; drop them from the cloud."""
    with db() as conn:
        deleted = sum(
            conn.execute("DELETE FROM journal_inbox WHERE id = ?", (i,)).rowcount for i in payload.ids
        )
    return {"ok": True, "deleted": deleted}


@app.put("/recall/live")
def put_recall_live(payload: RecallLiveIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    """Desktop publishes whether a Recall session is capturing right now, so the
    the phone can show a live 'recording on laptop' indicator."""
    with db() as conn:
        conn.execute(
            """
            INSERT INTO recall_live (id, active, started_at, ends_at, frames_kept, audio, task, source_device, updated_at)
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                active=excluded.active, started_at=excluded.started_at, ends_at=excluded.ends_at,
                frames_kept=excluded.frames_kept, audio=excluded.audio, task=excluded.task,
                source_device=excluded.source_device, updated_at=excluded.updated_at
            """,
            (1 if payload.active else 0, payload.started_at, payload.ends_at,
             payload.frames_kept, 1 if payload.audio else 0, payload.task, device.id, now_iso()),
        )
    return {"ok": True, "active": payload.active}


@app.get("/recall/live")
def get_recall_live(device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        row = conn.execute("SELECT * FROM recall_live WHERE id = 1").fetchone()
    if not row:
        return {"active": False}
    d = dict(row)
    active = bool(d.get("active"))
    # Stale heartbeat (>2 min without an update) reads as not-live, so a crashed
    # desktop doesn't show "recording" forever.
    updated = d.get("updated_at")
    if active and updated:
        try:
            if (now_utc() - datetime.fromisoformat(updated)).total_seconds() > 120:
                active = False
        except ValueError:
            pass
    return {
        "active": active,
        "started_at": d.get("started_at"),
        "ends_at": d.get("ends_at"),
        "frames_kept": d.get("frames_kept") or 0,
        "audio": bool(d.get("audio")),
        "task": d.get("task"),
        "updated_at": d.get("updated_at"),
    }


# ── Relay ────────────────────────────────────────────────────────────────────
# Lets a phone ask its PC something from another network. The PC keeps one request
# open here and answers through it. The boxes are sealed between phone and PC, so
# this only passes them on. Kept in memory, never written down; one worker only.
RELAY_WAIT = 25.0     # the longest one request is held open
RELAY_KEEP = 180.0    # how long an ask or its answer is kept
RELAY_HERE = 40.0     # a PC that has not asked for this long is away
RELAY_PENDING = 30    # per phone
_relay_asks: dict[str, dict[str, Any]] = {}
_relay_seen: dict[str, float] = {}
_relay_bell: asyncio.Condition | None = None


def _bell() -> asyncio.Condition:
    global _relay_bell
    if _relay_bell is None:
        _relay_bell = asyncio.Condition()
    return _relay_bell


class RelayAsk(BaseModel):
    box: str = Field(min_length=1, max_length=8_000_000)


class RelayAnswer(BaseModel):
    id: str = Field(max_length=64)
    box: str = Field(min_length=1, max_length=8_000_000)


async def _relay_until(ready: Any, wait: float) -> Any:
    """What `ready` returns once it is something, or None when the time is up."""
    end = monotonic() + min(max(wait, 0.0), RELAY_WAIT)
    async with _bell():
        while (found := ready()) is None and (left := end - monotonic()) > 0:
            try:
                await asyncio.wait_for(_bell().wait(), left)
            except asyncio.TimeoutError:
                return ready()
        return found


def _relay_sweep() -> None:
    old = monotonic() - RELAY_KEEP
    for key in [k for k, a in _relay_asks.items() if a["at"] < old]:
        del _relay_asks[key]


async def _relay_result(ask_id: str, wait: float) -> dict[str, Any]:
    box = await _relay_until(lambda: _relay_asks.get(ask_id, {"box": ""})["box"], wait)
    if box:
        _relay_asks.pop(ask_id, None)
    return {"id": ask_id, "box": box or None}


@app.post("/relay/ask")
async def relay_ask(payload: RelayAsk, device: Device = Depends(current_device)) -> dict[str, Any]:
    _relay_sweep()
    here = [d for d, at in _relay_seen.items() if monotonic() - at < RELAY_HERE]
    if not here:
        raise HTTPException(409, "Your PC is not connected")
    if sum(a["from"] == device.id for a in _relay_asks.values()) >= RELAY_PENDING:
        raise HTTPException(429, "Too many requests are waiting for your PC")
    ask_id = uuid.uuid4().hex
    _relay_asks[ask_id] = {
        "from": device.id, "name": device.name, "to": max(here, key=lambda d: _relay_seen[d]),
        "ask": payload.box, "taken": False, "box": None, "at": monotonic(),
    }
    async with _bell():
        _bell().notify_all()
    return await _relay_result(ask_id, RELAY_WAIT)


@app.get("/relay/answer/{ask_id}")
async def relay_wait(ask_id: str, device: Device = Depends(current_device)) -> dict[str, Any]:
    ask = _relay_asks.get(ask_id)
    if not ask or ask["from"] != device.id:
        raise HTTPException(404, "That request has ended")
    return await _relay_result(ask_id, RELAY_WAIT)


@app.get("/relay/next")
async def relay_next(wait: float = Query(default=RELAY_WAIT, ge=0, le=RELAY_WAIT), device: Device = Depends(current_device)) -> dict[str, Any]:
    """The PC's side: what phones asked since the last look."""
    if device.type != "desktop":
        raise HTTPException(403, "Only a PC answers here")
    _relay_seen[device.id] = monotonic()

    def waiting() -> list[dict[str, Any]] | None:
        found = [(k, a) for k, a in _relay_asks.items() if a["to"] == device.id and not a["taken"]]
        for _, a in found:
            a["taken"] = True
        return [{"id": k, "from": a["from"], "name": a["name"], "box": a["ask"]} for k, a in found] or None

    asks = await _relay_until(waiting, wait)
    _relay_seen[device.id] = monotonic()
    return {"asks": asks or []}


@app.post("/relay/answer")
async def relay_answer(payload: RelayAnswer, device: Device = Depends(current_device)) -> dict[str, Any]:
    ask = _relay_asks.get(payload.id)
    if not ask or ask["to"] != device.id:
        raise HTTPException(404, "That request has ended")
    async with _bell():
        ask["box"] = payload.box
        _bell().notify_all()
    return {"ok": True}


@app.post("/pairing-codes", dependencies=[Depends(code_limiter), Depends(require_admin)])
def create_pairing_code() -> PairingCodeResponse:
    code = f"{secrets.randbelow(1_000_000):06d}"
    created = now_utc()
    expires = created + timedelta(minutes=PAIRING_TTL_MINUTES)
    payload = json.dumps({"type": "adret_pair", "api_base": PUBLIC_BASE, "code": code}, separators=(",", ":"))
    with db() as conn:
        conn.execute(
            "INSERT INTO pairing_codes (code, created_at, expires_at) VALUES (?, ?, ?)",
            (code, created.isoformat(timespec="seconds"), expires.isoformat(timespec="seconds")),
        )
    return PairingCodeResponse(
        code=code,
        expires_at=expires.isoformat(timespec="seconds"),
        qr_payload=payload,
        qr_png_url=f"{PUBLIC_BASE}/pairing-codes/{code}/qr.png",
    )


@app.get("/pairing-codes/{code}/qr.png")
def pairing_qr(code: str) -> Response:
    with db() as conn:
        row = conn.execute(
            "SELECT code, expires_at, used_at FROM pairing_codes WHERE code = ?",
            (code,),
        ).fetchone()
    if not row:
        raise HTTPException(404, "Pairing code not found")
    if row["used_at"]:
        raise HTTPException(410, "Pairing code already used")
    if datetime.fromisoformat(row["expires_at"]) < now_utc():
        raise HTTPException(410, "Pairing code expired")
    import qrcode

    payload = json.dumps({"type": "adret_pair", "api_base": PUBLIC_BASE, "code": code}, separators=(",", ":"))
    image = qrcode.make(payload)
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")


@app.post("/pair", dependencies=[Depends(pair_limiter)])
def pair_device(payload: PairRequest) -> PairResponse:
    with db() as conn:
        row = conn.execute(
            "SELECT code, expires_at, used_at FROM pairing_codes WHERE code = ?",
            (payload.code,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Pairing code not found")
        if row["used_at"]:
            raise HTTPException(410, "Pairing code already used")
        if datetime.fromisoformat(row["expires_at"]) < now_utc():
            raise HTTPException(410, "Pairing code expired")

        token = secrets.token_urlsafe(32)
        device_id = make_id("device")
        created = now_iso()
        conn.execute(
            "INSERT INTO devices (id, name, type, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
            (device_id, payload.device_name, payload.device_type, hash_token(token), created, created),
        )
        conn.execute(
            "UPDATE pairing_codes SET used_by = ?, used_at = ? WHERE code = ?",
            (device_id, created, payload.code),
        )
        device = Device(id=device_id, name=payload.device_name, type=payload.device_type, created_at=created, last_seen_at=created)
    return PairResponse(device=device, token=token, api_base=PUBLIC_BASE)


@app.get("/bootstrap")
def bootstrap(device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        routines = [routine_from_row(row) for row in conn.execute("SELECT * FROM routines ORDER BY date DESC LIMIT 30")]
        objectives = [objective_from_row(row) for row in conn.execute("SELECT * FROM objectives ORDER BY updated_at DESC LIMIT 100")]
        tasks = [task_from_row(row) for row in conn.execute("SELECT * FROM tasks ORDER BY updated_at DESC LIMIT 100")]
        notes = [note_from_row(row) for row in conn.execute("SELECT * FROM notes ORDER BY updated_at DESC LIMIT 60")]
    return {
        "device": device.model_dump(),
        "server_time": now_iso(),
        "routines": routines,
        "objectives": objectives,
        "tasks": tasks,
        "notes": notes,
    }


@app.get("/sync/pull")
def pull_sync(
    since: str | None = Query(default=None),
    device: Device = Depends(current_device),
) -> dict[str, Any]:
    where = "WHERE updated_at > ?" if since else ""
    params = (since,) if since else ()
    event_where = "WHERE at > ?" if since else ""
    with db() as conn:
        routines = [routine_from_row(row) for row in conn.execute(f"SELECT * FROM routines {where} ORDER BY updated_at", params)]
        objectives = [objective_from_row(row) for row in conn.execute(f"SELECT * FROM objectives {where} ORDER BY updated_at", params)]
        tasks = [task_from_row(row) for row in conn.execute(f"SELECT * FROM tasks {where} ORDER BY updated_at", params)]
        notes = [note_from_row(row) for row in conn.execute(f"SELECT * FROM notes {where} ORDER BY updated_at", params)]
        events = [event_from_row(row) for row in conn.execute(f"SELECT * FROM events {event_where} ORDER BY at", params)]
        # Wellbeing is intentionally NOT scoped to the requesting device: the
        # desktop pulls the *phone's* usage. `since` (on updated_at) keeps
        # incremental pulls cheap once a baseline has been fetched.
        if since:
            wb_rows = conn.execute(
                "SELECT * FROM wellbeing_sessions WHERE COALESCE(updated_at, date) > ? "
                "ORDER BY date DESC, minutes DESC LIMIT 500",
                (since,),
            )
        else:
            wb_rows = conn.execute(
                "SELECT * FROM wellbeing_sessions ORDER BY date DESC, minutes DESC LIMIT 500"
            )
        wellbeing = [wellbeing_from_row(row) for row in wb_rows]
    return {
        "server_time": now_iso(),
        "routines": routines,
        "objectives": objectives,
        "tasks": tasks,
        "notes": notes,
        "events": events,
        "wellbeing": wellbeing,
    }


@app.post("/sync/push")
def push_sync(payload: SyncPush, device: Device = Depends(current_device)) -> dict[str, Any]:
    ids: dict[str, list[str]] = {"routines": [], "objectives": [], "tasks": [], "notes": [], "events": [], "wellbeing": []}
    with db() as conn:
        for item in payload.routines:
            ids["routines"].append(upsert_routine(conn, item))
        for item in payload.objectives:
            ids["objectives"].append(upsert_objective(conn, item))
        for item in payload.tasks:
            ids["tasks"].append(upsert_task(conn, item))
        for item in payload.notes:
            ids["notes"].append(upsert_note(conn, device.id, item))
        for item in payload.events:
            ids["events"].append(insert_event(conn, device.id, item))
        for item in payload.wellbeing:
            ids["wellbeing"].append(upsert_wellbeing(conn, device.id, item))
    return {"ok": True, "server_time": now_iso(), "ids": ids}


@app.get("/routine/today")
def get_today_routine(day: str | None = Query(default=None), device: Device = Depends(current_device)) -> dict[str, Any]:
    day = day or today_iso()
    with db() as conn:
        row = conn.execute("SELECT * FROM routines WHERE date = ? ORDER BY updated_at DESC LIMIT 1", (day,)).fetchone()
    if row:
        return routine_from_row(row)
    return {
        "id": None,
        "date": day,
        "name": "Daily routine",
        "wake_time": "07:00",
        "sleep_time": "23:30",
        "objective_id": None,
        "linked_task_id": None,
        "payload": {"source": "default"},
        "updated_at": now_iso(),
    }


@app.put("/routine/today")
def put_today_routine(payload: RoutineIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    payload.date = payload.date or today_iso()
    with db() as conn:
        routine_id = upsert_routine(conn, payload)
        row = conn.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
    return routine_from_row(row)


@app.get("/objectives")
def list_objectives(device: Device = Depends(current_device)) -> list[dict[str, Any]]:
    with db() as conn:
        return [objective_from_row(row) for row in conn.execute("SELECT * FROM objectives ORDER BY updated_at DESC LIMIT 200")]


@app.post("/objectives")
def save_objective(payload: ObjectiveIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        objective_id = upsert_objective(conn, payload)
        row = conn.execute("SELECT * FROM objectives WHERE id = ?", (objective_id,)).fetchone()
    return objective_from_row(row)


@app.patch("/objectives/{objective_id}")
def patch_objective(objective_id: str, payload: dict[str, Any], device: Device = Depends(current_device)) -> dict[str, Any]:
    allowed = {"title", "kind", "status", "linked_task_id", "routine_id", "due_date"}
    updates = {key: value for key, value in payload.items() if key in allowed}
    if "payload" in payload:
        updates["payload_json"] = json_dump(payload["payload"])
    if not updates:
        raise HTTPException(400, "No valid fields to update")
    updates["updated_at"] = now_iso()
    sql = ", ".join(f"{key} = ?" for key in updates)
    with db() as conn:
        conn.execute(f"UPDATE objectives SET {sql} WHERE id = ?", (*updates.values(), objective_id))
        row = conn.execute("SELECT * FROM objectives WHERE id = ?", (objective_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Objective not found")
    return objective_from_row(row)


@app.get("/tasks")
def list_tasks(device: Device = Depends(current_device)) -> list[dict[str, Any]]:
    with db() as conn:
        return [task_from_row(row) for row in conn.execute("SELECT * FROM tasks ORDER BY updated_at DESC LIMIT 200")]


@app.post("/tasks")
def save_task(payload: TaskIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        task_id = upsert_task(conn, payload)
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return task_from_row(row)


@app.delete("/tasks/{task_id}")
def delete_task(task_id: str, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        cur = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    if cur.rowcount == 0:
        raise HTTPException(404, "Task not found")
    return {"ok": True, "deleted": task_id}


@app.get("/notes")
def list_notes(
    limit: int = Query(default=60, ge=1, le=200),
    device: Device = Depends(current_device),
) -> list[dict[str, Any]]:
    with db() as conn:
        return [
            note_from_row(row)
            for row in conn.execute("SELECT * FROM notes ORDER BY updated_at DESC LIMIT ?", (limit,))
        ]


@app.post("/notes")
def save_note(payload: NoteIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    payload.source = payload.source or device.type or "mobile"
    with db() as conn:
        note_id = upsert_note(conn, device.id, payload)
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    return note_from_row(row)


@app.delete("/notes/{note_id}")
def delete_note(note_id: str, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        cur = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
    if cur.rowcount == 0:
        raise HTTPException(404, "Note not found")
    return {"ok": True, "deleted": note_id}


@app.post("/events")
def save_event(payload: EventIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    with db() as conn:
        event_id = insert_event(conn, device.id, payload)
        row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
    return event_from_row(row)


@app.post("/wellbeing")
def save_wellbeing(payload: list[WellbeingSessionIn], device: Device = Depends(current_device)) -> dict[str, Any]:
    ids: list[str] = []
    with db() as conn:
        for item in payload:
            ids.append(upsert_wellbeing(conn, device.id, item))
    return {"ok": True, "ids": ids}


@app.post("/close-reasons")
def save_close_reason(payload: EventIn, device: Device = Depends(current_device)) -> dict[str, Any]:
    if payload.kind == "close_reason":
        event = payload
    else:
        event = EventIn(id=payload.id, kind="close_reason", at=payload.at, payload=payload.payload)
    with db() as conn:
        event_id = insert_event(conn, device.id, event)
        row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
    return event_from_row(row)


def parse_hhmm(value: str | None) -> time | None:
    if not value:
        return None
    try:
        hour, minute = value.split(":", 1)
        return time(hour=int(hour), minute=int(minute))
    except ValueError:
        return None


@app.get("/reminders/due")
def due_reminders(device: Device = Depends(current_device)) -> list[dict[str, Any]]:
    """What deserves the user's attention right now.

    - Wake reminder: from wake time until wake+4h, unless wake_done was logged.
      Falls back to the default routine when the desktop hasn't pushed one, so
      a fresh pairing still gets morning/night nudges.
    - Sleep reminder: from sleep time until 04:00, unless sleep_done was logged.
    - Tasks: anything due today (flagged `overdue` once past-due). Naive and
      timezone-tolerant: compares the date part for "today", full ISO for
      overdue.
    """
    reminders: list[dict[str, Any]] = []
    today = today_iso()
    now_local = datetime.now(USER_TZ)
    now_min = now_local.hour * 60 + now_local.minute
    with db() as conn:
        routine = conn.execute("SELECT * FROM routines WHERE date = ? ORDER BY updated_at DESC LIMIT 1", (today,)).fetchone()
        recent_events = {
            row["kind"]
            for row in conn.execute(
                "SELECT kind FROM events WHERE at >= ?",
                (datetime.combine(now_local.date(), time.min).isoformat(),),
            )
        }
        open_tasks = [
            task_from_row(row)
            for row in conn.execute(
                "SELECT * FROM tasks WHERE status != 'done' AND due_at IS NOT NULL ORDER BY due_at LIMIT 40"
            )
        ]

    routine_data = routine_from_row(routine) if routine else {
        "id": None, "date": today, "name": "Daily routine",
        "wake_time": "07:00", "sleep_time": "23:30",
        "payload": {"source": "default"},
    }
    wake = parse_hhmm(routine_data.get("wake_time"))
    sleep = parse_hhmm(routine_data.get("sleep_time"))
    if wake and "wake_done" not in recent_events:
        wake_min = wake.hour * 60 + wake.minute
        if wake_min <= now_min <= wake_min + 240:
            reminders.append({"kind": "wake", "title": "Morning check-in - open today's plan", "routine": routine_data})
    if sleep and "sleep_done" not in recent_events:
        sleep_min = sleep.hour * 60 + sleep.minute
        # Window wraps past midnight: sleep..23:59 plus 00:00..04:00.
        if now_min >= sleep_min or now_min <= 240:
            reminders.append({"kind": "sleep", "title": "Night wind-down - wrap up cleanly", "routine": routine_data})

    now_full = now_local.replace(tzinfo=None).isoformat(timespec="seconds")
    for task in open_tasks:
        due_at = str(task.get("due_at") or "")
        if not due_at:
            continue
        due_day = due_at[:10]
        if due_day > today:
            continue
        overdue = due_day < today or (len(due_at) > 10 and due_at[:19] < now_full)
        reminders.append({
            "kind": "task",
            "title": task["title"],
            "overdue": overdue,
            "due_at": due_at,
            "task": task,
        })
    return reminders
