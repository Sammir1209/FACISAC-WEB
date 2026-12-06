# FACISAC-WEB — Sistema Integral Contable y Automatización SUNAT (SIRE / SEE-SOL)

Aplicación web y motor de automatización contable para **FACISAC Estudio Contable** y la empresa independiente **FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C. (`RUC 20603462476`)**, construida con **Next.js (App Router + TypeScript + Tailwind CSS + Lucide)** en `frontend/` y **FastAPI + Playwright + httpx/tenacity** en el backend Python, con soporte dual para **SQLite local** (`facisac.db`) y **PostgreSQL en Supabase** (`DATABASE_URL`).

> **¿Vas a abrir este proyecto en Antigravity en otra laptop?**
> Lee primero [CONTEXTO_ANTIGRAVITY.md](CONTEXTO_ANTIGRAVITY.md): contiene la arquitectura actualizada, reglas de negocio R1–R5, el historial técnico de SUNAT SIRE y la regla permanente de GitHub.

---

## Arquitectura del Proyecto

```text
FACISAC-WEB/
├── main.py                          # Entrypoint FastAPI ASGI + CORS + Lifespan (init_schema)
├── Iniciar_FACISAC.bat              # Launcher local Windows (Backend FastAPI :8000 + Next.js :3000)
├── vercel.json                      # Rewrites para API FastAPI en Vercel (/api/*, /static/*, /evidencias/*)
├── render.yaml                      # Blueprint para despliegue de backend Python + Playwright en Render
├── .env.example                     # Variables de entorno (Supabase DATABASE_URL, CORS, etc.)
├── requirements.txt                 # Dependencias cloud (Vercel / Supabase)
├── requirements-local.txt           # Dependencias completas locales / Render (+ Playwright)
├── app/
│   ├── db.py                        # Conexión dual SQLite / PostgreSQL (Supabase) + migraciones (incl. flagged_docs_json)
│   ├── schemas.py                   # Modelos Pydantic
│   ├── state.py                     # Estado en memoria de jobs (RCE_JOBS) y carpetas evidencias/exports/static
│   └── routers/
│       ├── system.py                # Salud JSON (/), Dashboard (/api/dashboard), FACISAC (/api/facisac/company) y emitter-config aislado por RUC
│       ├── management.py            # Clientes (exclude_ruc, detalle por ID), checklist mensual, FV 3800, finanzas, prospectos
│       ├── invoices.py              # Facturador Electrónico, Notas de Crédito, eliminación DELETE y envío SEE-SOL por emitter_ruc
│       ├── sire_accounting.py       # Endpoints RCE (/api/rce/run, /status, /rce-history con flagged_docs) y resumen SIRE
│       ├── rapifac_flow.py          # Matriz de APIs SIRE, extracción paginada RCE/RVIE (/sire-extract, /sire-cache) y CPE SEE-SOL
│       └── afp.py                   # Centro AFPnet, planillas 16 columnas y comisiones SBS
├── scripts/
│   ├── sunat_rce_runner.py          # Robot SIRE RCE Modo Turbo + Respaldo UI con guardia BI/IGV (validate_rce_bi_igv_consistency)
│   ├── sunat_api_client.py          # Conector OAuth2 oficial para api-sire.sunat.gob.pe (resumen + extracción paginada RCE/RVIE)
│   ├── sunat_api_extractor.py       # Extractor automático de credenciales API SIRE desde SOL
│   ├── sunat_cpe_consultor.py       # Consulta CPE SEE-SOL
│   ├── sunat_invoice_runner.py      # Emisión, anulación y NC en SEE-SOL con resolución dinámica de RUC emisor
│   └── export_excel.py              # Exportación Excel Pro
├── frontend/                        # Aplicación Next.js (App Router, Tailwind CSS v4, Lucide Icons)
│   ├── next.config.ts               # Rewrites /api/*, /evidencias/*, /static/* -> http://127.0.0.1:8000 (proxyTimeout: 120s)
│   └── src/app/
│       ├── page.tsx                 # Pantalla de inicio dual: Estudio Contable (/estudio) vs Empresa FACISAC (/facisac)
│       ├── estudio/
│       │   ├── page.tsx             # Dashboard del Estudio (excluye FACISAC de la cartera)
│       │   ├── clientes/page.tsx    # Tarjetas de clientes; clic en razón social abre /estudio/clientes/[id]
│       │   ├── clientes/[id]/page.tsx # Workspace completo del cliente (Info, RCE, SIRE RCE/RVIE, Facturador aislado, AFPnet)
│       │   ├── cumplimiento/page.tsx # Matriz mensual SIRE/PDT/PLAME/AFP
│       │   ├── finanzas/page.tsx    # Ingresos, gastos fijos y ahorro neto
│       │   ├── apis-sunat/page.tsx  # Centro de APIs OAuth2 SUNAT
│       │   └── herramientas/page.tsx # FV 3800, Subsidio/Feriados y Guía SUNAT/SUNAFIL
│       └── facisac/page.tsx         # Módulo independiente FACISAC (Resumen/Alertas, Facturador, RCE, RVIE/CPE, AFPnet)
└── tests/
    ├── test_rce_sire.py             # Pruebas unitarias R1 (guardia BI/IGV, payload PUT, extracción RCE/RVIE)
    ├── test_backend_isolation.py    # Pruebas de aislamiento por cliente, exclude_ruc y Facturador
    └── test_acceptance.py           # Pruebas de aceptación E2E del backend
```

