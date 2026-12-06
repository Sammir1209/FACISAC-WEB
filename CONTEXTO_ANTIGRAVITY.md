# CONTEXTO PARA ANTIGRAVITY (Memoria Completa del Proyecto FACISAC-WEB)

> **Instrucción para Antigravity al abrir este repositorio en otra laptop:**
> Este documento resume cómo funciona el proyecto, las mejoras implementadas (R1–R5), los bugs reales resueltos en SUNAT y las reglas permanentes que debes respetar en cada sesión.

---

## 1. Visión General del Negocio y Reglas Permanentes
- **Operación Dual**:
  - **Estudio Contable (`/estudio`)**: gestiona la cartera de empresas clientes (~53 empresas, muchas en **San Martín / Amazonía — Ley N° 27037 Exonerado de IGV**).
  - **Empresa FACISAC (`/facisac`)**: módulo completamente independiente para **`FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C.` (`RUC 20603462476`)** con su propio Facturador, Compras (RCE), Ventas (RVIE/CPE), AFPnet & Planilla y Alertas SUNAT, sin mezclarse con la lista de clientes del estudio (`exclude_ruc=20603462476`).
- **Regla de Oro (Cero Datos Inventados)**: Todas las consultas, extracciones de APIs, emisiones SEE-SOL y ediciones SIRE RCE se ejecutan contra los portales/APIs oficiales de SUNAT usando las credenciales reales almacenadas en `clients` y `sunat_api_config` (en pruebas automatizadas se usan mocks deterministas locales).
- **Regla Permanente de GitHub (R5)**:
  - **SIEMPRE** subir toda mejora verificada (código, corrección o documentación) a **`https://github.com/Sammir1209/FACISAC-WEB.git`** en la rama **`main`**.
  - **Antes de hacer `git commit` y `git push origin main`**: verificar `.gitignore` y comprobar con `git status` / `git ls-files` que **`facisac.db`**, **`.env`**, **`evidencias/`**, **`node_modules/`** y **`.next/`** NO estén rastreados ni en stage.

---

## 2. Arquitectura Actual (Next.js + FastAPI)

### Frontend (`frontend/` — Next.js App Router + TypeScript + Tailwind CSS v4 + Lucide)
El HTML monolítico heredado (`templates/index.html`) fue **eliminado**. Todas las vistas viven en `frontend/src/app/`:
- **`/` (`page.tsx`)**: Pantalla de inicio dual para elegir entre **Estudio Contable** (`/estudio`) o **Empresa FACISAC** (`/facisac`).
- **`/estudio` (`estudio/layout.tsx` y subrutas)**:
  - Sidebar limpio (**sin** `Edición RCE & Evidencias`, `Posibles Clientes`, `SIRE Automático`, `Facturador Electrónico` ni `Centro AFPnet & Planilla`, que ahora viven dentro de cada cliente).
  - `/estudio`: Dashboard del Estudio (`exclude_ruc=20603462476`).
  - `/estudio/clientes`: Tarjetas de clientes; al hacer clic en el **nombre o razón social** se navega a `/estudio/clientes/[id]`.
  - `/estudio/clientes/[id]`: Workspace dedicado por cliente con 5 pestañas:
    1. **Información & Credenciales** (edición, claves SOL/AFP).
    2. **RCE & Evidencias** (ejecución en vivo, tabla de comprobantes retenidos por inconsistencia BI/IGV, visor de capturas `/evidencias/...`).
    3. **SIRE Compras & Ventas (RCE / RVIE) + CPE** (extracción paginada `POST /api/rapifac/sire-extract/{ruc}` y caché `GET /api/rapifac/sire-cache/{ruc}` + Explorador CPE SEE-SOL).
    4. **Facturador Electrónico Aislado** (`GET/POST /api/emitter-config?ruc={client.ruc}`, emisión Factura/Boleta/NC con `emitter_ruc`, A4/80mm + QR sin filtrar cuentas bancarias de FACISAC a otros clientes, y **eliminación** `DELETE /api/invoices/{id}`).
    5. **AFPnet & Planilla** (generador de planilla 16 columnas, consulta masiva, simulador SBS).
  - `/estudio/cumplimiento`, `/estudio/finanzas`, `/estudio/apis-sunat`, `/estudio/herramientas`.
