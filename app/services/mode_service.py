"""Execution mode engine (SIMULATION vs SUNAT) and sunat_logs audit trail."""

import sqlite3
from typing import Optional

from app.db import get_connection

VALID_MODES: tuple[str, str] = ("SUNAT", "SIMULATION")
DEFAULT_MODE: str = "SUNAT"
SETTINGS_KEY: str = "execution_mode"


def normalize_mode(mode: Optional[str]) -> str:
    """Validate and normalize execution mode to 'SIMULATION' or 'SUNAT'."""
    if mode is None or not isinstance(mode, str):
        raise ValueError("Modo inválido. Valores permitidos: SIMULATION, SUNAT.")
    cleaned = mode.strip().upper()
    if cleaned not in VALID_MODES:
        raise ValueError(f"Modo inválido '{mode}'. Valores permitidos: SIMULATION, SUNAT.")
    return cleaned


def log_sunat_action(
    conn: sqlite3.Connection,
    client_id: Optional[int],
    action: str,
    status: str,
    detail: str,
    ruc: Optional[str] = None,
) -> None:
    """Insert an audit row into sunat_logs mapping action -> notification_type and detail -> details."""
    resolved_ruc = ruc
    if resolved_ruc is None:
        if client_id is not None:
            row = conn.execute("SELECT ruc FROM clients WHERE id = ?", (client_id,)).fetchone()
            resolved_ruc = row["ruc"] if row else ""
        else:
            resolved_ruc = ""
    conn.execute(
        """
        INSERT INTO sunat_logs (client_id, ruc, status, notification_type, details)
        VALUES (?, ?, ?, ?, ?)
        """,
        (client_id, resolved_ruc, status, action, detail),
    )


def get_mode(db_path: Optional[str] = None) -> dict:
    """Fetch persistent execution mode from app_settings (seeding SIMULATION only if missing)."""
    conn = get_connection(db_path)
    try:
        row = conn.execute(
            "SELECT value, updated_at FROM app_settings WHERE key = ?",
            (SETTINGS_KEY,),
        ).fetchone()
        if not row:
            try:
                conn.execute(
                    "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)",
                    (SETTINGS_KEY, DEFAULT_MODE),
                )
                conn.commit()
                row = conn.execute(
                    "SELECT value, updated_at FROM app_settings WHERE key = ?",
                    (SETTINGS_KEY,),
                ).fetchone()
            except Exception:
                pass
        raw_val = row["value"] if row else DEFAULT_MODE
        mode = raw_val if raw_val in VALID_MODES else DEFAULT_MODE
        updated_at = str(row["updated_at"]) if row and row["updated_at"] is not None else ""
        return {
            "mode": mode,
            "is_simulation": mode == "SIMULATION",
            "updated_at": updated_at,
        }
    finally:
        conn.close()


def set_mode(mode: str, db_path: Optional[str] = None) -> dict:
    """Validate, persist execution mode in app_settings, and record audit entry in sunat_logs."""
    norm_mode = normalize_mode(mode)
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = CURRENT_TIMESTAMP
            """,
            (SETTINGS_KEY, norm_mode),
        )
        log_sunat_action(
            conn,
            None,
            "SYSTEM_MODE_CHANGE",
            "OK",
            f"Modo de ejecución cambiado a {norm_mode}",
            ruc="20603462476",
        )
        conn.commit()
        row = conn.execute(
            "SELECT value, updated_at FROM app_settings WHERE key = ?",
            (SETTINGS_KEY,),
        ).fetchone()
        updated_at = str(row["updated_at"]) if row and row["updated_at"] is not None else ""
        return {
            "mode": norm_mode,
            "is_simulation": norm_mode == "SIMULATION",
            "updated_at": updated_at,
        }
    finally:
        conn.close()


def resolve_mode(override: Optional[str] = None, db_path: Optional[str] = None) -> str:
    """Resolve effective execution mode from optional override or persistent app_settings."""
    if override is not None and str(override).strip() != "":
        return normalize_mode(override)
    return get_mode(db_path)["mode"]