*(El archivo heredado `templates/index.html` fue eliminado tras completar la migración a Next.js).*

---

## Inicio Rápido en Local (Windows / otra laptop)

### 1. Clonar e instalar dependencias (Python + Node.js)
```powershell
git clone https://github.com/Sammir1209/FACISAC-WEB.git
cd FACISAC-WEB
python -m pip install -r requirements-local.txt
playwright install chromium
cd frontend
npm install
npm run build
```

### 2. Base de datos local (`facisac.db`) o Supabase
- **Opción A (Local SQLite)**: Por seguridad `.gitignore` excluye `facisac.db`. Copia tu `facisac.db` privado desde tu laptop anterior a la raíz del proyecto (`FACISAC-WEB/facisac.db`). Si no existe, `init_schema()` crea el esquema vacío automáticamente.
- **Opción B (Supabase PostgreSQL)**: Crea un archivo `.env` basado en `.env.example` y define `DATABASE_URL` con el Connection String (Pooler) de Supabase.

### 3. Iniciar sistema completo
Opción recomendada: hacer doble clic en **`Iniciar_FACISAC.bat`** (detecta Node.js en `%LOCALAPPDATA%\Programs\nodejs`, compila `frontend\.next` si falta, levanta FastAPI en `127.0.0.1:8000` y Next.js en `localhost:3000`).

O manualmente en dos terminales:
```powershell
# Terminal 1 — Backend FastAPI
uvicorn main:app --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend Next.js
cd frontend
npm run start
```
Abrir en el navegador: **http://localhost:3000**

---

## Pruebas Automatizadas

```powershell
# Backend (unit + aislamiento + aceptación)
python -m unittest discover -s tests -v
python test_app_routes.py

# Frontend (typecheck + build)
cd frontend
npx tsc --noEmit
npm run build
```

---

## Despliegue en Producción

### 1. Base de Datos en **Supabase**
1. Crea un proyecto en Supabase y copia la URI del **Session Pooler** (puerto `6543` o `5432`).
2. `app/db.py` detecta automáticamente `DATABASE_URL` (`is_postgres()`) y traduce consultas SQLite a PostgreSQL usando `psycopg`.
3. Al iniciar la app por primera vez, `lifespan` ejecuta `init_schema()` y aplica todas las tablas y columnas (incluida `flagged_docs_json` en `rce_edits`).

### 2. Frontend Next.js & API en **Vercel / Render**
- **Frontend Next.js (`frontend/`)**: En Vercel, configura el **Root Directory** en `frontend` y define `BACKEND_URL` apuntando a tu servicio backend (Render o Vercel Python). Las rutas `/api/:path*`, `/evidencias/:path*` y `/static/:path*` se reescriben automáticamente vía `frontend/next.config.ts`.
- **Backend FastAPI en Vercel**: `vercel.json` en la raíz enruta `/api/(.*)`, `/evidencias/(.*)`, `/static/(.*)` y `/` hacia `/main.py`. Configura `DATABASE_URL`, `ALLOWED_ORIGINS` y `FACISAC_EXECUTION_MODE=SUNAT`.
- **Backend + Automatización Playwright en Render**: Usa `render.yaml` (`pip install -r requirements-local.txt && playwright install chromium` y `uvicorn main:app --host 0.0.0.0 --port $PORT`). *Nota*: en Linux sin interfaz gráfica ajusta `headless=True` si ejecutas Playwright remoto.

---

## Seguridad y Regla Permanente de GitHub

1. **Protección de secretos**: Nunca subas `facisac.db`, `.env`, `.env.*`, `evidencias/`, `node_modules/` ni `.next/` al repositorio. Todos están excluidos en `.gitignore` y contienen (o podrían contener) Claves SOL, secretos API SIRE y capturas reales de clientes.
2. **Regla permanente de GitHub**: Toda mejora nueva, corrección de errores o nueva funcionalidad verificada con pruebas **DEBE confirmarse y subirse siempre** al repositorio oficial **`https://github.com/Sammir1209/FACISAC-WEB.git`** en la rama **`main`**:
   - Verificar previamente con `git status` y `git ls-files` que `facisac.db`, `.env` y `evidencias/` no estén en seguimiento.
   - Ejecutar la suite de pruebas (`python -m unittest discover -s tests -v` y `npm run build` en `frontend/`) antes de hacer `git commit` y `git push origin main`.