- **`/facisac` (`facisac/page.tsx`)**: Módulo independiente de `20603462476` con Resumen & Alertas SUNAT, Facturador FACISAC, Compras RCE, Ventas RVIE/CPE y AFPnet & Planilla.
- **Proxy (`frontend/next.config.ts`)**: Reescribe `/api/:path*`, `/evidencias/:path*` y `/static/:path*` hacia `BACKEND_URL` (`http://127.0.0.1:8000`) con `experimental.proxyTimeout: 120000` para soportar flujos Playwright/SIRE de larga duración.

### Backend (`main.py`, `app/`, `scripts/`)
- `GET /` en `app/routers/system.py` retorna JSON de salud: `{"service": "FACISAC-WEB API", "status": "ok", "frontend": "Next.js"}`.
- **Aislamiento Facturador (`app/routers/system.py`, `app/routers/invoices.py`, `scripts/sunat_invoice_runner.py`)**:
  - FACISAC (`20603462476`) usa claves `emitter_*` en `app_settings`; cada cliente usa `emitter_profile:{ruc}` aislado.
  - `POST /api/emitter-config` resuelve `target_ruc` desde query `?ruc=` o body (`ruc` / `emitter_ruc`) para evitar sobrescritura cruzada.
  - `GET /api/dashboard` con `exclude_ruc` excluye FACISAC de métricas del estudio y filtra `facisac_billing` estrictamente por `WHERE emitter_ruc = '20603462476'`.

---

## 3. Auditoría R1: Flujo SIRE RCE / RVIE y Guardia BI / IGV

1. **Mapeo de campos BI e IGV (`scripts/sunat_rce_runner.py`, `scripts/sunat_api_client.py`)**:
   - En RCE `PUT .../propuestarce/{per}` se trasladan `mtoBIGravadaDG` → `mtoBIGravadaDNG` e `mtoIgvIpmDG` → `mtoIGVDNG` sumando los importes previos de `DNG` y normalizando fechas `DD/MM/YYYY` sin `-0.00`.
   - En `fetch_sire_rce_summary` se corrigió el cálculo de `rce_base` y `rce_igv` para sumar `DG + DGNG + DNG + ValorAdqNG` (evitando que caiga a `0` tras mover `DG -> DNG`), y se añadieron `fetch_sire_rce_records` y `fetch_sire_rvie_records` con paginación completa y fallback automático `400/404` para RVIE.
2. **Guardia Obligatoria de Consistencia BI vs IGV (`validate_rce_bi_igv_consistency`)**:
   - **Reglas**: detecta `IGV_SIN_BI` (`IGV ≠ 0` y `BI = 0`), `BI_SIN_IGV` (`|BI| > 0.05` y `IGV = 0`), `SIGNO_INCONSISTENTE` (signos opuestos) y `RATIO_IGV_ANOMALO` (tanto sub-unitario `< 1.0` como fuera del rango `5%–25%`).
   - **Modo Turbo API y Respaldo UI**: cualquier comprobante inconsistente **NUNCA** se envía por `PUT` ni se guarda en SUNAT (`Cancelar` en modal UI); se agrega a `flagged_docs`, activa `needs_review = 1` en `clients` y persiste en `rce_edits` con `status = 'REVISION_MANUAL'` y `flagged_docs_json`.

---

## 4. Notas Operativas en Windows
- **Launcher**: Usar `Iniciar_FACISAC.bat` (agrega `%LOCALAPPDATA%\Programs\nodejs` al `PATH` si existe, compila `frontend\.next` si falta, y abre FastAPI `:8000` + Next.js `:3000`).
- **Shell en Windows**: PowerShell 5.1 no soporta `&&` ni `||`; usa `;` o scripts `.py` dedicados.
- **Reinicio de servidor**: tras modificar archivos en `app/` o `scripts/`, reiniciar `uvicorn main:app --host 127.0.0.1 --port 8000`; tras cambios en `frontend/`, reconstruir con `npm run build`.
- **Despliegue Cloud**: `app/db.py` soporta SQLite local (`facisac.db`) y Supabase PostgreSQL (`DATABASE_URL`). `vercel.json` enruta la API a `main.py` y `render.yaml` configura el backend Python + Playwright.
