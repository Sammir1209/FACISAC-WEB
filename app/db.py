"""Centralized SQLite database connection and non-destructive schema management."""

import os
import sqlite3
from typing import Optional

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB_PATH = os.path.join(PROJECT_ROOT, "facisac.db")

CLIENTS_MIGRATION_COLUMNS: list[tuple[str, str]] = [
    ("monthly_fee", "REAL DEFAULT 0"),
    ("is_active", "INTEGER DEFAULT 1"),
    ("needs_review", "INTEGER DEFAULT 0"),
]

INVOICES_MIGRATION_COLUMNS: list[tuple[str, str]] = [
    ("client_doc_type", "TEXT DEFAULT '6'"),
    ("unit_measure", "TEXT DEFAULT 'ZZ'"),
    ("tax_type", "TEXT DEFAULT 'GRAVADO'"),
    ("op_exonerada", "REAL DEFAULT 0"),
    ("op_inafecta", "REAL DEFAULT 0"),
    ("discount_total", "REAL DEFAULT 0"),
    ("detraccion_code", "TEXT DEFAULT ''"),
    ("detraccion_pct", "REAL DEFAULT 0"),
    ("detraccion_amount", "REAL DEFAULT 0"),
    ("retencion_amount", "REAL DEFAULT 0"),
    ("credit_note_ref_serie", "TEXT DEFAULT ''"),
    ("credit_note_ref_corr", "INTEGER DEFAULT 0"),
    ("credit_note_reason", "TEXT DEFAULT ''"),
    ("amount_in_words", "TEXT DEFAULT ''"),
    ("hash_summary", "TEXT DEFAULT ''"),
    ("execution_mode", "TEXT DEFAULT 'SIMULATION'"),
    ("design_theme", "TEXT DEFAULT 'FACISAC_EJECUTIVO'"),
]

SUNAT_API_MIGRATION_COLUMNS: list[tuple[str, str]] = [
    ("app_name", "TEXT DEFAULT ''"),
    ("scopes_json", "TEXT DEFAULT '[]'"),
    ("oauth_status", "TEXT DEFAULT 'PENDIENTE'"),
    ("last_token_check", "TEXT DEFAULT ''"),
    ("last_error", "TEXT DEFAULT ''"),
]

RCE_EDITS_MIGRATION_COLUMNS: list[tuple[str, str]] = [
    ("flagged_docs_json", "TEXT DEFAULT '[]'"),
]


def is_postgres() -> bool:
    return bool(os.environ.get("DATABASE_URL", "").strip())


class _PgRow(dict):
    """Drop-in replacement for sqlite3.Row supporting dict(row), row['col'], and row[0]."""

    def __getitem__(self, key):
        if isinstance(key, int):
            return list(self.values())[key]
        return super().__getitem__(key)


def _translate_sql_to_pg(sql: str) -> str:
    s = sql.strip()
    # Translate INSERT OR IGNORE INTO ... -> INSERT INTO ... ON CONFLICT DO NOTHING
    upper = s.upper()
    if upper.startswith("INSERT OR IGNORE INTO "):
        s = "INSERT INTO " + s[len("INSERT OR IGNORE INTO "):]
        if "ON CONFLICT" not in s.upper():
            s += " ON CONFLICT DO NOTHING"
    # Replace ? placeholders with %s outside single-quoted literals
    out = []
    in_quote = False
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == "'":
            in_quote = not in_quote
            out.append(ch)
        elif ch == "?" and not in_quote:
            out.append("%s")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


