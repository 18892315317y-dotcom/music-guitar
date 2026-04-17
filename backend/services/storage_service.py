import json
import sqlite3
from pathlib import Path
from threading import Lock

from schemas.storage_req import StorageSnapshot

_DB_LOCK = Lock()
_BASE_DIR = Path(__file__).resolve().parents[1]
_DB_PATH = _BASE_DIR / "data" / "app_state.db"


def _connect() -> sqlite3.Connection:
    _DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_storage_db() -> None:
    with _DB_LOCK, _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS app_snapshot (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                history_json TEXT NOT NULL,
                favorite_json TEXT NOT NULL,
                logs_json TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """
        )
        conn.execute(
            """
            INSERT INTO app_snapshot (id, history_json, favorite_json, logs_json)
            VALUES (1, '[]', '[]', '[]')
            ON CONFLICT(id) DO NOTHING
            """
        )
        conn.commit()


def load_snapshot() -> StorageSnapshot:
    init_storage_db()
    with _DB_LOCK, _connect() as conn:
        row = conn.execute(
            "SELECT history_json, favorite_json, logs_json FROM app_snapshot WHERE id = 1"
        ).fetchone()
        if row is None:
            return StorageSnapshot()
        return StorageSnapshot(
            history_items=json.loads(row["history_json"] or "[]"),
            favorite_items=json.loads(row["favorite_json"] or "[]"),
            runtime_logs=json.loads(row["logs_json"] or "[]"),
        )


def save_snapshot(snapshot: StorageSnapshot) -> StorageSnapshot:
    init_storage_db()
    with _DB_LOCK, _connect() as conn:
        conn.execute(
            """
            UPDATE app_snapshot
            SET history_json = ?, favorite_json = ?, logs_json = ?, updated_at = datetime('now')
            WHERE id = 1
            """,
            (
                json.dumps([item.model_dump() for item in snapshot.history_items], ensure_ascii=False),
                json.dumps([item.model_dump() for item in snapshot.favorite_items], ensure_ascii=False),
                json.dumps([item.model_dump() for item in snapshot.runtime_logs], ensure_ascii=False),
            ),
        )
        conn.commit()
    return snapshot
