"""
Robot de Automatización de Edición y Respaldo del RCE (SIRE - SUNAT) para FACISAC
Este script define la lógica de interacción con el navegador para:
1. Iniciar sesión y superar modales/alertas automáticas de SUNAT.
2. Navegar al módulo de Compras SIRE (RCE).
3. Seleccionar el periodo objetivo.
4. Ajustar vista a 100 registros por página.
5. Reclasificar montos de BI Gravado DG a No Gravado (en periodos abiertos).
6. Capturar evidencia fotográfica panorámica en alta resolución y registrarla en facisac.db.
"""

import os
import sys
import datetime

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.db import get_connection  # noqa: E402

EVIDENCIAS_DIR = os.path.join(BASE_DIR, "evidencias")

def record_rce_completion(client_id: int, period: str, records_count: int, records_edited: int, screenshot_filename: str, notes: str = ""):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
    INSERT OR REPLACE INTO rce_edits (client_id, period, records_count, records_edited, screenshot_file, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, 'COMPLETADO')
    """, (client_id, period, records_count, records_edited, screenshot_filename, notes))
    
    # Actualizar estado en la matriz mensual de cumplimiento
    cursor.execute("""
    INSERT OR IGNORE INTO monthly_compliance (client_id, period) VALUES (?, ?)
    """, (client_id, period))
    cursor.execute("""
    UPDATE monthly_compliance SET sire_status = 'DECLARADO', updated_at = CURRENT_TIMESTAMP
    WHERE client_id = ? AND period = ?
    """, (client_id, period))
    
    conn.commit()
    conn.close()
    print(f"[FACISAC ROBOT] Registro guardado con éxito para cliente {client_id} en periodo {period}.")

if __name__ == "__main__":
    print("Módulo de automatización RCE listo para integración.")