class _PgCursorWrapper:
    def __init__(self, cur):
        self._cur = cur
        self.lastrowid = None

    def execute(self, sql: str, params=()):
        pg_sql = _translate_sql_to_pg(sql)
        upper = pg_sql.strip().upper()
        returning_id = (
            upper.startswith("INSERT INTO ")
            and "RETURNING " not in upper
            and "ON CONFLICT" not in upper
            and not upper.startswith("INSERT INTO APP_SETTINGS")
        )
        if returning_id:
            try:
                self._cur.execute(pg_sql + " RETURNING id", params or ())
                row = self._cur.fetchone()
                self.lastrowid = row[0] if row else None
                return self
            except Exception:
                pass
        self._cur.execute(pg_sql, params or ())
        return self

    def fetchone(self):
        row = self._cur.fetchone()
        if row is None:
            return None
        cols = [d[0] for d in self._cur.description]
        return _PgRow(zip(cols, row))

    def fetchall(self):
        rows = self._cur.fetchall()
        if not rows:
            return []
        cols = [d[0] for d in self._cur.description]
        return [_PgRow(zip(cols, r)) for r in rows]


class _PgConnWrapper:
    def __init__(self, pg_conn):
        self._conn = pg_conn

    def cursor(self):
        return _PgCursorWrapper(self._conn.cursor())

    def execute(self, sql: str, params=()):
        cur = self.cursor()
        cur.execute(sql, params)
        return cur

    def commit(self):
        self._conn.commit()

    def close(self):
        self._conn.close()


def get_db_path(db_path: Optional[str] = None) -> str:
    """Resolve SQLite path: explicit arg -> FACISAC_DB_PATH env -> <project_root>/facisac.db."""
    if db_path:
        return db_path
    env_path = os.environ.get("FACISAC_DB_PATH", "").strip()
    if env_path:
        return env_path
    return DEFAULT_DB_PATH


def get_connection(db_path: Optional[str] = None):
    """Open Supabase PostgreSQL connection if DATABASE_URL is set, otherwise local SQLite."""
    db_url = os.environ.get("DATABASE_URL", "").strip()
    if db_url and not db_path:
        import psycopg

        pg_conn = psycopg.connect(db_url)
        return _PgConnWrapper(pg_conn)

    resolved = get_db_path(db_path)
    if resolved != ":memory:":
        parent = os.path.dirname(os.path.abspath(resolved))
        if parent:
            os.makedirs(parent, exist_ok=True)
    conn = sqlite3.connect(resolved, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    if resolved != ":memory:":
        try:
            conn.execute("PRAGMA journal_mode = WAL")
        except sqlite3.OperationalError:
            pass
    return conn


def _ensure_columns(conn: sqlite3.Connection, table_name: str, columns: list[tuple[str, str]]) -> None:
    existing_cols = {row[1] for row in conn.execute(f"PRAGMA table_info({table_name})").fetchall()}
    for col_name, col_def in columns:
        if col_name not in existing_cols:
            conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}")


