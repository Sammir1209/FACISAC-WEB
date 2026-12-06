"""Unit and integration tests for M2 Backend Isolation & Support APIs."""

import json
import os
import sys
import tempfile
import unittest
from urllib.parse import urlencode
from unittest.mock import patch

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from app.db import get_connection, init_schema
from main import app
from scripts.sunat_invoice_runner import _resolve_invoice_emitter


async def _inline_run_in_threadpool(func, *args, **kwargs):
    return func(*args, **kwargs)


class _AsgiResponse:
    def __init__(self, status_code: int, headers: dict[str, str], body: bytes):
        self.status_code = status_code
        self.headers = headers
        self.body = body

    def json(self):
        return json.loads(self.body.decode("utf-8"))


def _asgi_request(
    method: str,
    path: str,
    params: dict | None = None,
    json_body: dict | None = None,
    headers: dict[str, str] | None = None,
) -> _AsgiResponse:
    """Invoke the real FastAPI ASGI app in-process without opening loopback sockets."""
    body_bytes = b""
    req_headers: list[tuple[bytes, bytes]] = []
    if headers:
        for k, v in headers.items():
            req_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
    if json_body is not None:
        body_bytes = json.dumps(json_body).encode("utf-8")
        req_headers.append((b"content-type", b"application/json"))
        req_headers.append((b"content-length", str(len(body_bytes)).encode("latin-1")))

    query_str = urlencode(params) if params else ""
    sent: list[dict] = []
    consumed = False

    async def receive():
        nonlocal consumed
        if not consumed:
            consumed = True
            return {"type": "http.request", "body": body_bytes, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(msg: dict):
        sent.append(msg)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": query_str.encode("ascii"),
        "headers": req_headers,
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
    }

    with (
        patch("fastapi.routing.run_in_threadpool", side_effect=_inline_run_in_threadpool),
        patch("starlette.concurrency.run_in_threadpool", side_effect=_inline_run_in_threadpool),
    ):
        coro = app(scope, receive, send)
        try:
            coro.send(None)
        except StopIteration:
            pass

    status_code = 500
    resp_headers: dict[str, str] = {}
    body_chunks: list[bytes] = []
    for msg in sent:
        if msg["type"] == "http.response.start":
            status_code = msg["status"]
            for k, v in msg.get("headers", []):
                resp_headers[k.decode("latin-1").lower()] = v.decode("latin-1")
        elif msg["type"] == "http.response.body":
            body_chunks.append(msg.get("body", b""))

    return _AsgiResponse(status_code, resp_headers, b"".join(body_chunks))


