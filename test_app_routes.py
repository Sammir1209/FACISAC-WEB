"""Smoke check for FACISAC-WEB FastAPI routers against an isolated temporary SQLite DB."""

import os
import tempfile
from fastapi.testclient import TestClient


def test_routes():
    orig_db = os.environ.get("FACISAC_DB_PATH")
    orig_url = os.environ.get("DATABASE_URL")
    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = os.path.join(tmpdir, "smoke_routes.db")
        os.environ["FACISAC_DB_PATH"] = db_path
        os.environ.pop("DATABASE_URL", None)
        try:
            from app.db import init_schema
            from app.routers import invoices, management, system
            from main import app

            init_schema(db_path)

            client = TestClient(app)
            root = client.get("/")
            assert root.status_code == 200, root.text
            assert root.json() == {
                "service": "FACISAC-WEB API",
                "status": "ok",
                "frontend": "Next.js",
            }
            print("Root health:", root.json())

            d = system.get_dashboard(period="2026-11", exclude_ruc="20603462476")
            print("Dashboard data:", d["total_clients"], "clients, schedule rows:", len(d["schedule_by_digit"]))

            chk = management.get_checklist(period="2026-11", exclude_ruc="20603462476")
            print("Checklist:", len(chk), "items")

            fin = management.get_finances()
            print("Finances income:", fin["total_income"])

            cls = management.list_clients(active_filter="ALL", exclude_ruc="20603462476")
            print("Clients:", len(cls))

            dls = management.list_deadlines(period="2026-11")
            print("Deadlines:", len(dls))

            fv = management.list_fv3800(exclude_ruc="20603462476")
            print("FV3800:", len(fv))

            pr = management.list_prospects()
            print("Prospects:", len(pr))

            inv = invoices.list_invoices(emitter_ruc=None)
            print("Invoices:", len(inv))
            assert client.get("/api/invoices").status_code == 200

            r_api = client.get("/api/rapifac/clients-api-matrix", params={"exclude_ruc": "20603462476"})
            assert r_api.status_code == 200
            r_afp = client.get("/api/afp/clients-afp-matrix", params={"period": "2026-11", "exclude_ruc": "20603462476"})
            assert r_afp.status_code == 200
            r_emit = client.get("/api/emitter-config", params={"ruc": "20603462476"})
            assert r_emit.status_code == 200
            print("All FastAPI route checks passed.")
        finally:
            if orig_db is None:
                os.environ.pop("FACISAC_DB_PATH", None)
            else:
                os.environ["FACISAC_DB_PATH"] = orig_db
            if orig_url is not None:
                os.environ["DATABASE_URL"] = orig_url


if __name__ == "__main__":
    test_routes()
