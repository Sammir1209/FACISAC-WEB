"""Gate 2 Challenger empirical & boundary probe tests for FACISAC-WEB.

Covers:
1. R1 BI/IGV consistency edge values, string/missing-montos resilience, -0.00 formatting,
   Turbo 100%-flagged skip (no UI fallback loop), and DNG-only SIRE summary.
2. R2/R3/R4 Backend isolation, empty/whitespace/spoofed emitter-config guards, 404 delete,
   exclude_ruc SQL injection/empty string safety, and app/db.py Postgres SQL translation.
3. Frontend/API contract verification against FastAPI registered routes and Estudio cleanup.
"""

import asyncio
import json
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from app import db as app_db  # noqa: E402
from app.state import RCE_JOBS  # noqa: E402
from main import app  # noqa: E402
from scripts import sunat_api_client  # noqa: E402
from scripts import sunat_rce_runner as rce_runner  # noqa: E402

FACISAC_RUC = "20603462476"
CLIENT_A_RUC = "20111111111"
CLIENT_B_RUC = "20222222222"


class _IsolatedDbBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_db_path = os.environ.get("FACISAC_DB_PATH")
        cls._orig_database_url = os.environ.get("DATABASE_URL")
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls.db_path = os.path.join(cls._tmpdir.name, "challenger_isolated.db")
        cls.evidencias_dir = os.path.join(cls._tmpdir.name, "evidencias")
        os.makedirs(cls.evidencias_dir, exist_ok=True)

    @classmethod
    def tearDownClass(cls):
        if cls._orig_db_path is None:
            os.environ.pop("FACISAC_DB_PATH", None)
        else:
            os.environ["FACISAC_DB_PATH"] = cls._orig_db_path
        if cls._orig_database_url is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = cls._orig_database_url
        cls._tmpdir.cleanup()

    def setUp(self):
        os.environ["FACISAC_DB_PATH"] = self.db_path
        os.environ.pop("DATABASE_URL", None)
        if os.path.exists(self.db_path):
            os.remove(self.db_path)
        app_db.init_schema(self.db_path)
        RCE_JOBS.clear()
        self._seed()
        self.client = TestClient(app)

    def _seed(self):
        conn = app_db.get_connection(self.db_path)
        try:
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime,
                 sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES
                (1, 'FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C.', ?, '6', 'GENERAL', 'GENERAL',
                 'FACISOL', 'FACIPASS', 'FACIAFP', 'AFPPASS', 1, 0.0, 1)
                """,
                (FACISAC_RUC,),
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime,
                 sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES
                (2, 'CLIENTE A S.A.C.', ?, '1', 'MYPE', 'MYPE',
                 'USERA', 'PASSA', 'AFPA', 'AFPPASSA', 1, 500.0, 1)
                """,
                (CLIENT_A_RUC,),
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime,
                 sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES
                (3, 'CLIENTE B E.I.R.L.', ?, '2', 'RER', 'MYPE',
                 'USERB', 'PASSB', '', '', 0, 300.0, 1)
                """,
                (CLIENT_B_RUC,),
            )
            self.facisac_id = conn.execute("SELECT id FROM clients WHERE ruc = ?", (FACISAC_RUC,)).fetchone()["id"]
            self.client_a_id = conn.execute("SELECT id FROM clients WHERE ruc = ?", (CLIENT_A_RUC,)).fetchone()["id"]
            self.client_b_id = conn.execute("SELECT id FROM clients WHERE ruc = ?", (CLIENT_B_RUC,)).fetchone()["id"]
            conn.commit()
        finally:
            conn.close()


class TestR1EdgeProbes(_IsolatedDbBase):
    def test_bi_igv_consistency_boundary_values(self):
        # Zero & negative zero
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(0.0, 0.0), (True, None))
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(-0.0, -0.0), (True, None))

        # 0.05 vs 0.051 threshold for BI without IGV
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(0.05, 0.0), (True, None))
        ok_051, r_051 = rce_runner.validate_rce_bi_igv_consistency(0.051, 0.0)
        self.assertFalse(ok_051)
        self.assertIn("BI_SIN_IGV", r_051)

        # Sub-unit edge cases: 0.50 vs 50.00 (bad) vs 0.99 vs 0.18 (valid 18%)
        ok_sub_bad, r_sub_bad = rce_runner.validate_rce_bi_igv_consistency(0.50, 50.00)
        self.assertFalse(ok_sub_bad)
        self.assertIn("RATIO_IGV_ANOMALO", r_sub_bad)
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(0.99, 0.18), (True, None))

        # Unit ratio boundary: 1.00 vs 0.049 (<5% bad) and 1.00 vs 0.251 (>25% bad)
        ok_low, r_low = rce_runner.validate_rce_bi_igv_consistency(1.00, 0.049)
        self.assertFalse(ok_low)
        self.assertIn("RATIO_IGV_ANOMALO", r_low)

        ok_high, r_high = rce_runner.validate_rce_bi_igv_consistency(1.00, 0.251)
        self.assertFalse(ok_high)
        self.assertIn("RATIO_IGV_ANOMALO", r_high)

        # Negative credit note (valid) vs negative inconsistent (opposite signs)
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(-15.04, -2.71), (True, None))
        ok_neg_bad, r_neg_bad = rce_runner.validate_rce_bi_igv_consistency(-100.00, 18.00)
        self.assertFalse(ok_neg_bad)
        self.assertIn("SIGNO_INCONSISTENTE", r_neg_bad)

    def test_put_payload_string_inputs_missing_montos_and_neg_zero_formatting(self):
        # String numeric inputs & missing 'montos' dict (top-level keys)
        rec_no_montos = {
            "id": "r-str",
            "numRuc": "20123456789",
            "codCar": "CAR_STR",
            "codTipoCDP": "07",
            "numSerieCDP": "FC01",
            "numCDP": "5",
            "fecEmision": "2026-11-12",
            "mtoBIGravadaDG": "-15.04",
            "mtoIGVDG": "-2.71",
            "mtoBIGravadaDNG": "15.04",
            "mtoIGVDNG": "2.71",
            "mtoTotalCP": "0.00",
        }
        payload = rce_runner._build_rce_put_payload(rec_no_montos, "202611")
        # -15.04 + 15.04 must format as "0.00", never "-0.00"
        self.assertEqual(payload["montos"]["mtoBIGravadaDG"], "0.00")
        self.assertEqual(payload["montos"]["mtoIGVDG"], "0.00")
        self.assertEqual(payload["montos"]["mtoBIGravadaDNG"], "0.00")
        self.assertEqual(payload["montos"]["mtoIGVDNG"], "0.00")
        self.assertEqual(payload["mtoBIGravadaDNG"], "0.00")
        self.assertEqual(payload["mtoIGVDNG"], "0.00")

        # Direct _fmt_num negative zero edge values
        self.assertEqual(rce_runner._fmt_num(-0.0), "0.00")
        self.assertEqual(rce_runner._fmt_num(-0.004), "0.00")
        self.assertEqual(rce_runner._fmt_num(-1e-12), "0.00")

    def test_turbo_skips_100pct_inconsistent_without_ui_fallback_or_crash(self):
        bad_records = [
            {
                "codCar": "CAR_ONLY_IGV",
                "codTipoCDP": "01",
                "numSerieCDP": "F001",
                "numCDP": "1",
                "montos": {"mtoBIGravadaDG": "0.00", "mtoIgvIpmDG": "18.00", "mtoTotalCp": "18.00"},
            },
            {
                "codCar": "CAR_ONLY_BI",
                "codTipoCDP": "01",
                "numSerieCDP": "F001",
                "numCDP": "2",
                "montos": {"mtoBIGravadaDG": 100.0, "mtoIgvIpmDG": 0.0, "mtoTotalCp": 100.0},
            },
        ]
        put_calls = []

        class FakeResp:
            def __init__(self, status_code, payload):
                self.status_code = status_code
                self._payload = payload
                self.content = json.dumps(payload).encode("utf-8")

            def json(self):
                return self._payload

            def raise_for_status(self):
                raise RuntimeError(f"HTTP {self.status_code}")

        class FakeAsyncClient:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def get(self, url, headers=None):
                return FakeResp(200, {"paginacion": {"totalRegistros": 2}, "registros": bad_records})

            async def put(self, url, headers=None, json=None):
                put_calls.append(json)
                return FakeResp(200, {"ok": True})

        job_state = {"logs": []}
        with patch("scripts.sunat_rce_runner.httpx.AsyncClient", FakeAsyncClient):
            ok_count, all_ok = asyncio.run(
                rce_runner._turbo_api_move_to_no_grav("Bearer tok", "202611", job_state)
            )

        self.assertEqual(ok_count, 0)
        self.assertTrue(all_ok)
        self.assertFalse(job_state["verified_zero"])
        self.assertTrue(job_state["needs_review"])
        self.assertEqual(job_state["flagged_count"], 2)
        self.assertEqual(job_state["to_edit"], 0)
        self.assertEqual(job_state["total_docs"], 2)
        self.assertEqual(put_calls, [])

        # Also verify full run_rce_flow_for_client does NOT enter UI fallback loop when all_ok is True
        class FakeLocator:
            def __init__(self, count_val=0, visible_val=False):
                self._count = count_val
                self._visible = visible_val
                self.first = self
                self.last = self

            def count(self):
                return self._count

            def is_visible(self):
                return self._visible

            def click(self, *args, **kwargs):
                return None

            def wait_for(self, *args, **kwargs):
                return None

            def select_option(self, *args, **kwargs):
                return None

        class FakeAppFrame:
            def locator(self, selector, **kwargs):
                if "ng-select" in selector or ".ng-option" in selector or selector == "select":
                    return FakeLocator(count_val=1, visible_val=True)
                return FakeLocator(count_val=0, visible_val=False)

            def get_by_text(self, *args, **kwargs):
                return FakeLocator(count_val=1, visible_val=True)

            def get_by_role(self, *args, **kwargs):
                return FakeLocator(count_val=1, visible_val=True)

            def evaluate(self, *args, **kwargs):
                return None

        class FakePage:
            url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
            frames = [FakeAppFrame()]

            def __init__(self):
                self._req_cbs = []

            def on(self, ev, cb):
                if ev == "request":
                    self._req_cbs.append(cb)

            def goto(self, *args, **kwargs):
                for cb in self._req_cbs:
                    rm = MagicMock()
                    rm.url = "https://api-sire.sunat.gob.pe/v1/test"
                    rm.headers = {"authorization": "Bearer tok"}
                    cb(rm)

            def wait_for_selector(self, *args, **kwargs):
                return None

            def fill(self, *args, **kwargs):
                return None

            def click(self, *args, **kwargs):
                return None

            def wait_for_timeout(self, *args, **kwargs):
                return None

            def wait_for_url(self, *args, **kwargs):
                return None

            def locator(self, *args, **kwargs):
                return FakeLocator(count_val=0, visible_val=False)

            def screenshot(self, path=None, full_page=True):
                if path:
                    with open(path, "wb") as f:
                        f.write(b"PNG")

        class FakeMgr:
            def __enter__(self):
                p = MagicMock()
                browser = MagicMock()
                ctx = MagicMock()
                ctx.new_page.return_value = FakePage()
                browser.new_context.return_value = ctx
                p.chromium.launch.return_value = browser
                return p

            def __exit__(self, *args):
                return False

        full_job = {"logs": []}
        with (
            patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir),
            patch("scripts.sunat_rce_runner.httpx.AsyncClient", FakeAsyncClient),
            patch("playwright.sync_api.sync_playwright", return_value=FakeMgr()),
            patch("scripts.sunat_rce_runner._find_next_taxed_row") as ui_scan_mock,
        ):
            rce_runner.run_rce_flow_for_client(self.client_a_id, "2026-11", full_job)

        ui_scan_mock.assert_not_called()
        self.assertEqual(full_job["status"], "DONE")
        self.assertEqual(full_job["flagged_count"], 2)
        conn = app_db.get_connection(self.db_path)
        try:
            edit = conn.execute("SELECT * FROM rce_edits WHERE client_id = ?", (self.client_a_id,)).fetchone()
            cl = conn.execute("SELECT needs_review FROM clients WHERE id = ?", (self.client_a_id,)).fetchone()
        finally:
            conn.close()
        self.assertEqual(edit["status"], "REVISION_MANUAL")
        self.assertEqual(edit["records_count"], 2)
        self.assertEqual(edit["records_edited"], 0)
        self.assertEqual(cl["needs_review"], 1)

    def test_fetch_sire_rce_summary_dng_only_amounts(self):
        def fake_get_json(url, _token):
            if "omisos/080000" in url:
                return {"ok": True, "data": [{"numEjercicio": 2026, "lisPeriodos": [{"perTributario": "202611"}]}]}
            if "omisos/140000" in url:
                return {"ok": True, "data": []}
            if "/rce/propuesta/web/propuestas/202611/resumen" in url:
                return {
                    "ok": True,
                    "data": {
                        "cntDocumentos": 4,
                        "mtoBIGravadaDG": 0,
                        "mtoIGVDG": 0,
                        "mtoBIGravadaDGNG": 0,
                        "mtoIGVDGNG": 0,
                        "mtoBIGravadaDNG": 400.0,
                        "mtoIGVDNG": 72.0,
                        "mtoTotalCP": 472.0,
                    },
                }
            return {"ok": False, "status_code": 404, "error": "HTTP 404"}

        with patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json):
            res = sunat_api_client.fetch_sire_rce_summary("tok", "202611")

        self.assertTrue(res["ok"])
        self.assertIsNotNone(res["summary"])
        self.assertEqual(res["summary"]["rce_count"], 4)
        self.assertEqual(res["summary"]["rce_base"], 400.0)
        self.assertEqual(res["summary"]["rce_igv"], 72.0)
        self.assertEqual(res["summary"]["rce_total"], 472.0)
        self.assertEqual(res["summary"]["igv_resultante"], -72.0)


class TestR2R3R4IsolationAndPostgresProbes(_IsolatedDbBase):
    def test_emitter_config_empty_whitespace_and_spoofing_guards(self):
        # Empty/whitespace ruc resolves cleanly to FACISAC without creating emitter_profile:
        r_empty = self.client.post(
            "/api/emitter-config?ruc=",
            json={"emitter_address": "Dir FACISAC Nueva"},
        )
        self.assertEqual(r_empty.status_code, 200)
        self.assertEqual(r_empty.json()["ruc"], FACISAC_RUC)

        r_ws = self.client.post(
            "/api/emitter-config?ruc=%20%20%20",
            json={"emitter_phone": "999000111"},
        )
        self.assertEqual(r_ws.status_code, 200)
        self.assertEqual(r_ws.json()["ruc"], FACISAC_RUC)

        # Spoofing body emitter_ruc without ?ruc= must NOT touch FACISAC
        r_spoof = self.client.post(
            "/api/emitter-config",
            json={
                "emitter_ruc": CLIENT_A_RUC,
                "emitter_logo_url": "data:image/png;base64,CLIENT_A_SPOOF",
                "emitter_address": "Av. Alfa 999",
            },
        )
        self.assertEqual(r_spoof.status_code, 200)
        self.assertEqual(r_spoof.json()["ruc"], CLIENT_A_RUC)

        # Client B isolation + FACISAC remains untouched
        r_b = self.client.post(
            f"/api/emitter-config?ruc={CLIENT_B_RUC}",
            json={
                "emitter_ruc": FACISAC_RUC,  # body tries to spoof FACISAC while ?ruc=CLIENT_B
                "emitter_logo_url": "data:image/png;base64,CLIENT_B_LOGO",
            },
        )
        self.assertEqual(r_b.status_code, 200)
        self.assertEqual(r_b.json()["ruc"], CLIENT_B_RUC)

        cfg_a = self.client.get(f"/api/emitter-config?ruc={CLIENT_A_RUC}").json()
        cfg_b = self.client.get(f"/api/emitter-config?ruc={CLIENT_B_RUC}").json()
        cfg_fac = self.client.get(f"/api/emitter-config?ruc={FACISAC_RUC}").json()

        self.assertEqual(cfg_a["emitter_logo_url"], "data:image/png;base64,CLIENT_A_SPOOF")
        self.assertEqual(cfg_b["emitter_ruc"], CLIENT_B_RUC)
        self.assertEqual(cfg_b["emitter_logo_url"], "data:image/png;base64,CLIENT_B_LOGO")
        self.assertEqual(cfg_fac["emitter_logo_url"], "/static/logo_facisac.png")
        self.assertEqual(cfg_fac["emitter_address"], "Dir FACISAC Nueva")
        self.assertEqual(cfg_fac["emitter_phone"], "999000111")

        # Verify no empty emitter_profile: key was created
        conn = app_db.get_connection(self.db_path)
        try:
            bad_keys = conn.execute(
                "SELECT key FROM app_settings WHERE key IN ('emitter_profile:', 'emitter_profile: ')"
            ).fetchall()
        finally:
            conn.close()
        self.assertEqual(bad_keys, [])

    def test_whitespace_query_param_with_body_emitter_ruc_probe(self):
        # Probe: what if caller sends ?ruc=%20%20%20 WITH {"emitter_ruc": CLIENT_A_RUC} in body?
        # Wait: check whether FACISAC gets overwritten or Client A receives it
        fac_before = self.client.get(f"/api/emitter-config?ruc={FACISAC_RUC}").json()
        resp = self.client.post(
            "/api/emitter-config?ruc=%20%20%20",
            json={"emitter_ruc": CLIENT_A_RUC, "emitter_logo_url": "data:image/png;base64,WS_TEST"},
        )
        self.assertEqual(resp.status_code, 200)
        fac_after = self.client.get(f"/api/emitter-config?ruc={FACISAC_RUC}").json()
        # Documented behavior check:
        # In system.py: target_ruc = (ruc or data.get("ruc") or data.get("emitter_ruc") or FACISAC_RUC).strip() or FACISAC_RUC
        # If ruc="   ", (ruc or ...) evaluates to "   " -> strips to "" -> falls back to FACISAC_RUC!
        # Let's assert whether FACISAC stayed intact OR flag if whitespace ruc bypassed body emitter_ruc!
        self.assertEqual(
            fac_after["emitter_logo_url"],
            fac_before["emitter_logo_url"],
            msg=f"BUG: whitespace ?ruc=%20%20%20 caused body emitter_ruc={CLIENT_A_RUC} to overwrite FACISAC logo!",
        )

    def test_delete_nonexistent_invoice_returns_404(self):
        resp = self.client.delete("/api/invoices/9999999")
        self.assertEqual(resp.status_code, 404)

    def test_exclude_ruc_empty_whitespace_and_sqli_safety(self):
        for bad_excl in ["", "   ", "20603462476' OR '1'='1", "'; DROP TABLE clients; --"]:
            r_cli = self.client.get("/api/clients", params={"active_filter": "ALL", "exclude_ruc": bad_excl})
            self.assertEqual(r_cli.status_code, 200)
            rucs = {c["ruc"] for c in r_cli.json()}
            self.assertIn(FACISAC_RUC, rucs)
            self.assertIn(CLIENT_A_RUC, rucs)

            r_dash = self.client.get("/api/dashboard", params={"exclude_ruc": bad_excl})
            self.assertEqual(r_dash.status_code, 200)
            self.assertEqual(r_dash.json()["total_clients"], 3)

            r_chk = self.client.get("/api/checklist", params={"exclude_ruc": bad_excl})
            self.assertEqual(r_chk.status_code, 200)
            self.assertEqual(len(r_chk.json()), 3)

            r_fv = self.client.get("/api/fv3800", params={"exclude_ruc": bad_excl})
            self.assertEqual(r_fv.status_code, 200)
            self.assertEqual(len(r_fv.json()), 3)

            r_mat = self.client.get("/api/rapifac/clients-api-matrix", params={"exclude_ruc": bad_excl})
            self.assertEqual(r_mat.status_code, 200)
            self.assertEqual(len(r_mat.json()["clients"]), 3)

            r_afp = self.client.get("/api/afp/clients-afp-matrix", params={"exclude_ruc": bad_excl})
            self.assertEqual(r_afp.status_code, 200)
            self.assertEqual(r_afp.json()["total"], 2)

    def test_postgres_sql_translation_and_cursor_wrapper(self):
        # 1. ? -> %s outside single quotes, preserved inside quotes
        sql1 = "SELECT * FROM clients WHERE ruc = ? AND notes != '¿Qué?'"
        self.assertEqual(
            app_db._translate_sql_to_pg(sql1),
            "SELECT * FROM clients WHERE ruc = %s AND notes != '¿Qué?'",
        )

        # 2. INSERT OR IGNORE -> INSERT INTO ... ON CONFLICT DO NOTHING
        sql2 = "INSERT OR IGNORE INTO monthly_compliance (client_id, period) VALUES (?, ?)"
        self.assertEqual(
            app_db._translate_sql_to_pg(sql2),
            "INSERT INTO monthly_compliance (client_id, period) VALUES (%s, %s) ON CONFLICT DO NOTHING",
        )

        # 3. _PgCursorWrapper adds RETURNING id for regular inserts and captures lastrowid
        fake_pg_cur = MagicMock()
        fake_pg_cur.fetchone.return_value = (42,)
        wrapper = app_db._PgCursorWrapper(fake_pg_cur)
        wrapper.execute("INSERT INTO invoices (emitter_ruc) VALUES (?)", ("20603462476",))
        fake_pg_cur.execute.assert_called_once_with(
            "INSERT INTO invoices (emitter_ruc) VALUES (%s) RETURNING id",
            ("20603462476",),
        )
        self.assertEqual(wrapper.lastrowid, 42)

        # 4. _PgCursorWrapper does NOT append RETURNING id for app_settings or ON CONFLICT
        fake_pg_cur2 = MagicMock()
        wrapper2 = app_db._PgCursorWrapper(fake_pg_cur2)
        wrapper2.execute("INSERT INTO app_settings (key, value) VALUES (?, ?)", ("k", "v"))
        fake_pg_cur2.execute.assert_called_once_with(
            "INSERT INTO app_settings (key, value) VALUES (%s, %s)",
            ("k", "v"),
        )


class TestFrontendApiContract(unittest.TestCase):
    def test_all_frontend_api_calls_match_registered_fastapi_routes(self):
        # Build list of (path, methods, query_param_names, regex) from FastAPI OpenAPI schema
        openapi_paths = app.openapi().get("paths", {})
        route_specs = []
        for path, ops in openapi_paths.items():
            if not path.startswith("/api/"):
                continue
            methods_map = {}
            for method_name, spec in ops.items():
                m_upper = method_name.upper()
                if m_upper in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                    q_params = {
                        p["name"]
                        for p in spec.get("parameters", [])
                        if p.get("in") == "query"
                    }
                    methods_map[m_upper] = q_params
            regex_str = "^" + re.sub(r"\{[^}]+\}", r"[^/]+", path) + "$"
            route_specs.append((path, methods_map, re.compile(regex_str)))

        frontend_src = Path(PROJECT_ROOT) / "frontend" / "src"
        self.assertTrue(frontend_src.exists())

        api_call_re = re.compile(r"""["'`]((?:/api/)[^"'`\s?]+)(?:\?([^"'`]*))?["'`]""")
        method_re = re.compile(r"""method\s*:\s*["'](GET|POST|PUT|PATCH|DELETE)["']""")
        found_calls = []
        for ts_file in frontend_src.rglob("*.ts*"):
            content = ts_file.read_text(encoding="utf-8")
            rel = str(ts_file.relative_to(frontend_src))
            for match in api_call_re.finditer(content):
                raw_path = match.group(1)
                raw_qs = match.group(2) or ""
                norm_path = re.sub(r"\$\{[^}]+\}", "PLACEHOLDER", raw_path)
                # Infer method from nearby context if explicitly specified, else GET
                ctx_window = content[match.end():match.end() + 140]
                m_hit = method_re.search(ctx_window)
                http_method = m_hit.group(1) if m_hit else "GET"
                qs_keys = set()
                for part in raw_qs.split("&"):
                    if "=" in part:
                        k = part.split("=", 1)[0].strip()
                        if k and "${" not in k:
                            qs_keys.add(k)
                found_calls.append((rel, http_method, norm_path, qs_keys))

        self.assertGreater(len(found_calls), 20)
        unmatched = []
        method_mismatch = []
        param_mismatch = []
        for rel_file, http_method, norm_path, qs_keys in found_calls:
            matched_specs = [spec for spec in route_specs if spec[2].match(norm_path)]
            if not matched_specs:
                unmatched.append((rel_file, http_method, norm_path))
                continue
            # Check method & query param names
            spec_path, methods_map, _ = matched_specs[0]
            if http_method not in methods_map:
                method_mismatch.append((rel_file, http_method, norm_path, list(methods_map.keys())))
            else:
                valid_q = methods_map[http_method]
                unknown_q = qs_keys - valid_q
                if unknown_q:
                    param_mismatch.append((rel_file, http_method, spec_path, sorted(unknown_q), sorted(valid_q)))

        self.assertEqual(unmatched, [], msg=f"Unmatched frontend /api/ paths: {unmatched}")
        self.assertEqual(method_mismatch, [], msg=f"HTTP method mismatches: {method_mismatch}")
        self.assertEqual(param_mismatch, [], msg=f"Unknown query params in frontend calls: {param_mismatch}")

    def test_estudio_layout_cleanup_and_legacy_html_deleted(self):
        layout_file = Path(PROJECT_ROOT) / "frontend" / "src" / "app" / "estudio" / "layout.tsx"
        text = layout_file.read_text(encoding="utf-8")
        # Extract NAV_GROUPS array section to verify sidebar navigation items
        nav_section = text.split("export default function EstudioLayout")[0]
        for forbidden in [
            "Edición RCE",
            "Posibles Clientes",
            "SIRE Automático",
            "Facturador Electrónico",
            "Centro AFPnet",
        ]:
            self.assertNotIn(forbidden, nav_section)

        legacy_html = Path(PROJECT_ROOT) / "templates" / "index.html"
        self.assertFalse(legacy_html.exists(), "templates/index.html must be deleted")


if __name__ == "__main__":
    unittest.main()
