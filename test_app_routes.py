import asyncio
from app.routers import management, invoices, system, sire_accounting
from app.db import get_connection

async def test_routes():
    conn = get_connection()
    print("Database connected successfully.")

    d = await management.get_dashboard_data("2026-10", conn)
    print("Dashboard data:", d["total_clients"], "clients, schedule rows:", len(d["schedule_by_digit"]))

    chk = await management.get_checklist("2026-10", conn)
    print("Checklist:", len(chk), "items")

    fin = await management.get_finances(conn)
    print("Finances income:", fin["total_income"])

    cls = await management.get_clients("ALL", "", "", conn)
    print("Clients:", len(cls))

    dls = await management.get_tax_deadlines("2026-10", conn)
    print("Deadlines:", len(dls))

    fv = await management.get_fv3800_records(conn)
    print("FV3800:", len(fv))

    pr = await management.get_prospects(conn)
    print("Prospects:", len(pr))

    inv = await invoices.list_invoices(conn)
    print("Invoices:", len(inv))

asyncio.run(test_routes())
