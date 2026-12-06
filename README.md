# FACISAC-WEB — Sistema Integral Contable y Automatización SUNAT (SIRE / SEE-SOL)

Aplicación web y motor de automatización contable para **FACISAC Estudio Contable**, construida con **FastAPI + Jinja2/Tailwind + Playwright + httpx/tenacity**, con soporte dual para **SQLite local** (`facisac.db`) y **PostgreSQL en Supabase** (`DATABASE_URL`), lista para desplegar en **Vercel** y **Render**.

> **¿Vas a abrir este proyecto en Antigravity en otra laptop?**
> Lee primero [CONTEXTO_ANTIGRAVITY.md](CONTEXTO_ANTIGRAVITY.md): contiene todo el contexto técnico, decisiones de diseño y el historial completo de lo construido y probado hasta ahora.

---

## Arquitectura del Proyecto

```text
FACISAC-WEB/
├── main.py                      # Entrypoint FastAPI ASGI + CORS + Lifespan (init_schema)
├── vercel.json                  # Rewrites para despliegue en Vercel
├── render.yaml                  # Blueprint para despliegue de backend + Playwright en Render
├── .env.example                 # Variables de entorno (Supabase DATABASE_URL, CORS, etc.)
├── requirements.txt             # Dependencias cloud (Vercel / Supabase)
├── requirements-local.txt       # Dependencias completas locales / Render (+ Playwright)
├── app/
│   ├── db.py                    # Conexión dual SQLite / PostgreSQL (Supabase) + migraciones
│   ├── schemas.py               # Modelos Pydantic
│   ├── state.py                 # Estado en memoria de jobs (RCE_JOBS) y rutas estáticas
│   └── routers/
│       ├── system.py            # Dashboard, KPIs y salud del sistema
│       ├── management.py        # Clientes (53 empresas), checklist mensual, finanzas, prospectos
│       ├── invoices.py          # Facturador Electrónico, Notas de Crédito, A4 Ejecutivo y Ticketera
│       ├── sire_accounting.py   # Endpoints RCE (/api/rce/run, /status, /rce-history) y SIRE
│       ├── rapifac_flow.py      # Matriz de APIs SIRE SUNAT, Explorador CPE SEE-SOL y Dashboard SIRE
│       └── afp.py               # Centro AFPnet y planillas
├── scripts/
│   ├── sunat_rce_runner.py      # Robot SIRE RCE Modo Turbo (httpx + tenacity) + respaldo UI Playwright
│   ├── sunat_api_client.py      # Conector OAuth2 oficial para api-sire.sunat.gob.pe
│   ├── sunat_api_extractor.py   # Extractor automático de credenciales API SIRE desde SOL
│   ├── sunat_cpe_consultor.py   # Consulta CPE SEE-SOL (11.5.3.1.2 / 11.5.4.1.4)
│   ├── sunat_invoice_runner.py  # Emisión y anulación/nota de crédito en SEE-SOL
│   └── export_excel.py          # Exportación Excel Pro
└── templates/
    └── index.html               # SPA completa (Tailwind + Lucide + Modales en vivo + Visor FACISAC)
```

---

## Inicio Rápido en Local (Windows / otra laptop)

### 1. Clonar e instalar dependencias
```powershell
git clone https://github.com/Sammir1209/FACISAC-WEB.git
cd FACISAC-WEB
python -m pip install -r requirements-local.txt
playwright install chromium
```

### 2. Base de datos local (`facisac.db`) o Supabase
- **Opción A (Local SQLite)**: Por seguridad `.gitignore` excluye `facisac.db`. Copia tu `facisac.db` privado desde tu laptop anterior a la raíz del proyecto (`FACISAC-WEB/facisac.db`). Si no existe, `init_db.py` / `init_schema()` crea el esquema vacío automáticamente.
- **Opción B (Supabase PostgreSQL)**: Crea un archivo `.env` basado en `.env.example` y define `DATABASE_URL` con el Connection String (Pooler) de Supabase.

### 3. Iniciar servidor
```powershell
uvicorn main:app --host 127.0.0.1 --port 8000
```
Abrir en el navegador: **http://127.0.0.1:8000**

---

## Despliegue en Producción

### 1. Base de Datos en **Supabase**
1. Crea un proyecto en Supabase y copia la URI del **Session Pooler** (puerto `6543` o `5432`).
2. `app/db.py` detecta automáticamente `DATABASE_URL` (`is_postgres()`) y traduce consultas SQLite (`?`, `INSERT OR IGNORE`) a PostgreSQL usando `psycopg`.
3. Al iniciar la app por primera vez, `lifespan` ejecuta `init_schema()` y crea todas las tablas en Supabase.

### 2. Web / Frontend en **Vercel**
1. Importa el repositorio `Sammir1209/FACISAC-WEB` en Vercel (`vercel.json` ya apunta `/(*)` a `/main.py`).
2. En **Environment Variables** de Vercel agrega:
   - `DATABASE_URL`: URI de conexión de Supabase.
   - `ALLOWED_ORIGINS`: `*` (o la URL de tu dominio).
   - `FACISAC_EXECUTION_MODE`: `SUNAT`.

### 3. Backend + Automatización en **Render**
1. En Render crea un **Blueprint** o **Web Service** conectado a `Sammir1209/FACISAC-WEB` (usa `render.yaml` incluido en la raíz).
2. Configura `DATABASE_URL` (Supabase) en las variables de entorno de Render.
3. Render ejecutará `pip install -r requirements-local.txt && playwright install chromium` y levantará `uvicorn main:app --host 0.0.0.0 --port $PORT`.
4. *Nota*: En servidores Linux sin interfaz gráfica (como Render), si deseas ejecutar Playwright en el servidor remoto en lugar de local, ajusta `headless=True` en `scripts/sunat_rce_runner.py` (por defecto está en `headless=False` para supervisión visual en Windows).

---

## Seguridad
Nunca subas `facisac.db`, `.env` ni la carpeta `evidencias/` a repositorios públicos, ya que contienen Usuarios/Claves SOL, secretos API SIRE y capturas de comprobantes reales de clientes. Todos están protegidos en `.gitignore`.