def init_schema(db_path: Optional[str] = None) -> None:
    """Idempotently create all tables, run safe ALTER TABLE migrations, and seed app_settings."""
    if is_postgres() and not db_path:
        # Las tablas ya están gestionadas en Supabase PostgreSQL; asegurar setting inicial y migraciones de columnas
        conn = get_connection()
        try:
            conn.execute(
                "INSERT INTO app_settings (key, value) VALUES ('execution_mode', 'SIMULATION') ON CONFLICT (key) DO NOTHING"
            )
            conn.execute(
                "ALTER TABLE rce_edits ADD COLUMN IF NOT EXISTS flagged_docs_json TEXT DEFAULT '[]'"
            )
            conn.commit()
        finally:
            conn.close()
        return

    conn = get_connection(db_path)
    try:
        cur = conn.cursor()

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS clients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_num INTEGER,
                business_name TEXT NOT NULL,
                ruc TEXT UNIQUE NOT NULL,
                last_digit TEXT,
                tax_regime TEXT,
                labor_regime TEXT DEFAULT 'MYPE',
                sunat_user TEXT,
                sunat_pass TEXT,
                sunat_send_code TEXT,
                afp_user TEXT,
                afp_pass TEXT,
                has_afp INTEGER DEFAULT 0,
                notes TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                monthly_fee REAL DEFAULT 0,
                is_active INTEGER DEFAULT 1,
                needs_review INTEGER DEFAULT 0
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS expense_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                name TEXT NOT NULL,
                amount REAL NOT NULL DEFAULT 0,
                sort_order INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS fv3800_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER UNIQUE NOT NULL,
                period TEXT DEFAULT '2025-09',
                status TEXT DEFAULT 'PENDIENTE',
                beneficiaries_json TEXT DEFAULT '[]',
                notes TEXT DEFAULT '',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(client_id) REFERENCES clients(id)
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                emitter_ruc TEXT NOT NULL DEFAULT '20603462476',
                doc_type TEXT NOT NULL DEFAULT '01',
                serie TEXT NOT NULL DEFAULT 'F001',
                correlative INTEGER NOT NULL DEFAULT 1,
                client_ruc TEXT NOT NULL,
                client_name TEXT NOT NULL,
                client_address TEXT DEFAULT '',
                issue_date TEXT NOT NULL,
                currency TEXT DEFAULT 'PEN',
                payment_method TEXT DEFAULT 'Contado',
                items_json TEXT NOT NULL DEFAULT '[]',
                op_gravada REAL DEFAULT 0,
                igv REAL DEFAULT 0,
                total REAL DEFAULT 0,
                status TEXT DEFAULT 'EMITIDO_LOCAL',
                notes TEXT DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS monthly_compliance (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER,
                period TEXT,
                sire_status TEXT DEFAULT 'PENDIENTE',
                pdt_status TEXT DEFAULT 'PENDIENTE',
                plame_status TEXT DEFAULT 'PENDIENTE',
                afp_status TEXT DEFAULT 'PENDIENTE',
                payment_status TEXT DEFAULT 'PENDIENTE',
                observations TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (client_id) REFERENCES clients(id),
                UNIQUE(client_id, period)
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS prospects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                estimated_fee TEXT,
                notes TEXT,
                status TEXT DEFAULT 'POR_CONTACTAR',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS rce_edits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER,
                period TEXT,
                records_count INTEGER DEFAULT 0,
                records_edited INTEGER DEFAULT 0,
                screenshot_file TEXT,
                notes TEXT,
                status TEXT DEFAULT 'COMPLETADO',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(client_id) REFERENCES clients(id)
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS sunat_api_config (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ruc TEXT UNIQUE NOT NULL,
                label TEXT,
                client_id TEXT,
                client_secret TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS sunat_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER,
                ruc TEXT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                status TEXT,
                notification_type TEXT,
                details TEXT
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS tax_deadlines (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT,
                code TEXT,
                last_digit TEXT,
                period TEXT,
                due_date TEXT
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS tax_liquidations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER,
                period TEXT,
                regime TEXT,
                sales_net REAL,
                purchases_net REAL,
                debit_igv REAL,
                credit_igv REAL,
                igv_to_pay REAL,
                renta_rate REAL,
                renta_to_pay REAL,
                total_tax REAL,
                result_json TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS sire_proposals_cache (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_ruc TEXT NOT NULL,
                period TEXT NOT NULL,
                libro TEXT NOT NULL,
                summary_json TEXT NOT NULL DEFAULT '{}',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(client_ruc, period, libro)
            )
            """
        )

        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS afp_afiliados (
                dni TEXT PRIMARY KEY,
                nombre_completo TEXT DEFAULT '',
                afp_id TEXT NOT NULL,
                afp_nombre TEXT NOT NULL,
                cuspp TEXT NOT NULL,
                tipo_comision TEXT DEFAULT 'COMISIÓN MIXTA',
                fecha_afiliacion TEXT DEFAULT '',
                situacion TEXT DEFAULT 'ACTIVO',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        _ensure_columns(conn, "clients", CLIENTS_MIGRATION_COLUMNS)
        _ensure_columns(conn, "invoices", INVOICES_MIGRATION_COLUMNS)
        _ensure_columns(conn, "sunat_api_config", SUNAT_API_MIGRATION_COLUMNS)
        _ensure_columns(conn, "rce_edits", RCE_EDITS_MIGRATION_COLUMNS)

        cur.execute(
            "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('execution_mode', 'SUNAT')"
        )

        conn.commit()
    finally:
        conn.close()
