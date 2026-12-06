# Open-Source Libraries Integrated in FACISAC-WEB

This document tracks the high-star GitHub open-source libraries integrated (and planned for M2–M4) in **FACISAC-WEB**, their GitHub repositories, star ratings, licenses, and architectural roles.

## 1. Python Backend Libraries (Installed & Active in M1)

| Library | Version | GitHub Repository | Stars (approx.) | License | Role in FACISAC-WEB |
|---|---|---|---|---|---|
| **FastAPI** | `0.165.0` | [`fastapi/fastapi`](https://github.com/fastapi/fastapi) | 80k+ ⭐ | MIT | Modular ASGI web framework, OpenAPI docs, Pydantic v2 validation, lifespan hooks, APIRouters (`app/routers/*`) |
| **Uvicorn** | `0.55.0` | [`encode/uvicorn`](https://github.com/encode/uvicorn) | 8.5k+ ⭐ | BSD-3-Clause | High-performance ASGI HTTP server (`uvicorn main:app`) |
| **Pydantic** | `2.14.4` | [`pydantic/pydantic`](https://github.com/pydantic/pydantic) | 22k+ ⭐ | MIT | Strict request/response schema validation (`app/schemas.py`) |
| **Starlette** | `1.10.0` | [`encode/starlette`](https://github.com/encode/starlette) | 10k+ ⭐ | BSD-3-Clause | Underlying ASGI toolkit powering routing, static file serving, and responses |
| **Jinja2** | `3.1.6` | [`pallets/jinja`](https://github.com/pallets/jinja) | 10.5k+ ⭐ | BSD-3-Clause | Server-side HTML templating for printable A4 & 80mm invoice templates (M2) |
| **OpenPyXL** | `3.1.5` | [`openpyxl/openpyxl`](https://github.com/openpyxl/openpyxl) *(mirror)* | 2k+ ⭐ | MIT | Corporate Excel (`.xlsx`/`.xlsm`) client, finance, deadline & SIRE workbook generation (`scripts/export_excel.py`) |
| **Playwright** | `1.65.2` | [`microsoft/playwright-python`](https://github.com/microsoft/playwright-python) | 12k+ ⭐ | Apache-2.0 | SUNAT SOL/SIRE/SEE-SOL browser automation (`SUNAT` mode only), server PDF rendering (`page.pdf()`), and E2E verification |
| **Cryptography** | `50.0.2` | [`pyca/cryptography`](https://github.com/pyca/cryptography) | 6.5k+ ⭐ | Apache-2.0 / BSD | Cryptographic primitives & digest/certificate support |
| **python-dotenv** | `1.2.4` | [`theskumar/python-dotenv`](https://github.com/theskumar/python-dotenv) | 7.5k+ ⭐ | BSD-3-Clause | Environment variable loading for local runtime configuration |
| **python-multipart** | `0.0.34` | [`Kludex/python-multipart`](https://github.com/Kludex/python-multipart) | 1k+ ⭐ | Apache-2.0 | Form/multipart parsing for FastAPI endpoints |
| **PyYAML** | `6.0.4` | [`yaml/pyyaml`](https://github.com/yaml/pyyaml) | 2.5k+ ⭐ | MIT | YAML configuration parsing |

## 2. Frontend & Build Tooling (Active / M4 Local Vendor Plan)

| Library / Tool | Version / Channel | GitHub Repository | Stars (approx.) | License | Role in FACISAC-WEB |
|---|---|---|---|---|---|
| **Tailwind CSS CLI** | `4.3.5` (`tools/tailwindcss.exe`) | [`tailwindlabs/tailwindcss`](https://github.com/tailwindlabs/tailwindcss) | 85k+ ⭐ | MIT | Zero-Node standalone CSS compiler building `static/styles.css` from `static/input.css` |
| **Lucide Icons** | Active / M4 Local | [`lucide-icons/lucide`](https://github.com/lucide-icons/lucide) | 15k+ ⭐ | ISC | Consistent crisp SVG iconography across navigation, Facturador, SIRE, and tables |
| **Chart.js** | Active / M4 Local | [`chartjs/Chart.js`](https://github.com/chartjs/Chart.js) | 65k+ ⭐ | MIT | Executive dashboard tax regime & compliance distribution charts |
| **QRCode.js** | Active / M4 Local | [`davidshimjs/qrcodejs`](https://github.com/davidshimjs/qrcodejs) | 15k+ ⭐ | MIT | Client-side SUNAT CPE QR rendering (paired with pure-Python SVG QR in M2) |
| **SweetAlert2** | Planned M4 (`static/vendor/`) | [`sweetalert2/sweetalert2`](https://github.com/sweetalert2/sweetalert2) | 17k+ ⭐ | MIT | Unified confirmation dialogs (e.g., SUNAT live mode confirmation, deletions) |
| **Notyf** | Planned M4 (`static/vendor/`) | [`caroso1222/notyf`](https://github.com/caroso1222/notyf) | 3.5k+ ⭐ | MIT | Consistent toast notifications |
| **Tom Select** | Planned M4 (`static/vendor/`) | [`orchidjs/tom-select`](https://github.com/orchidjs/tom-select) | 3k+ ⭐ | Apache-2.0 | Searchable dropdowns for client/RUC selectors |
| **Flatpickr** | Planned M4 (`static/vendor/`) | [`flatpickr/flatpickr`](https://github.com/flatpickr/flatpickr) | 16k+ ⭐ | MIT | Consistent date pickers for invoices and accounting calculators |
| **Tippy.js** | Planned M4 (`static/vendor/`) | [`atomiks/tippyjs`](https://github.com/atomiks/tippyjs) | 12k+ ⭐ | MIT | Accessible tooltips for tax fields, detracciones, and mode badges |
| **Simple-DataTables** | Planned M4 (`static/vendor/`) | [`fiduswriter/Simple-DataTables`](https://github.com/fiduswriter/Simple-DataTables) | 2k+ ⭐ | LGPL-3.0 | Interactive sortable/searchable client & SIRE proposal tables |

## 3. Optional / Future Python Extras (Declared in `requirements.txt`)
- `segno` ([`heuer/segno`](https://github.com/heuer/segno), 1k+ ⭐): Pure-Python SVG/PNG QR generator (or stdlib pure-Python QR fallback in M2).
- `fpdf2` ([`py-pdf/fpdf2`](https://github.com/py-pdf/fpdf2), 1.4k+ ⭐): Pure-Python PDF generation fallback.
- `num2words` ([`savoirfairelinux/num2words`](https://github.com/savoirfairelinux/num2words), 1k+ ⭐): Spanish amount-in-words helper (`SON: ... SOLES`).
- `pytest` / `httpx`: External test runner and HTTP client (M1 core tests use stdlib `unittest` + `urllib.request` + ephemeral `uvicorn.Server` so they run 100% offline with zero extra packages).
