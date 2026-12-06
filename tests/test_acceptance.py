"""Independent black-box acceptance tests for FACISAC-WEB backend (M1 + M2).

Verified strictly against ORIGINAL_REQUEST.md and SPEC.md using an isolated
temporary SQLite database (FACISAC_DB_PATH) so real facisac.db is never touched.
"""

import json
import os
import sys
import tempfile
import time
import unittest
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
CLIENT_C_RUC = "20333333333"


class _AcceptanceBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_db_path = os.environ.get("FACISAC_DB_PATH")
        cls._orig_database_url = os.environ.get("DATABASE_URL")
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls.db_path = os.path.join(cls._tmpdir.name, "acceptance_isolated.db")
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
        self._seed_db()
        self.client = TestClient(app)

    def _seed_db(self):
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
                (2, 'EMPRESA ALFA S.A.C.', ?, '1', 'MYPE', 'MYPE',
                 'USERALFA', 'PASSALFA', 'AFPALFA', 'AFPPASSA', 1, 600.0, 1)
                """,
                (CLIENT_A_RUC,),
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime,
                 sunat_user, sunat_pass, afp_user, afp_pass, has_afp, monthly_fee, is_active)
                VALUES
                (3, 'COMERCIAL BETA E.I.R.L.', ?, '2', 'RER', 'MYPE',
                 'USERBETA', 'PASSBETA', '', '', 0, 400.0, 1)
                """,
                (CLIENT_B_RUC,),
            )
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime,
                 has_afp, monthly_fee, is_active)
                VALUES
                (4, 'INACTIVA GAMMA S.R.L.', ?, '3', 'NRUS', 'GENERAL', 0, 150.0, 0)
                """,
                (CLIENT_C_RUC,),
            )
            self.facisac_id = conn.execute(
                "SELECT id FROM clients WHERE ruc = ?", (FACISAC_RUC,)
            ).fetchone()["id"]
            self.client_a_id = conn.execute(
                "SELECT id FROM clients WHERE ruc = ?", (CLIENT_A_RUC,)
            ).fetchone()["id"]
            self.client_b_id = conn.execute(
                "SELECT id FROM clients WHERE ruc = ?", (CLIENT_B_RUC,)
            ).fetchone()["id"]

            conn.execute(
                """
                INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, app_name, oauth_status)
                VALUES (?, 'FACISAC', 'cid_fac', 'csec_fac', 'CONTAUNO', 'VALIDADO')
                """,
                (FACISAC_RUC,),
            )
            conn.execute(
                """
                INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, app_name, oauth_status)
                VALUES (?, 'ALFA', 'cid_alfa', 'csec_alfa', 'RAPIFAC', 'VALIDADO')
                """,
                (CLIENT_A_RUC,),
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


class TestR1RceBiIgvAndSire(_AcceptanceBase):
    """R1: RCE BI/IGV mapping, inconsistency guard (API + UI + history), and SIRE RCE/RVIE extraction."""

    def test_valid_bi_igv_relocation_preserves_dng_and_dgng_totals(self):
        rec = {
            "id": "rec-valid-1",
            "numRuc": CLIENT_A_RUC,
            "nomRazonSocial": "EMPRESA ALFA S.A.C.",
            "codCar": "CAR_MIX_01",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "501",
            "fecEmision": "2026-11-10",
            "montos": {
                "mtoBIGravadaDG": 100.0,
                "mtoIgvIpmDG": 18.0,
                "mtoBIGravadaDGNG": 20.0,
                "mtoIgvIpmDGNG": 3.6,
                "mtoBIGravadaDNG": 50.0,
                "mtoIgvIpmDNG": 9.0,
                "mtoValorAdqNG": 15.0,
                "mtoTotalCp": 215.6,
            },
        }
        payload = rce_runner._build_rce_put_payload(rec, "202611")
        self.assertEqual(payload["montos"]["mtoBIGravadaDG"], "0.00")
        self.assertEqual(payload["montos"]["mtoIGVDG"], "0.00")
        self.assertEqual(payload["montos"]["mtoBIGravadaDNG"], "150.00")
        self.assertEqual(payload["montos"]["mtoIGVDNG"], "27.00")
        self.assertEqual(payload["montos"]["mtoBIGravadaDGNG"], 20.0)
        self.assertEqual(payload["montos"]["mtoIGVDGNG"], 3.6)

        # After DG -> DNG relocation, SIRE summary must sum DG + DGNG + DNG + ValorAdqNG without dropping DNG/DGNG
        def fake_get_json(url, _token):
            if "omisos/080000" in url or "omisos/140000" in url:
                return {"ok": True, "data": [{"numEjercicio": 2026, "lisPeriodos": [{"perTributario": "202611"}]}]}
            if "/rce/propuesta/web/propuestas/202611/resumen" in url:
                return {
                    "ok": True,
                    "data": {
                        "cntDocumentos": 1,
                        "mtoBIGravadaDG": 0.0,
                        "mtoIGVDG": 0.0,
                        "mtoBIGravadaDGNG": 20.0,
                        "mtoIGVDGNG": 3.6,
                        "mtoBIGravadaDNG": 150.0,
                        "mtoIGVDNG": 27.0,
                        "mtoValorAdqNG": 15.0,
                        "mtoTotalCp": 215.6,
                    },
                }
            if "/rvie/propuesta/web/propuestas/202611/resumen" in url:
                return {
                    "ok": True,
                    "data": {
                        "cntDocumentos": 1,
                        "mtoBIGravada": 300.0,
                        "mtoIGV": 54.0,
                        "mtoTotalCP": 354.0,
                    },
                }
            return {"ok": False, "status_code": 404, "error": "HTTP 404"}

        with patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json):
            summary_res = sunat_api_client.fetch_sire_rce_summary("tok", "202611")

        self.assertTrue(summary_res["ok"])
        s = summary_res["summary"]
        self.assertEqual(s["rce_base"], 185.0)
        self.assertEqual(s["rce_igv"], 30.6)
        self.assertEqual(s["rce_total"], 215.6)
        self.assertEqual(s["rvie_base"], 300.0)
        self.assertEqual(s["rvie_igv"], 54.0)
        self.assertEqual(s["igv_resultante"], 23.4)

    def test_rce_run_api_stops_inconsistent_vouchers_and_marks_revision_manual(self):
        valid_rec = {
            "codCar": "CAR_VALID_1",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "101",
            "montos": {"mtoBIGravadaDG": 100.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 118.0},
        }
        bad_igv_only = {
            "codCar": "CAR_BAD_IGV_ONLY",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "102",
            "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 18.0},
        }
        bad_bi_only = {
            "codCar": "CAR_BAD_BI_ONLY",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "103",
            "montos": {"mtoBIGravadaDG": 100.0, "mtoIgvIpmDG": 0.0, "mtoTotalCp": 100.0},
        }
        bad_sub_unit = {
            "codCar": "CAR_BAD_SUBUNIT",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "104",
            "montos": {"mtoBIGravadaDG": 0.50, "mtoIgvIpmDG": 50.00, "mtoTotalCp": 50.50},
        }
        bad_sign = {
            "codCar": "CAR_BAD_SIGN",
            "codTipoCDP": "07",
            "numSerieCDP": "FC01",
            "numCDP": "105",
            "montos": {"mtoBIGravadaDG": 100.0, "mtoIgvIpmDG": -18.0, "mtoTotalCp": 82.0},
        }
        all_records = [valid_rec, bad_igv_only, bad_bi_only, bad_sub_unit, bad_sign]
        put_cars = []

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
                self._get_calls = 0

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def get(self, url, headers=None):
                self._get_calls += 1
                if self._get_calls == 1:
                    return FakeResp(
                        200,
                        {"paginacion": {"totalRegistros": len(all_records)}, "registros": all_records},
                    )
                return FakeResp(
                    200,
                    {
                        "paginacion": {"totalRegistros": len(all_records)},
                        "totales": {"mtoBIGravadaDG": 200.50, "mtoIgvIpmDG": 50.00},
                        "registros": [],
                    },
                )

            async def put(self, url, headers=None, json=None):
                put_cars.append(json["codCar"])
                return FakeResp(200, {"ok": True})

        def _make_fake_playwright():
            request_handlers = []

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

                def is_enabled(self):
                    return False

                def click(self, *args, **kwargs):
                    return None

                def wait_for(self, *args, **kwargs):
                    return None

                def select_option(self, *args, **kwargs):
                    return None

                def evaluate(self, *args, **kwargs):
                    return "100"

            class FakeAppFrame:
                def locator(self, selector, **kwargs):
                    if "ng-select" in selector or ".ng-option" in selector:
                        return FakeLocator(count_val=1, visible_val=True)
                    if selector == "select":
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

                def on(self, event, cb):
                    if event == "request":
                        request_handlers.append(cb)

                def goto(self, *args, **kwargs):
                    for cb in request_handlers:
                        req_mock = MagicMock()
                        req_mock.url = "https://api-sire.sunat.gob.pe/v1/test"
                        req_mock.headers = {"authorization": "Bearer fake-sire-jwt"}
                        cb(req_mock)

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
                            f.write(b"FAKEPNG")

            class FakeContext:
                def new_page(self):
                    return FakePage()

            class FakeBrowser:
                def new_context(self, **kwargs):
                    return FakeContext()

                def close(self):
                    return None

            class FakePlaywrightMgr:
                def __enter__(self):
                    p = MagicMock()
                    p.chromium.launch.return_value = FakeBrowser()
                    return p

                def __exit__(self, *args):
                    return False

            return lambda: FakePlaywrightMgr()

        with (
            patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir),
            patch("scripts.sunat_rce_runner.httpx.AsyncClient", FakeAsyncClient),
            patch("playwright.sync_api.sync_playwright", side_effect=_make_fake_playwright()),
        ):
            start_resp = self.client.post(f"/api/rce/run/{self.client_a_id}?period=2026-11")
            self.assertEqual(start_resp.status_code, 200)
            job_id = start_resp.json()["job_id"]

            status_data = None
            deadline = time.time() + 10.0
            while time.time() < deadline:
                st_resp = self.client.get(f"/api/rce/status/{job_id}")
                self.assertEqual(st_resp.status_code, 200)
                status_data = st_resp.json()
                if status_data.get("status") in ("DONE", "ERROR"):
                    break
                time.sleep(0.05)

        self.assertIsNotNone(status_data)
        self.assertEqual(status_data["status"], "DONE", msg=f"Unexpected job state: {status_data}")

        # Only the valid voucher was PUT to SUNAT; none of the 4 inconsistent vouchers were touched
        self.assertEqual(put_cars, ["CAR_VALID_1"])

        # /api/rce/status/{job_id} marks needs_review + flagged_docs
        self.assertTrue(status_data["needs_review"])
        self.assertEqual(status_data["flagged_count"], 4)
        flagged_cars = {d["car"] for d in status_data["flagged_docs"]}
        self.assertEqual(
            flagged_cars,
            {"CAR_BAD_IGV_ONLY", "CAR_BAD_BI_ONLY", "CAR_BAD_SUBUNIT", "CAR_BAD_SIGN"},
        )
        reasons_by_car = {d["car"]: d["reason"] for d in status_data["flagged_docs"]}
        self.assertIn("IGV_SIN_BI", reasons_by_car["CAR_BAD_IGV_ONLY"])
        self.assertIn("BI_SIN_IGV", reasons_by_car["CAR_BAD_BI_ONLY"])
        self.assertIn("RATIO_IGV_ANOMALO", reasons_by_car["CAR_BAD_SUBUNIT"])
        self.assertIn("SIGNO_INCONSISTENTE", reasons_by_car["CAR_BAD_SIGN"])

        # /api/clients/{id}/rce-history persists REVISION_MANUAL + flagged_docs
        hist_resp = self.client.get(f"/api/clients/{self.client_a_id}/rce-history")
        self.assertEqual(hist_resp.status_code, 200)
        hist = hist_resp.json()
        self.assertEqual(len(hist), 1)
        self.assertEqual(hist[0]["status"], "REVISION_MANUAL")
        self.assertTrue(hist[0]["needs_review"])
        self.assertEqual(hist[0]["flagged_count"], 4)
        self.assertEqual(hist[0]["records_count"], 5)
        self.assertEqual(hist[0]["records_edited"], 1)
        self.assertEqual({d["car"] for d in hist[0]["flagged_docs"]}, flagged_cars)

        # Client row flagged for review
        client_detail = self.client.get(f"/api/clients/{self.client_a_id}").json()
        self.assertEqual(client_detail["needs_review"], 1)

    def test_ui_modal_fallback_cancels_without_guardar_on_inconsistent(self):
        inputs = {
            "#mtoBIGravadaDG": MagicMock(input_value=MagicMock(return_value="0.00")),
            "#mtoIgvIpmDG": MagicMock(input_value=MagicMock(return_value="18.00")),
            "#mtoBIGravadaDNG": MagicMock(input_value=MagicMock(return_value="0.00")),
            "#mtoIgvIpmDNG": MagicMock(input_value=MagicMock(return_value="0.00")),
        }
        cancel_btn = MagicMock()
        cancel_btn.count.return_value = 1
        guardar_btn = MagicMock()
        guardar_btn.count.return_value = 1

        modal = MagicMock()
        modal.locator.side_effect = lambda sel: inputs[sel]

        def role_loc(_role, name=None):
            loc = MagicMock()
            loc.first = cancel_btn if name == "Cancelar" else guardar_btn
            return loc

        modal.get_by_role.side_effect = role_loc
        app_frame = MagicMock()
        app_frame.locator.return_value.last = modal
        page = MagicMock()

        job_state = {"logs": []}
        saved = rce_runner._edit_modal_move_to_no_grav(
            app_frame,
            page,
            job_state=job_state,
            doc_meta={"car": "CAR_UI_BAD", "serie": "F001", "nro": "77"},
        )
        self.assertFalse(saved)
        cancel_btn.click.assert_called_once()
        guardar_btn.click.assert_not_called()
        inputs["#mtoBIGravadaDG"].fill.assert_not_called()
        self.assertTrue(job_state["needs_review"])
        self.assertEqual(job_state["flagged_count"], 1)
        self.assertEqual(job_state["flagged_docs"][0]["car"], "CAR_UI_BAD")

    def test_sire_extract_and_cache_rce_and_rvie_against_fastapi(self):
        rvie_urls_tried = []

        def fake_get_json(url, _token):
            if "omisos/080000" in url or "omisos/140000" in url:
                return {
                    "ok": True,
                    "data": [{"numEjercicio": 2026, "lisPeriodos": [{"perTributario": "202611", "desEstado": "Pendiente"}]}],
                }
            if "/rce/propuesta/web/propuesta/202611/busqueda" in url:
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 2},
                        "registros": [
                            {
                                "codCar": "RCE_DNG_1",
                                "codTipoCDP": "01",
                                "numSerieCDP": "F001",
                                "numCDP": "10",
                                "montos": {"mtoBIGravadaDNG": 100.0, "mtoIgvIpmDNG": 18.0, "mtoTotalCp": 118.0},
                            },
                            {
                                "codCar": "RCE_BAD_2",
                                "codTipoCDP": "01",
                                "numSerieCDP": "F001",
                                "numCDP": "11",
                                "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 18.0},
                            },
                        ],
                    },
                }
            if "/rvie/propuesta/web/propuesta/202611/comprobantes" in url:
                rvie_urls_tried.append(url)
                return {"ok": False, "status_code": 404, "error": "HTTP 404: Not Found"}
            if "/rvie/propuesta/web/propuesta/202611/busqueda" in url:
                rvie_urls_tried.append(url)
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 1},
                        "registros": [
                            {
                                "codCar": "RVIE_1",
                                "codTipoCDP": "01",
                                "numSerieCDP": "F001",
                                "numCDP": "200",
                                "mtoBIGravada": 500.0,
                                "mtoIGV": 90.0,
                                "mtoTotalCp": 590.0,
                            }
                        ],
                    },
                }
            if "/resumen" in url:
                return {"ok": False, "status_code": 404, "error": "HTTP 404"}
            return {"ok": False, "status_code": 404, "error": "HTTP 404"}

        with (
            patch(
                "app.routers.rapifac_flow.get_sire_token",
                return_value={"ok": True, "data": {"access_token": "tok-alfa"}},
            ),
            patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json),
        ):
            ext_resp = self.client.post(f"/api/rapifac/sire-extract/{CLIENT_A_RUC}?period=2026-11&libro=ALL")

        self.assertEqual(ext_resp.status_code, 200)
        payload = ext_resp.json()
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["ruc"], CLIENT_A_RUC)
        self.assertEqual(payload["rce"]["count"], 2)
        self.assertEqual(payload["rce"]["inconsistent_count"], 1)
        self.assertEqual(payload["rce"]["totales"]["total_base"], 100.0)
        self.assertEqual(payload["rce"]["totales"]["total_igv"], 36.0)
        self.assertFalse(payload["rce"]["records"][1]["bi_igv_consistent"])
        self.assertEqual(payload["rvie"]["count"], 1)
        self.assertEqual(payload["rvie"]["totales"]["total_base"], 500.0)
        self.assertEqual(payload["rvie"]["totales"]["igv"], 90.0)
        self.assertEqual(payload["summary"]["igv_resultante"], 54.0)
        self.assertGreaterEqual(len(rvie_urls_tried), 2)

        # Verify cache returns both RCE and RVIE cleanly
        cache_resp = self.client.get(f"/api/rapifac/sire-cache/{CLIENT_A_RUC}?period=2026-11")
        self.assertEqual(cache_resp.status_code, 200)
        cached = cache_resp.json()
        self.assertTrue(cached["cached"])
        self.assertEqual(cached["rce"]["count"], 2)
        self.assertEqual(cached["rvie"]["count"], 1)
        self.assertEqual(cached["summary"]["igv_resultante"], 54.0)


class TestR3R4IsolationAndInvoicing(_AcceptanceBase):
    """R3 & R4: Dual Estudio vs FACISAC isolation, per-client Facturador config isolation, and voucher deletion."""

    def test_estudio_excludes_facisac_while_facisac_company_returns_independently(self):
        # 1. /api/clients
        clients_all = self.client.get("/api/clients?active_filter=ALL").json()
        clients_excl = self.client.get(f"/api/clients?active_filter=ALL&exclude_ruc={FACISAC_RUC}").json()
        self.assertTrue(any(c["ruc"] == FACISAC_RUC for c in clients_all))
        self.assertFalse(any(c["ruc"] == FACISAC_RUC for c in clients_excl))
        self.assertEqual({c["ruc"] for c in clients_excl}, {CLIENT_A_RUC, CLIENT_B_RUC, CLIENT_C_RUC})

        # 2. /api/dashboard
        dash_all = self.client.get("/api/dashboard?period=2026-11").json()
        dash_excl = self.client.get(f"/api/dashboard?period=2026-11&exclude_ruc={FACISAC_RUC}").json()
        self.assertEqual(dash_all["total_clients"], 3)
        self.assertEqual(dash_excl["total_clients"], 2)
        self.assertEqual(dash_all["afp_clients"], 2)
        self.assertEqual(dash_excl["afp_clients"], 1)
        self.assertEqual(dash_excl["total_income"], 1000.0)
        sched_excl = {s["digit"]: s["client_count"] for s in dash_excl["schedule_by_digit"]}
        self.assertEqual(sched_excl["6"], 0)
        self.assertEqual(sched_excl["1"], 1)

        # 3. /api/checklist
        chk_excl = self.client.get(f"/api/checklist?period=2026-11&exclude_ruc={FACISAC_RUC}").json()
        self.assertFalse(any(r["ruc"] == FACISAC_RUC for r in chk_excl))
        self.assertEqual({r["ruc"] for r in chk_excl}, {CLIENT_A_RUC, CLIENT_B_RUC})

        # 4. /api/fv3800
        fv_excl = self.client.get(f"/api/fv3800?exclude_ruc={FACISAC_RUC}").json()
        self.assertFalse(any(r["ruc"] == FACISAC_RUC for r in fv_excl))
        self.assertEqual({r["ruc"] for r in fv_excl}, {CLIENT_A_RUC, CLIENT_B_RUC})

        # 5. /api/rapifac/clients-api-matrix
        api_excl = self.client.get(f"/api/rapifac/clients-api-matrix?exclude_ruc={FACISAC_RUC}").json()
        self.assertFalse(any(c["ruc"] == FACISAC_RUC for c in api_excl["clients"]))
        self.assertEqual({c["ruc"] for c in api_excl["clients"]}, {CLIENT_A_RUC, CLIENT_B_RUC})

        # 6. /api/afp/clients-afp-matrix
        afp_excl = self.client.get(f"/api/afp/clients-afp-matrix?period=2026-11&exclude_ruc={FACISAC_RUC}").json()
        self.assertEqual(afp_excl["total"], 1)
        self.assertEqual([c["ruc"] for c in afp_excl["clients"]], [CLIENT_A_RUC])

        # 7. /api/facisac/company resolves FACISAC independently
        fac_resp = self.client.get("/api/facisac/company")
        self.assertEqual(fac_resp.status_code, 200)
        fac = fac_resp.json()
        self.assertTrue(fac["ok"])
        self.assertEqual(fac["company"]["ruc"], FACISAC_RUC)
        self.assertEqual(fac["emitter_config"]["emitter_ruc"], FACISAC_RUC)

    def test_single_client_detail_and_404(self):
        r_ok = self.client.get(f"/api/clients/{self.client_a_id}")
        self.assertEqual(r_ok.status_code, 200)
        body = r_ok.json()
        self.assertEqual(body["id"], self.client_a_id)
        self.assertEqual(body["ruc"], CLIENT_A_RUC)
        self.assertEqual(body["business_name"], "EMPRESA ALFA S.A.C.")
        self.assertIn("rce_count", body)
        self.assertEqual(body["api_status"]["oauth_status"], "VALIDADO")
        self.assertTrue(body["api_status"]["has_api"])

        r_not_found = self.client.get("/api/clients/999999")
        self.assertEqual(r_not_found.status_code, 404)

    def test_per_client_facturador_emitter_config_isolation(self):
        # Save Client A via ?ruc= query param
        r_a = self.client.post(
            f"/api/emitter-config?ruc={CLIENT_A_RUC}",
            json={
                "emitter_logo_url": "data:image/png;base64,ALFA_LOGO",
                "emitter_address": "Av. Alfa 101, Moyobamba",
                "emitter_phone": "900111222",
                "emitter_email": "alfa@empresa.pe",
                "emitter_show_bank_accounts": "1",
            },
        )
        self.assertEqual(r_a.status_code, 200)

        # Save Client B via JSON body emitter_ruc (omitting ?ruc= query param)
        r_b = self.client.post(
            "/api/emitter-config",
            json={
                "emitter_ruc": CLIENT_B_RUC,
                "emitter_name": "COMERCIAL BETA CUSTOM",
                "emitter_logo_url": "data:image/png;base64,BETA_LOGO",
                "emitter_address": "Jr. Beta 202, Tarapoto",
            },
        )
        self.assertEqual(r_b.status_code, 200)

        cfg_a = self.client.get(f"/api/emitter-config?ruc={CLIENT_A_RUC}").json()
        cfg_b = self.client.get(f"/api/emitter-config?ruc={CLIENT_B_RUC}").json()
        cfg_fac = self.client.get(f"/api/emitter-config?ruc={FACISAC_RUC}").json()
        cfg_default = self.client.get("/api/emitter-config").json()

        self.assertEqual(cfg_a["emitter_ruc"], CLIENT_A_RUC)
        self.assertEqual(cfg_a["emitter_logo_url"], "data:image/png;base64,ALFA_LOGO")
        self.assertEqual(cfg_a["emitter_address"], "Av. Alfa 101, Moyobamba")

        # Client B must NOT receive Client A's phone/email/logo/bank toggle
        self.assertEqual(cfg_b["emitter_ruc"], CLIENT_B_RUC)
        self.assertEqual(cfg_b["emitter_logo_url"], "data:image/png;base64,BETA_LOGO")
        self.assertEqual(cfg_b["emitter_phone"], "")
        self.assertEqual(cfg_b["emitter_email"], "")
        self.assertEqual(cfg_b["emitter_show_bank_accounts"], "0")

        # FACISAC config remains completely untouched
        self.assertEqual(cfg_fac["emitter_ruc"], FACISAC_RUC)
        self.assertEqual(cfg_fac["emitter_logo_url"], "/static/logo_facisac.png")
        self.assertEqual(cfg_default, cfg_fac)

    def test_create_list_delete_vouchers_and_facisac_billing_isolation(self):
        # Create Factura, Boleta, and Nota de Credito for Client A
        inv_a_fact = self.client.post(
            "/api/invoices",
            json={
                "emitter_ruc": CLIENT_A_RUC,
                "doc_type": "01",
                "client_ruc": "20999111222",
                "client_name": "COMPRADOR UNO S.A.C.",
                "issue_date": "2026-11-22",
                "items": [{"desc": "Servicio Contable", "qty": 1, "unit_price": 1500.0}],
            },
        )
        self.assertEqual(inv_a_fact.status_code, 200)
        a_fact = inv_a_fact.json()
        self.assertEqual(a_fact["serie"], "F001")

        inv_a_bol = self.client.post(
            "/api/invoices",
            json={
                "emitter_ruc": CLIENT_A_RUC,
                "doc_type": "03",
                "client_ruc": "44556677",
                "client_name": "JUAN PEREZ",
                "issue_date": "2026-11-22",
                "items": [{"desc": "Asesoria", "qty": 1, "unit_price": 120.0}],
            },
        )
        self.assertEqual(inv_a_bol.status_code, 200)
        a_bol = inv_a_bol.json()
        self.assertEqual(a_bol["serie"], "B001")

        inv_a_nc = self.client.post(
            "/api/invoices",
            json={
                "emitter_ruc": CLIENT_A_RUC,
                "doc_type": "07",
                "client_ruc": "20999111222",
                "client_name": "COMPRADOR UNO S.A.C.",
                "issue_date": "2026-11-23",
                "credit_note_ref_serie": "F001",
                "credit_note_ref_corr": a_fact["correlative"],
                "credit_note_reason": "01 Anulacion de operacion",
                "items": [{"desc": "Anulacion Servicio", "qty": 1, "unit_price": 1500.0}],
            },
        )
        self.assertEqual(inv_a_nc.status_code, 200)
        a_nc = inv_a_nc.json()
        self.assertEqual(a_nc["serie"], "FC01")

        # Create Factura and Boleta for FACISAC
        inv_f_fact = self.client.post(
            "/api/invoices",
            json={
                "emitter_ruc": FACISAC_RUC,
                "doc_type": "01",
                "client_ruc": "20888777666",
                "client_name": "CLIENTE FACISAC SAC",
                "issue_date": "2026-11-22",
                "items": [{"desc": "Honorarios", "qty": 1, "unit_price": 800.0}],
            },
        ).json()
        inv_f_bol = self.client.post(
            "/api/invoices",
            json={
                "emitter_ruc": FACISAC_RUC,
                "doc_type": "03",
                "client_ruc": "12345678",
                "client_name": "PERSONA NATURAL",
                "issue_date": "2026-11-22",
                "items": [{"desc": "Tramite", "qty": 1, "unit_price": 200.0}],
            },
        ).json()

        # Dashboard facisac_billing must strictly count ONLY 20603462476
        dash = self.client.get(f"/api/dashboard?exclude_ruc={FACISAC_RUC}").json()
        billing = dash["facisac_billing"]
        self.assertEqual(billing["total_count"], 2)
        self.assertEqual(billing["total_amount"], 1000.0)
        self.assertEqual(billing["facturas_count"], 1)
        self.assertEqual(billing["boletas_count"], 1)
        self.assertEqual({i["id"] for i in billing["recent_invoices"]}, {inv_f_fact["id"], inv_f_bol["id"]})

        # Delete Client A's boleta, factura, and nota de credito
        for doc in (a_bol, a_fact, a_nc):
            del_r = self.client.delete(f"/api/invoices/{doc['id']}")
            self.assertEqual(del_r.status_code, 200)
            self.assertTrue(del_r.json()["ok"])
            self.assertEqual(self.client.get(f"/api/invoices/{doc['id']}").status_code, 404)

        self.assertEqual(self.client.get(f"/api/invoices?emitter_ruc={CLIENT_A_RUC}").json(), [])
        self.assertEqual(len(self.client.get(f"/api/invoices?emitter_ruc={FACISAC_RUC}").json()), 2)

        # Delete one FACISAC voucher and verify dashboard billing updates and 404 on missing delete
        self.assertEqual(self.client.delete(f"/api/invoices/{inv_f_bol['id']}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/invoices/{inv_f_bol['id']}").status_code, 404)
        dash_after = self.client.get(f"/api/dashboard?exclude_ruc={FACISAC_RUC}").json()
        self.assertEqual(dash_after["facisac_billing"]["total_count"], 1)
        self.assertEqual(dash_after["facisac_billing"]["total_amount"], 800.0)


if __name__ == "__main__":
    unittest.main()