class TestBackendIsolation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_db_path = os.environ.get("FACISAC_DB_PATH")
        cls._orig_database_url = os.environ.get("DATABASE_URL")
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls.db_path = os.path.join(cls._tmpdir.name, "test_isolation.db")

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
        init_schema(self.db_path)
        self._seed_test_data()

    def _seed_test_data(self):
        conn = get_connection(self.db_path)
        try:
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime, sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES (1, 'FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C.', '20603462476', '6', 'GENERAL', 'GENERAL', 'FACISOL', 'FACIPASS', 'FACIAFP', 'AFPPASS', 1, 0.0, 1)
                """
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime, sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES (2, 'CLIENTE A S.A.C.', '20111111111', '1', 'MYPE', 'MYPE', 'USERA', 'PASSA', 'AFPA', 'AFPPASSA', 1, 500.0, 1)
                """
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime, sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES (3, 'CLIENTE B E.I.R.L.', '20222222222', '2', 'RER', 'MYPE', 'USERB', 'PASSB', '', '', 0, 300.0, 1)
                """
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime, has_afp, monthly_fee, is_active)
                VALUES (4, 'CLIENTE C INACTIVO', '20333333333', '3', 'NRUS', 'GENERAL', 0, 100.0, 0)
                """
            )
            self.facisac_id = conn.execute("SELECT id FROM clients WHERE ruc = '20603462476'").fetchone()["id"]
            self.client_a_id = conn.execute("SELECT id FROM clients WHERE ruc = '20111111111'").fetchone()["id"]
            self.client_b_id = conn.execute("SELECT id FROM clients WHERE ruc = '20222222222'").fetchone()["id"]

            conn.execute(
                "INSERT INTO rce_edits (client_id, period, records_count, records_edited, status) VALUES (?, '2026-11', 5, 2, 'COMPLETADO')",
                (self.client_a_id,),
            )
            conn.execute(
                """
                INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, app_name, oauth_status)
                VALUES ('20111111111', 'CLIENTE A', 'cid_a', 'csec_a', 'APP_A', 'VALIDADO')
                """
            )
            conn.execute(
                "INSERT INTO tax_deadlines (category, code, last_digit, period, due_date) VALUES ('SIRE', 'SIRE', '1', '2026-11', '2026-12-14')"
            )
            conn.execute(
                "INSERT INTO tax_deadlines (category, code, last_digit, period, due_date) VALUES ('SIRE', 'SIRE', '6', '2026-11', '2026-12-18')"
            )
            conn.commit()
        finally:
            conn.close()

    def test_emitter_config_strict_per_client_isolation(self):
        # 1. FACISAC default config
        r_fac = _asgi_request("GET", "/api/emitter-config")
        self.assertEqual(r_fac.status_code, 200)
        fac_cfg = r_fac.json()
        self.assertEqual(fac_cfg["emitter_ruc"], "20603462476")
        self.assertEqual(fac_cfg["emitter_logo_url"], "/static/logo_facisac.png")
        self.assertEqual(fac_cfg["emitter_show_bank_accounts"], "1")

        # 2. Unconfigured Client A gets clean client-only defaults
        r_a0 = _asgi_request("GET", "/api/emitter-config", params={"ruc": "20111111111"})
        self.assertEqual(r_a0.status_code, 200)
        a0 = r_a0.json()
        self.assertEqual(a0["emitter_ruc"], "20111111111")
        self.assertEqual(a0["emitter_name"], "CLIENTE A S.A.C.")
        self.assertEqual(a0["emitter_logo_url"], "")
        self.assertEqual(a0["emitter_address"], "")
        self.assertEqual(a0["emitter_show_bank_accounts"], "0")

        # 3. Save Client A logo/info via ?ruc=20111111111
        r_save_a = _asgi_request(
            "POST",
            "/api/emitter-config",
            params={"ruc": "20111111111"},
            json_body={
                "emitter_logo_url": "data:image/png;base64,CLIENT_A_LOGO",
                "emitter_address": "Av. Los Alamos 123, Tarapoto",
                "emitter_phone": "999111222",
                "emitter_email": "facturas@clientea.pe",
                "emitter_show_bank_accounts": "1",
            },
        )
        self.assertEqual(r_save_a.status_code, 200)

        # 4. Save Client B via JSON body emitter_ruc WITHOUT ?ruc= query param
        r_save_b = _asgi_request(
            "POST",
            "/api/emitter-config",
            json_body={
                "emitter_ruc": "20222222222",
                "emitter_name": "CLIENTE B CUSTOM E.I.R.L.",
                "emitter_logo_url": "data:image/png;base64,CLIENT_B_LOGO",
                "emitter_address": "Jr. Bolognesi 456",
            },
        )
        self.assertEqual(r_save_b.status_code, 200)

        # 4b. Save Client A with whitespace ?ruc=   and body emitter_ruc (must NOT overwrite FACISAC)
        r_save_ws = _asgi_request(
            "POST",
            "/api/emitter-config",
            params={"ruc": "   "},
            json_body={
                "emitter_ruc": "20111111111",
                "emitter_phone": "999888777",
            },
        )
        self.assertEqual(r_save_ws.status_code, 200)
        self.assertEqual(r_save_ws.json()["ruc"], "20111111111")

        # 5. Verify zero cross-leakage among Client A, Client B, and FACISAC
        a1 = _asgi_request("GET", "/api/emitter-config", params={"ruc": "20111111111"}).json()
        b1 = _asgi_request("GET", "/api/emitter-config", params={"ruc": "20222222222"}).json()
        fac1 = _asgi_request("GET", "/api/emitter-config", params={"ruc": "20603462476"}).json()
        fac_default = _asgi_request("GET", "/api/emitter-config").json()
        fac_ws = _asgi_request("GET", "/api/emitter-config", params={"ruc": "   "}).json()

        self.assertEqual(a1["emitter_logo_url"], "data:image/png;base64,CLIENT_A_LOGO")
        self.assertEqual(a1["emitter_address"], "Av. Los Alamos 123, Tarapoto")
        self.assertEqual(a1["emitter_phone"], "999888777")
        self.assertEqual(b1["emitter_logo_url"], "data:image/png;base64,CLIENT_B_LOGO")
        self.assertEqual(b1["emitter_name"], "CLIENTE B CUSTOM E.I.R.L.")
        self.assertEqual(b1["emitter_phone"], "")
        self.assertEqual(b1["emitter_show_bank_accounts"], "0")
        self.assertEqual(fac1["emitter_ruc"], "20603462476")
        self.assertEqual(fac1["emitter_logo_url"], "/static/logo_facisac.png")
        self.assertIn("FACI SERVICIOS", fac1["emitter_name"])
        self.assertNotEqual(fac1["emitter_phone"], "999888777")
        self.assertEqual(fac_default, fac1)
        self.assertEqual(fac_ws, fac1)

    def test_exclude_ruc_across_estudio_endpoints(self):
        # /api/clients
        all_clients = _asgi_request("GET", "/api/clients", params={"active_filter": "ALL"}).json()
        excl_clients = _asgi_request(
            "GET", "/api/clients", params={"active_filter": "ALL", "exclude_ruc": "20603462476"}
        ).json()
        self.assertTrue(any(c["ruc"] == "20603462476" for c in all_clients))
        self.assertFalse(any(c["ruc"] == "20603462476" for c in excl_clients))
        self.assertEqual({c["ruc"] for c in excl_clients}, {"20111111111", "20222222222", "20333333333"})

        # /api/dashboard
        dash_all = _asgi_request("GET", "/api/dashboard", params={"period": "2026-11"}).json()
        dash_excl = _asgi_request(
            "GET", "/api/dashboard", params={"period": "2026-11", "exclude_ruc": "20603462476"}
        ).json()
        self.assertEqual(dash_all["total_clients"], 3)
        self.assertEqual(dash_excl["total_clients"], 2)
        self.assertEqual(dash_all["afp_clients"], 2)
        self.assertEqual(dash_excl["afp_clients"], 1)
        self.assertEqual(dash_excl["inactive_clients"], 1)
        self.assertEqual(dash_excl["total_income"], 800.0)
        sched_all = {s["digit"]: s["client_count"] for s in dash_all["schedule_by_digit"]}
        sched_excl = {s["digit"]: s["client_count"] for s in dash_excl["schedule_by_digit"]}
        self.assertEqual(sched_all["6"], 1)
        self.assertEqual(sched_excl["6"], 0)
        self.assertEqual(sched_excl["1"], 1)

        # /api/checklist
        chk_all = _asgi_request("GET", "/api/checklist", params={"period": "2026-11"}).json()
        chk_excl = _asgi_request(
            "GET", "/api/checklist", params={"period": "2026-11", "exclude_ruc": "20603462476"}
        ).json()
        self.assertTrue(any(r["ruc"] == "20603462476" for r in chk_all))
        self.assertFalse(any(r["ruc"] == "20603462476" for r in chk_excl))

        # /api/fv3800
        fv_all = _asgi_request("GET", "/api/fv3800").json()
        fv_excl = _asgi_request("GET", "/api/fv3800", params={"exclude_ruc": "20603462476"}).json()
        self.assertTrue(any(r["ruc"] == "20603462476" for r in fv_all))
        self.assertFalse(any(r["ruc"] == "20603462476" for r in fv_excl))

        # /api/afp/clients-afp-matrix
        afp_all = _asgi_request("GET", "/api/afp/clients-afp-matrix", params={"period": "2026-11"}).json()
        afp_excl = _asgi_request(
            "GET",
            "/api/afp/clients-afp-matrix",
            params={"period": "2026-11", "exclude_ruc": "20603462476"},
        ).json()
        self.assertEqual(afp_all["total"], 2)
        self.assertEqual(afp_excl["total"], 1)
        self.assertEqual([c["ruc"] for c in afp_excl["clients"]], ["20111111111"])

    def test_single_client_and_facisac_company(self):
        r_ok = _asgi_request("GET", f"/api/clients/{self.client_a_id}")
        self.assertEqual(r_ok.status_code, 200)
        cl = r_ok.json()
        self.assertEqual(cl["ruc"], "20111111111")
        self.assertEqual(cl["rce_count"], 1)
        self.assertEqual(cl["api_status"]["oauth_status"], "VALIDADO")
        self.assertTrue(cl["api_status"]["has_api"])

        r_missing = _asgi_request("GET", "/api/clients/999999")
        self.assertEqual(r_missing.status_code, 404)

        r_fac = _asgi_request("GET", "/api/facisac/company")
        self.assertEqual(r_fac.status_code, 200)
        fac_data = r_fac.json()
        self.assertTrue(fac_data["ok"])
        self.assertEqual(fac_data["company"]["ruc"], "20603462476")
        self.assertEqual(fac_data["emitter_config"]["emitter_ruc"], "20603462476")

        # Missing FACISAC row returns 404
        conn = get_connection(self.db_path)
        try:
            conn.execute("DELETE FROM clients WHERE ruc = '20603462476'")
            conn.commit()
        finally:
            conn.close()
        r_fac_404 = _asgi_request("GET", "/api/facisac/company")
        self.assertEqual(r_fac_404.status_code, 404)

    def test_invoices_per_emitter_delete_and_dashboard_billing_filter(self):
        # Create invoice for FACISAC
        r_inv_fac = _asgi_request(
            "POST",
            "/api/invoices",
            json_body={
                "emitter_ruc": "20603462476",
                "doc_type": "01",
                "client_ruc": "20999999999",
                "client_name": "RECEPTOR FACISAC",
                "issue_date": "2026-11-20",
                "items": [{"desc": "Asesoría", "qty": 1, "unit_price": 1000.0}],
            },
        )
        self.assertEqual(r_inv_fac.status_code, 200)
        inv_fac = r_inv_fac.json()
        self.assertEqual(inv_fac["emitter_ruc"], "20603462476")
        self.assertEqual(inv_fac["correlative"], 1)

        # Create invoice & boleta for Client A
        r_inv_a = _asgi_request(
            "POST",
            "/api/invoices",
            json_body={
                "emitter_ruc": "20111111111",
                "doc_type": "01",
                "client_ruc": "20888888888",
                "client_name": "RECEPTOR CLIENTE A",
                "issue_date": "2026-11-21",
                "items": [{"desc": "Servicio A", "qty": 1, "unit_price": 2500.0}],
            },
        )
        self.assertEqual(r_inv_a.status_code, 200)
        inv_a = r_inv_a.json()
        self.assertEqual(inv_a["emitter_ruc"], "20111111111")
        self.assertEqual(inv_a["correlative"], 1)

        r_bol_a = _asgi_request(
            "POST",
            "/api/invoices",
            json_body={
                "emitter_ruc": "20111111111",
                "doc_type": "03",
                "client_ruc": "12345678",
                "client_name": "CONSUMIDOR FINAL",
                "issue_date": "2026-11-21",
                "items": [{"desc": "Boleta A", "qty": 1, "unit_price": 100.0}],
            },
        )
        self.assertEqual(r_bol_a.status_code, 200)
        bol_a = r_bol_a.json()
        self.assertEqual(bol_a["serie"], "B001")
        self.assertEqual(bol_a["correlative"], 1)

        # Dashboard facisac_billing must ONLY count FACISAC (20603462476)
        dash = _asgi_request("GET", "/api/dashboard", params={"exclude_ruc": "20603462476"}).json()
        billing = dash["facisac_billing"]
        self.assertEqual(billing["total_count"], 1)
        self.assertEqual(billing["total_amount"], 1000.0)
        self.assertEqual(billing["facturas_count"], 1)
        self.assertEqual(billing["boletas_count"], 0)
        self.assertEqual(len(billing["recent_invoices"]), 1)
        self.assertEqual(billing["recent_invoices"][0]["id"], inv_fac["id"])

        # List invoices filtered by emitter_ruc
        list_a = _asgi_request("GET", "/api/invoices", params={"emitter_ruc": "20111111111"}).json()
        list_fac = _asgi_request("GET", "/api/invoices", params={"emitter_ruc": "20603462476"}).json()
        self.assertEqual(len(list_a), 2)
        self.assertEqual(len(list_fac), 1)

        # Emitter resolution in validate_invoice_sunat_rest uses invoice's emitter_ruc
        with patch("app.routers.invoices.validar_comprobante_sunat_rest_proxy", side_effect=lambda payload, _fn: payload):
            r_val = _asgi_request("POST", f"/api/invoices/{inv_a['id']}/sunat-validar")
            self.assertEqual(r_val.status_code, 200)
            self.assertEqual(r_val.json()["numRuc"], "20111111111")

        # Emitter resolution in sunat_invoice_runner resolves client row
        conn = get_connection(self.db_path)
        try:
            em_a, _ = _resolve_invoice_emitter(conn, inv_a["id"])
            em_fac, _ = _resolve_invoice_emitter(conn, inv_fac["id"])
            self.assertEqual(em_a["ruc"], "20111111111")
            self.assertEqual(em_a["sunat_user"], "USERA")
            self.assertEqual(em_fac["ruc"], "20603462476")
        finally:
            conn.close()

        # Delete Client A's boleta and verify isolation
        r_del = _asgi_request("DELETE", f"/api/invoices/{bol_a['id']}")
        self.assertEqual(r_del.status_code, 200)
        self.assertTrue(r_del.json()["ok"])
        self.assertEqual(_asgi_request("GET", f"/api/invoices/{bol_a['id']}").status_code, 404)
        list_a_after = _asgi_request("GET", "/api/invoices", params={"emitter_ruc": "20111111111"}).json()
        list_fac_after = _asgi_request("GET", "/api/invoices", params={"emitter_ruc": "20603462476"}).json()
        self.assertEqual(len(list_a_after), 1)
        self.assertEqual(len(list_fac_after), 1)

    def test_cors_and_root_fallback(self):
        for origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
            r_opt = _asgi_request(
                "OPTIONS",
                "/api/system/mode",
                headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
            )
            self.assertEqual(r_opt.status_code, 200)
            self.assertEqual(r_opt.headers.get("access-control-allow-origin"), origin)
            self.assertEqual(r_opt.headers.get("access-control-allow-credentials"), "true")

        r_root = _asgi_request("GET", "/")
        self.assertEqual(r_root.status_code, 200)
        self.assertEqual(
            r_root.json(),
            {"service": "FACISAC-WEB API", "status": "ok", "frontend": "Next.js"},
        )


if __name__ == "__main__":
    unittest.main()
