# CONTEXTO PARA ANTIGRAVITY (Memoria Completa del Proyecto FACISAC-WEB)

> **Instrucción para Antigravity al abrir este repositorio en otra laptop:**
> Este documento resume exactamente cómo funciona el proyecto, qué se implementó, qué bugs reales se resolvieron en SUNAT y qué reglas debes respetar para continuar sin perder contexto.

---

## 1. Visión General del Negocio
- **Estudio Contable**: FACISAC (RUC `20603462476`), gestiona ~53 empresas clientes (muchas en **San Martín / Amazonía — Ley N° 27037 Exonerado de IGV**).
- **Regla de Oro**: **CERO simulaciones ni datos inventados**. Todas las consultas, extracciones de APIs, emisiones SEE-SOL y ediciones SIRE RCE se ejecutan contra los portales/APIs oficiales de SUNAT usando las credenciales reales almacenadas en `clients` y `sunat_api_config`.

---

## 2. Lo que ya se implementó y verificó en vivo

### A. Facturación Electrónica y SEE-SOL (`app/routers/invoices.py`, `scripts/sunat_invoice_runner.py`)
- **Exonerado IGV (Ley 27037 - Promoción de la Amazonía)**: al seleccionar Mes y Año de contabilidad, el formulario autocompleta la descripción en `2. Conceptos / Servicios`.
- **Diseños de impresión**: quedaron activos únicamente el diseño oficial **A4 Ejecutivo** y la **Ticketera**.
- **Notas de Crédito / Anulación**: flujo conectado a la sesión SUNAT SEE-SOL.

### B. Centro de APIs SIRE y Explorador CPE (`app/routers/rapifac_flow.py`, `scripts/sunat_api_extractor.py`, `scripts/sunat_cpe_consultor.py`)
- Se corrigió el bug de redirección en login SOL: `"e-menu.sunat.gob.pe" in url` hacía match prematuro con el parámetro `originalUrl=...` de `api-seguridad.sunat.gob.pe`; se cambió a `.startswith("https://e-menu.sunat.gob.pe")`.
- Credenciales API SIRE de clientes almacenadas en `sunat_api_config` y consultadas vía OAuth2 (`scripts/sunat_api_client.py`).

### C. Robot SIRE RCE — Traslado `Dest Grav` → `Dest No Grav = 0.00` (`scripts/sunat_rce_runner.py`)
Esta fue la automatización principal perfeccionada y probada con múltiples empresas reales (`SUPERMARKET EL GOOL SAC`, `HONGZHI S.A.C.`, `GRUPO EMPRESARIAL BEEN 10 EIRL`, `EJUMOSA E.I.R.L.`, `HONGWANG SAC`, `GUERRERO RENGIFO VALERIA`):

1. **Navegación directa y superación de modales SUNAT**:
   - Login SOL → `#btnWithOutCode` ("Continuar sin código", espera `domcontentloaded` 30s + detección inmediata de errores `#divMensajeError, .alert-danger, #spanMensajeError`).
   - Omisión de `#ifrVCE` ("Finalizar", "Continuar sin confirmar", "Ver más tarde").
   - Navegación directa al módulo SIRE RCE (Gestión de Compras):
     `https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm?action=execute&code=60.2.2.1.1&s=ww1`
   - `_dismiss_sire_modals()` antes y después de seleccionar Año/Mes (`Aceptar`), evitando que avisos `ngb-modal-window` (p. ej. en empresas con 0 compras) bloqueen el clic en **Propuesta del RCE**.
2. **Regla contable implementada**:
   - Detectar todo comprobante donde `abs(mtoBIGravadaDG) > 0.0001` o `abs(mtoIgvIpmDG) > 0.0001` (**incluyendo negativos `-xx`** como Notas de Crédito, ej. `-15.04` / `-2.71`).
   - Trasladar `Base Imp Dest Grav` (`#mtoBIGravadaDG`) → `Base Imp Dest No Grav` (`#mtoBIGravadaDNG`) e `IGV / IPM Dest Grav` (`#mtoIgvIpmDG`) → `IGV / IMP Dest No Grav` (`#mtoIgvIpmDNG`), sumando si ya existía monto previo en `Dest No Grav` y dejando `Dest Grav` en `0.00`.
   - `_fmt_num()` evita valores `-0.00` y `_build_rce_put_payload()` normaliza `fecEmision` y `fecEmisionMod` (en `documentoMod`) a `DD/MM/YYYY`.
3. **Modo Turbo (`httpx` + `tenacity` + `ThreadPoolExecutor`)**:
   - Playwright captura el header `Authorization: Bearer ...` de `api-sire.sunat.gob.pe` al abrir `Propuesta del RCE`.
   - En un hilo dedicado (`ThreadPoolExecutor` para no chocar con el event loop interno de `sync_playwright`), `httpx.AsyncClient` descarga todas las páginas (`perPage=100`) y ejecuta `PUT .../v1/contribuyente/migeigv/libros/rce/propuesta/web/propuestarce/{periodo}` en paralelo (`Semaphore(5)`) con reintentos `tenacity`.
   - Espera `0.6s` y hace post-verificación real contra SUNAT confirmando `mtoBIGravadaDG == 0.0` y `mtoIgvIpmDG == 0.0` (`verified_zero`).
   - Si algún comprobante fallara en API, cae automáticamente al **respaldo UI** (checkbox → `Complementar Propuesta` → `Editar` → `Guardar` → confirmar).
   - Si hubo ediciones, pulsa **Actualizar** → **Si** (sin tilde) y centra el scroll horizontal de la tabla en `BI Gravado DG .. Total CP` para tomar la captura `full_page=True` en `evidencias/` y guardarla en `rce_edits`.

### D. Interfaz Web y Modales (`templates/index.html`, `app/routers/sire_accounting.py`)
- **Popup Central de Carga (`#rce-job-modal`, `z-index: 9990`)**:
  - Altura máxima fija (`max-h-[85vh]`) con cuerpo scrollable (`overflow-y-auto`) para mantener sus dimensiones al mostrar la captura.
  - 3 tarjetas en vivo: `Total Propuesta`, `Por Editar (DG ≠ 0)`, `Editados (X / Y)`.
  - Barra de progreso real, 4 etapas visuales, comprobante actual (`job-current-doc`), bitácora completa (`logs` guardados en `RCE_JOBS[job_id]` para no perder ningún ítem entre polls de `400ms`), y miniatura de evidencia.
- **Visor de Captura (`#image-modal`, `z-index: 9999`)**:
  - Marco corporativo **FACISAC** (`#0B2B5E` → `#0A58A8`), compacto (`max-w-4xl`, imagen `max-h-[68vh]`), botón `✕ Cerrar` en cabecera, cierre al hacer clic fuera del marco y enlace para abrir en pestaña nueva.

---

## 3. Notas Operativas para el Siguiente Antigravity
- **Shell en Windows**: PowerShell 5.1 no soporta `&&` ni `||`; usa `;` o scripts `.py` dedicados.
- **Reinicio de servidor**: tras modificar archivos en `app/` o `scripts/`, siempre reiniciar `uvicorn main:app --host 127.0.0.1 --port 8000` (los cambios en `templates/index.html` solo requieren `Ctrl+R` en el navegador).
- **Despliegue Cloud**: `app/db.py` soporta SQLite local (`facisac.db`) y Supabase PostgreSQL (`DATABASE_URL`). `vercel.json` apunta a `main.py` y `render.yaml` configura el backend Python + Playwright.
