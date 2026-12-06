"""
Exportador Corporativo Gerencial de Excel FACISAC (.xlsx / .xlsm con Dashboard, Gráficos, Fórmulas y Macros VBA)
Paleta: Azul Marino (#1E3A8A), Celeste (#0284C7 / #E0F2FE), Esmeralda (#059669) y Gris (#F8FAFC / #CBD5E1).
"""

import os
import subprocess
import sys
from datetime import datetime
import openpyxl
from openpyxl.chart import BarChart, PieChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.formatting.rule import CellIsRule, DataBarRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.drawing.image import Image as XLImage

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.db import get_connection  # noqa: E402

LOGO_PATH = os.path.join(BASE_DIR, "static", "logo_facisac.png")

FILL_NAVY = PatternFill("solid", fgColor="1E3A8A")
FILL_DARK = PatternFill("solid", fgColor="0F172A")
FILL_BLUE = PatternFill("solid", fgColor="2563EB")
FILL_SKY = PatternFill("solid", fgColor="E0F2FE")
FILL_ZEBRA = PatternFill("solid", fgColor="F8FAFC")
FILL_GRAY = PatternFill("solid", fgColor="F1F5F9")
FILL_EMERALD_SOFT = PatternFill("solid", fgColor="DCFCE7")
FILL_AMBER_SOFT = PatternFill("solid", fgColor="FEF3C7")
FILL_INACTIVE = PatternFill("solid", fgColor="FEE2E2")
FILL_WHITE = PatternFill("solid", fgColor="FFFFFF")

FONT_TITLE = Font(name="Segoe UI", size=15, bold=True, color="FFFFFF")
FONT_SUBTITLE = Font(name="Segoe UI", size=10, italic=True, color="1E3A8A")
FONT_HEADER = Font(name="Segoe UI", size=10, bold=True, color="FFFFFF")
FONT_SECTION = Font(name="Segoe UI", size=11, bold=True, color="1E3A8A")
FONT_BOLD = Font(name="Segoe UI", size=10, bold=True, color="0F172A")
FONT_KPI_LABEL = Font(name="Segoe UI", size=9, bold=True, color="475569")
FONT_KPI_VALUE = Font(name="Segoe UI", size=16, bold=True, color="1E3A8A")
FONT_REGULAR = Font(name="Segoe UI", size=10, color="1E293B")
FONT_MONO = Font(name="Consolas", size=10, color="0F172A")
FONT_LINK = Font(name="Segoe UI", size=10, bold=True, color="0284C7", underline="single")

THIN_GRAY = Side(border_style="thin", color="CBD5E1")
MED_NAVY = Side(border_style="medium", color="1E3A8A")
BORDER_CELL = Border(left=THIN_GRAY, right=THIN_GRAY, top=THIN_GRAY, bottom=THIN_GRAY)
BORDER_TOTAL = Border(top=THIN_GRAY, bottom=MED_NAVY, left=THIN_GRAY, right=THIN_GRAY)
BORDER_CARD = Border(left=MED_NAVY, right=THIN_GRAY, top=THIN_GRAY, bottom=THIN_GRAY)


def configure_print_setup(ws, landscape=True):
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE if landscape else ws.ORIENTATION_PORTRAIT
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def style_banner(ws, title, subtitle, max_col):
    ws.views.sheetView[0].showGridLines = False
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max_col)
    c1 = ws.cell(row=1, column=1, value=f"        {title}")
    c1.font = FONT_TITLE
    c1.fill = FILL_NAVY
    c1.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 40

    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=max_col)
    c2 = ws.cell(row=2, column=1, value=f"        {subtitle}")
    c2.font = FONT_SUBTITLE
    c2.fill = FILL_SKY
    c2.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 22

    if os.path.exists(LOGO_PATH):
        try:
            img = XLImage(LOGO_PATH)
            img.width = 185
            img.height = 54
            ws.add_image(img, "A1")
        except Exception:
            pass


def autofit_columns(ws, min_width=10, max_width=44, skip_rows=4):
    for col in ws.columns:
        max_len = 0
        col_letter = get_column_letter(col[0].column)
        for cell in col:
            if cell.row <= skip_rows:
                continue
            val = str(cell.value or "")
            if val.startswith("="):
                val = "S/ 99,999.00"
            if len(val) > max_len:
                max_len = len(val)
        ws.column_dimensions[col_letter].width = max(min_width, min(max_len + 4, max_width))


def build_clients_sheet(ws, rows, title, subtitle, table_name):
    headers = [
        "N°", "Razón Social / Apellidos y Nombres", "RUC", "Dígito",
        "Régimen Tributario", "Régimen Laboral", "Usuario SOL", "Clave SOL",
        "Código Envío", "Usuario AFP", "Clave AFP", "Honorario (S/)", "Estado"
    ]
    style_banner(ws, title, subtitle, len(headers))
    ws.row_dimensions[3].height = 10
    ws.row_dimensions[4].height = 34  # Espacio para botones/tarjetas redondeadas

    header_row = 5
    ws.row_dimensions[header_row].height = 28
    for idx, h in enumerate(headers, 1):
        cell = ws.cell(row=header_row, column=idx, value=h)
        cell.font = FONT_HEADER
        cell.fill = FILL_BLUE
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER_CELL

    start_data = header_row + 1
    for offset, row in enumerate(rows):
        r_i = start_data + offset
        fee = float(row["monthly_fee"] or 0)
        values = [
            row["order_num"], row["business_name"], row["ruc"], row["last_digit"],
            row["tax_regime"], row["labor_regime"], row["sunat_user"], row["sunat_pass"],
            row["sunat_send_code"], row["afp_user"], row["afp_pass"], fee,
            "Activo" if row["is_active"] else "Inactivo"
        ]
        ws.row_dimensions[r_i].height = 21
        row_fill = FILL_INACTIVE if not row["is_active"] else (FILL_ZEBRA if r_i % 2 == 1 else FILL_WHITE)
        for c_i, val in enumerate(values, 1):
            cell = ws.cell(row=r_i, column=c_i, value=val)
            cell.border = BORDER_CELL
            cell.fill = row_fill
            cell.font = FONT_MONO if c_i in (3, 4, 7, 8, 9, 10, 11) else FONT_REGULAR
            if c_i in (1, 3, 4, 13):
                cell.alignment = Alignment(horizontal="center", vertical="center")
            elif c_i == 12:
                cell.number_format = '"S/ "#,##0.00'
                cell.alignment = Alignment(horizontal="right", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center")

    end_data = start_data + max(len(rows) - 1, 0)
    if rows:
        tab = Table(displayName=table_name, ref=f"A{header_row}:M{end_data}")
        tab.tableStyleInfo = TableStyleInfo(
            name="TableStyleMedium2", showFirstColumn=False,
            showLastColumn=False, showRowStripes=True, showColumnStripes=False
        )
        ws.add_table(tab)

        # Formato Condicional para Estado y Barras de Datos en Honorarios
        ws.conditional_formatting.add(
            f"M{start_data}:M{end_data}",
            CellIsRule(operator="equal", formula=['"Activo"'], fill=FILL_EMERALD_SOFT, font=Font(name="Segoe UI", size=10, bold=True, color="065F46")),
        )
        ws.conditional_formatting.add(
            f"M{start_data}:M{end_data}",
            CellIsRule(operator="equal", formula=['"Inactivo"'], fill=FILL_INACTIVE, font=Font(name="Segoe UI", size=10, bold=True, color="991B1B")),
        )
        ws.conditional_formatting.add(
            f"L{start_data}:L{end_data}",
            DataBarRule(start_type="min", end_type="max", color="0284C7"),
        )

    tot_row = end_data + 1
    ws.row_dimensions[tot_row].height = 25
    for c_i in range(1, len(headers) + 1):
        cell = ws.cell(row=tot_row, column=c_i)
        cell.fill = FILL_SKY
        cell.border = BORDER_TOTAL
        cell.font = FONT_BOLD
    ws.cell(row=tot_row, column=2, value=f'=CONCATENATE("TOTAL FILTRADO: ", SUBTOTAL(3, B{start_data}:B{end_data}), " clientes")' if rows else "TOTAL: 0 clientes")
    fee_cell = ws.cell(row=tot_row, column=12, value=f"=SUBTOTAL(9, L{start_data}:L{end_data})" if rows else 0.0)
    fee_cell.number_format = '"S/ "#,##0.00'
    fee_cell.alignment = Alignment(horizontal="right", vertical="center")

    ws.freeze_panes = f"C{start_data}"
    autofit_columns(ws)
    configure_print_setup(ws, landscape=True)
    return end_data


def build_invoices_sheet(ws, invoices_list):
    headers = [
        "ID", "Tipo", "Serie-Correlativo", "Fecha Emisión", "RUC / DNI Cliente",
        "Cliente Receptor", "Moneda", "Forma Pago", "Op. Gravada / Exon.", "IGV", "Total", "Estado"
    ]
    style_banner(
        ws,
        "FACISAC — REGISTRO DE COMPROBANTES ELECTRÓNICOS EMITIDOS",
        f"Facturas y Boletas del Estudio Contable • Actualizado el {datetime.now().strftime('%d/%m/%Y %H:%M')}",
        len(headers),
    )
    ws.row_dimensions[3].height = 10
    header_row = 4
    ws.row_dimensions[header_row].height = 26
    for idx, h in enumerate(headers, 1):
        c = ws.cell(row=header_row, column=idx, value=h)
        c.font = FONT_HEADER
        c.fill = FILL_NAVY
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = BORDER_CELL

    start_data = header_row + 1
    for offset, inv in enumerate(invoices_list):
        r_i = start_data + offset
        ws.row_dimensions[r_i].height = 21
        tipo = "FACTURA" if inv["doc_type"] == "01" else ("BOLETA" if inv["doc_type"] == "03" else "NOTA")
        num_str = f"{inv['serie']}-{int(inv['correlative']):06d}"
        base = float(inv["op_gravada"] or 0) + float(inv["op_exonerada"] or 0)
        vals = [
            inv["id"], tipo, num_str, inv["issue_date"], inv["client_ruc"],
            inv["client_name"], inv["currency"], inv["payment_method"],
            base, float(inv["igv"] or 0), float(inv["total"] or 0), inv["status"]
        ]
        row_fill = FILL_ZEBRA if r_i % 2 == 1 else FILL_WHITE
        for c_i, v in enumerate(vals, 1):
            c = ws.cell(row=r_i, column=c_i, value=v)
            c.border = BORDER_CELL
            c.fill = row_fill
            c.font = FONT_MONO if c_i in (3, 4, 5) else FONT_REGULAR
            if c_i in (1, 2, 3, 4, 5, 7, 12):
                c.alignment = Alignment(horizontal="center", vertical="center")
            elif c_i in (9, 10, 11):
                c.number_format = '"S/ "#,##0.00'
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.alignment = Alignment(horizontal="left", vertical="center")

    end_data = start_data + max(len(invoices_list) - 1, 0)
    if invoices_list:
        tab = Table(displayName="TablaComprobantesFACISAC", ref=f"A{header_row}:L{end_data}")
        tab.tableStyleInfo = TableStyleInfo(name="TableStyleMedium9", showRowStripes=True)
        ws.add_table(tab)

    tot_row = end_data + 1
    ws.row_dimensions[tot_row].height = 24
    for c_i in range(1, len(headers) + 1):
        c = ws.cell(row=tot_row, column=c_i)
        c.fill = FILL_SKY
        c.border = BORDER_TOTAL
        c.font = FONT_BOLD
    ws.cell(row=tot_row, column=6, value=f"TOTAL COMPROBANTES: {len(invoices_list)}")
    for col_idx, col_let in ((9, "I"), (10, "J"), (11, "K")):
        tc = ws.cell(row=tot_row, column=col_idx, value=f"=SUBTOTAL(9, {col_let}{start_data}:{col_let}{end_data})" if invoices_list else 0.0)
        tc.number_format = '"S/ "#,##0.00'
        tc.alignment = Alignment(horizontal="right", vertical="center")

    ws.freeze_panes = f"A{start_data}"
    autofit_columns(ws, skip_rows=3)
    configure_print_setup(ws, landscape=True)


def build_finance_sheet(ws, active_end_row, expenses):
    style_banner(
        ws,
        "FACISAC — RESUMEN FINANCIERO Y AHORRO MENSUAL",
        f"Generado el {datetime.now().strftime('%d/%m/%Y %H:%M')} • Fórmulas enlazadas a Clientes Activos",
        5,
    )
    fixed = [e for e in expenses if e["category"] == "SERVICIO_FIJO"]
    debts = [e for e in expenses if e["category"] == "CUOTA_OBLIGACION"]
    others = [e for e in expenses if e["category"] == "OTRO_GASTO"]

    ws.cell(row=4, column=1, value="SERVICIOS FIJOS").font = FONT_HEADER
    ws.cell(row=4, column=1).fill = FILL_BLUE
    ws.cell(row=4, column=2, value="MONTO (S/)").font = FONT_HEADER
    ws.cell(row=4, column=2).fill = FILL_BLUE
    ws.row_dimensions[4].height = 24

    r = 5
    start_fixed = r
    for item in fixed:
        ws.cell(row=r, column=1, value=item["name"]).border = BORDER_CELL
        ws.cell(row=r, column=1).font = FONT_REGULAR
        c = ws.cell(row=r, column=2, value=float(item["amount"]))
        c.number_format = '"S/ "#,##0.00'
        c.border = BORDER_CELL
        c.font = FONT_MONO
        r += 1
    end_fixed = max(start_fixed, r - 1)
    ws.cell(row=r, column=1, value="TOTAL SERVICIOS FIJOS").font = FONT_BOLD
    ws.cell(row=r, column=1).fill = FILL_SKY
    ws.cell(row=r, column=1).border = BORDER_TOTAL
    ct = ws.cell(row=r, column=2, value=f"=SUM(B{start_fixed}:B{end_fixed})" if fixed else 0.0)
    ct.font = FONT_BOLD
    ct.fill = FILL_SKY
    ct.border = BORDER_TOTAL
    ct.number_format = '"S/ "#,##0.00'
    fixed_total_row = r

    ws.cell(row=4, column=4, value="FLUJO DE CAJA MENSUAL").font = FONT_HEADER
    ws.cell(row=4, column=4).fill = FILL_NAVY
    ws.cell(row=4, column=5, value="IMPORTE (S/)").font = FONT_HEADER
    ws.cell(row=4, column=5).fill = FILL_NAVY

    income_formula = f"=SUM('Clientes Activos'!L6:L{active_end_row})" if active_end_row >= 6 else 0.0
    flow_rows = [
        ("INGRESOS MENSUALES (CLIENTES ACTIVOS)", income_formula, True),
        ("(-) GASTOS FIJOS", f"=B{fixed_total_row}", False),
        ("SALDO OPERATIVO 1", "=E5-E6", True),
    ]
    curr_idx = 8
    debt_start = curr_idx
    for item in debts:
        flow_rows.append((f"(-) {item['name']}", float(item["amount"]), False))
        curr_idx += 1
    debt_end = max(debt_start, curr_idx - 1)
    flow_rows.append(("SUB TOTAL CUOTAS", f"=SUM(E{debt_start}:E{debt_end})" if debts else 0.0, True))
    sub_debt_row = curr_idx
    curr_idx += 1
    flow_rows.append(("SALDO DESPUÉS DE CUOTAS", f"=E7-E{sub_debt_row}", True))
    saldo2_row = curr_idx
    curr_idx += 1

    other_start = curr_idx
    for item in others:
        flow_rows.append((f"(-) {item['name']}", float(item["amount"]), False))
        curr_idx += 1
    other_end = max(other_start, curr_idx - 1)
    other_sum_formula = f"SUM(E{other_start}:E{other_end})" if others else "0"
    flow_rows.append(("AHORRO MENSUAL NETO", f"=E{saldo2_row}-{other_sum_formula}", True))
    net_savings_row = curr_idx

    for idx, (label, val, is_bold) in enumerate(flow_rows, start=5):
        c1 = ws.cell(row=idx, column=4, value=label)
        c2 = ws.cell(row=idx, column=5, value=val)
        c2.number_format = '"S/ "#,##0.00'
        c1.border = BORDER_CELL
        c2.border = BORDER_CELL
        c1.font = FONT_BOLD if is_bold else FONT_REGULAR
        c2.font = FONT_BOLD if is_bold else FONT_MONO
        if is_bold:
            c1.fill = FILL_EMERALD_SOFT if "AHORRO" in label else FILL_GRAY
            c2.fill = FILL_EMERALD_SOFT if "AHORRO" in label else FILL_GRAY

    autofit_columns(ws, min_width=16, max_width=42, skip_rows=3)
    configure_print_setup(ws, landscape=True)
    return fixed_total_row, net_savings_row


def build_executive_dashboard(ws, active_clients, invoices_list, active_end_row, fixed_total_row, net_savings_row):
    ws.views.sheetView[0].showGridLines = False
    style_banner(
        ws,
        "FACISAC — RESUMEN EJECUTIVO GERENCIAL (BI & MACRO-DASHBOARD)",
        f"Control Integral del Estudio Contable • Generado el {datetime.now().strftime('%d/%m/%Y %H:%M')}",
        11,
    )
    ws.row_dimensions[3].height = 10

    # TARJETAS KPI EN FILAS 4-6 CON FÓRMULAS DINÁMICAS
    kpis = [
        ("B", "C", "CLIENTES ACTIVOS", f"=COUNTA('Clientes Activos'!B6:B{active_end_row})" if active_end_row >= 6 else 0, "0", FILL_SKY),
        ("D", "E", "HONORARIOS MENSUALES", f"=SUM('Clientes Activos'!L6:L{active_end_row})" if active_end_row >= 6 else 0, '"S/ "#,##0.00', FILL_SKY),
        ("F", "G", "AHORRO NETO ESTUDIO", f"='Finanzas y Ahorro'!E{net_savings_row}", '"S/ "#,##0.00', FILL_EMERALD_SOFT),
        ("H", "I", "COMPROBANTES EMITIDOS", len(invoices_list), "0", FILL_AMBER_SOFT),
    ]
    ws.row_dimensions[4].height = 18
    ws.row_dimensions[5].height = 28
    ws.row_dimensions[6].height = 10
    for c_start, c_end, label, formula, num_fmt, fill_bg in kpis:
        ws.merge_cells(f"{c_start}4:{c_end}4")
        ws.merge_cells(f"{c_start}5:{c_end}5")
        c_lbl = ws[f"{c_start}4"]
        c_lbl.value = f"  {label}"
        c_lbl.font = FONT_KPI_LABEL
        c_lbl.fill = fill_bg
        c_lbl.alignment = Alignment(horizontal="left", vertical="center")

        c_val = ws[f"{c_start}5"]
        c_val.value = formula
        c_val.font = FONT_KPI_VALUE
        c_val.fill = fill_bg
        c_val.number_format = num_fmt
        c_val.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    # TABLA 1: DISTRIBUCIÓN POR RÉGIMEN TRIBUTARIO (B8:D13)
    ws.cell(row=8, column=2, value="DISTRIBUCIÓN POR RÉGIMEN TRIBUTARIO").font = FONT_SECTION
    reg_headers = ["Régimen Tributario", "Clientes", "Honorarios (S/)"]
    for idx, h in enumerate(reg_headers, 2):
        c = ws.cell(row=9, column=idx, value=h)
        c.font = FONT_HEADER
        c.fill = FILL_NAVY
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = BORDER_CELL

    regimes = sorted({str(r["tax_regime"] or "OTROS") for r in active_clients}) or ["RER", "MYPE Tributario", "Nuevo RUS"]
    reg_start = 10
    for idx, reg in enumerate(regimes):
        r_i = reg_start + idx
        c1 = ws.cell(row=r_i, column=2, value=reg)
        c2 = ws.cell(row=r_i, column=3, value=f'=COUNTIF(\'Clientes Activos\'!E6:E{active_end_row}, B{r_i})' if active_end_row >= 6 else 0)
        c3 = ws.cell(row=r_i, column=4, value=f'=SUMIF(\'Clientes Activos\'!E6:E{active_end_row}, B{r_i}, \'Clientes Activos\'!L6:L{active_end_row})' if active_end_row >= 6 else 0)
        c1.font, c2.font, c3.font = FONT_BOLD, FONT_MONO, FONT_MONO
        c2.alignment = Alignment(horizontal="center", vertical="center")
        c3.number_format = '"S/ "#,##0.00'
        c3.alignment = Alignment(horizontal="right", vertical="center")
        for c in (c1, c2, c3):
            c.border = BORDER_CELL
            c.fill = FILL_ZEBRA if r_i % 2 == 1 else FILL_WHITE
    reg_end = reg_start + len(regimes) - 1

    # TABLA 2: COMPARATIVA FINANCIERA PARA GRÁFICO DE BARRAS (B16:C19)
    fin_hdr_row = reg_end + 3
    ws.cell(row=fin_hdr_row, column=2, value="BALANCE FINANCIERO MENSUAL").font = FONT_SECTION
    ws.cell(row=fin_hdr_row + 1, column=2, value="Concepto").font = FONT_HEADER
    ws.cell(row=fin_hdr_row + 1, column=2).fill = FILL_BLUE
    ws.cell(row=fin_hdr_row + 1, column=3, value="Monto (S/)").font = FONT_HEADER
    ws.cell(row=fin_hdr_row + 1, column=3).fill = FILL_BLUE

    fin_items = [
        ("Ingresos Totales", "='Finanzas y Ahorro'!E5"),
        ("Gastos Fijos", f"='Finanzas y Ahorro'!B{fixed_total_row}"),
        ("Ahorro Neto", f"='Finanzas y Ahorro'!E{net_savings_row}"),
    ]
    fin_start = fin_hdr_row + 2
    for idx, (lbl, form) in enumerate(fin_items):
        r_i = fin_start + idx
        c1 = ws.cell(row=r_i, column=2, value=lbl)
        c2 = ws.cell(row=r_i, column=3, value=form)
        c1.font, c2.font = FONT_BOLD, FONT_MONO
        c2.number_format = '"S/ "#,##0.00'
        c1.border, c2.border = BORDER_CELL, BORDER_CELL
    fin_end = fin_start + len(fin_items) - 1

    # ÍNDICE DE NAVEGACIÓN CON HIPERVÍNCULOS
    nav_row = fin_end + 3
    ws.cell(row=nav_row, column=2, value="NAVEGACIÓN RÁPIDA DEL LIBRO").font = FONT_SECTION
    links = [
        ("Ir a Clientes Activos →", "#'Clientes Activos'!A1"),
        ("Ir a Comprobantes Emitidos →", "#'Comprobantes Emitidos'!A1"),
        ("Ir a Finanzas y Ahorro →", "#'Finanzas y Ahorro'!A1"),
        ("Ir a Cronogramas 2026 →", "#'Cronogramas 2026'!A1"),
    ]
    for idx, (text, target) in enumerate(links):
        c = ws.cell(row=nav_row + 1 + idx, column=2, value=text)
        c.hyperlink = target
        c.font = FONT_LINK

    # GRÁFICO NATIVO 1: DISTRIBUCIÓN POR RÉGIMEN (PieChart)
    pie = PieChart()
    pie.title = "Clientes por Régimen Tributario"
    pie.style = 10
    data_ref = Reference(ws, min_col=3, min_row=9, max_row=reg_end)
    cats_ref = Reference(ws, min_col=2, min_row=reg_start, max_row=reg_end)
    pie.add_data(data_ref, titles_from_data=True)
    pie.set_categories(cats_ref)
    pie.dataLabels = DataLabelList()
    pie.dataLabels.showPercent = True
    pie.width = 14
    pie.height = 8.5
    ws.add_chart(pie, "F8")

    # GRÁFICO NATIVO 2: COMPARATIVA FINANCIERA (BarChart)
    bar = BarChart()
    bar.type = "col"
    bar.style = 10
    bar.title = "Ingresos vs Gastos Fijos vs Ahorro (S/)"
    bar.legend = None
    bar_data = Reference(ws, min_col=3, min_row=fin_hdr_row + 1, max_row=fin_end)
    bar_cats = Reference(ws, min_col=2, min_row=fin_start, max_row=fin_end)
    bar.add_data(bar_data, titles_from_data=True)
    bar.set_categories(bar_cats)
    bar.width = 14
    bar.height = 8.5
    ws.add_chart(bar, "F24")

    for col_let, w in [("A", 3), ("B", 30), ("C", 18), ("D", 20), ("E", 16), ("F", 18), ("G", 16), ("H", 18), ("I", 16)]:
        ws.column_dimensions[col_let].width = w
    configure_print_setup(ws, landscape=True)


def enhance_with_rounded_shapes_and_macro(xlsx_path: str, xlsm_path: str, total_clients: int, total_income: float, net_savings: float) -> str:
    """Agrega botones redondeados interactivos y 4 macros VBA funcionales si Excel COM permite acceso al VBProject."""
    ps_script = f'''
$ErrorActionPreference = "Stop"
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
try {{
    $wb = $excel.Workbooks.Open("{xlsx_path}")
    $ws = $wb.Sheets.Item("Clientes Activos")

    $s1 = $ws.Shapes.AddShape(5, 18, 66, 175, 26)
    $s1.Fill.ForeColor.RGB = 0xFEF2E0
    $s1.Line.ForeColor.RGB = 0xC78402
    $s1.TextFrame2.TextRange.Text = "Clientes Activos: {total_clients}"
    $s1.TextFrame2.TextRange.Font.Size = 10
    $s1.TextFrame2.TextRange.Font.Bold = -1
    $s1.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = 0x8A3A1E

    $s2 = $ws.Shapes.AddShape(5, 205, 66, 195, 26)
    $s2.Fill.ForeColor.RGB = 0xF1F5F9
    $s2.Line.ForeColor.RGB = 0xCBD5E1
    $s2.TextFrame2.TextRange.Text = "Ingresos: S/ {total_income:,.2f}"
    $s2.TextFrame2.TextRange.Font.Size = 10
    $s2.TextFrame2.TextRange.Font.Bold = -1
    $s2.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = 0x0F172A

    $s3 = $ws.Shapes.AddShape(5, 412, 66, 195, 26)
    $s3.Fill.ForeColor.RGB = 0xDCFCE7
    $s3.Line.ForeColor.RGB = 0x10B981
    $s3.TextFrame2.TextRange.Text = "Ahorro Neto: S/ {net_savings:,.2f}"
    $s3.TextFrame2.TextRange.Font.Size = 10
    $s3.TextFrame2.TextRange.Font.Bold = -1
    $s3.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = 0x065F46

    $btn = $ws.Shapes.AddShape(5, 620, 66, 155, 26)
    $btn.Fill.ForeColor.RGB = 0x2563EB
    $btn.Line.Visible = 0
    $btn.TextFrame2.TextRange.Text = "+ Agregar Cliente"
    $btn.TextFrame2.TextRange.Font.Size = 10
    $btn.TextFrame2.TextRange.Font.Bold = -1
    $btn.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = 0xFFFFFF

    $btn2 = $ws.Shapes.AddShape(5, 785, 66, 155, 26)
    $btn2.Fill.ForeColor.RGB = 0x059669
    $btn2.Line.Visible = 0
    $btn2.TextFrame2.TextRange.Text = "Filtrar Dígito RUC"
    $btn2.TextFrame2.TextRange.Font.Size = 10
    $btn2.TextFrame2.TextRange.Font.Bold = -1
    $btn2.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = 0xFFFFFF

    try {{
        $vba = $wb.VBProject.VBComponents.Add(1)
        $vba.CodeModule.AddFromString(@"
Sub AbrirPopupAgregarCliente()
    Dim nombre As String, ruc As String, regimen As String, usu As String, clave As String, hon As String
    nombre = InputBox("Razón Social o Apellidos y Nombres:", "Nuevo Cliente FACISAC")
    If Trim(nombre) = "" Then Exit Sub
    ruc = InputBox("Número de RUC (11 dígitos):", "Nuevo Cliente FACISAC")
    If Len(Trim(ruc)) <> 11 Then
        MsgBox "El RUC debe tener 11 dígitos.", vbExclamation
        Exit Sub
    End If
    regimen = InputBox("Régimen (RER / MYPE Tributario / Nuevo RUS):", "Nuevo Cliente FACISAC", "RER")
    usu = InputBox("Usuario SOL:", "Nuevo Cliente FACISAC")
    clave = InputBox("Clave SOL:", "Nuevo Cliente FACISAC")
    hon = InputBox("Honorario Mensual (S/):", "Nuevo Cliente FACISAC", "100")

    Dim ws As Worksheet
    Set ws = ThisWorkbook.Sheets("Clientes Activos")
    Dim tbl As ListObject
    Set tbl = ws.ListObjects(1)
    Dim nr As ListRow
    Set nr = tbl.ListRows.Add
    nr.Range(1, 1).Value = tbl.ListRows.Count
    nr.Range(1, 2).Value = UCase(Trim(nombre))
    nr.Range(1, 3).Value = Trim(ruc)
    nr.Range(1, 4).Value = Right(Trim(ruc), 1)
    nr.Range(1, 5).Value = regimen
    nr.Range(1, 6).Value = "MYPE"
    nr.Range(1, 7).Value = UCase(Trim(usu))
    nr.Range(1, 8).Value = clave
    nr.Range(1, 12).Value = Val(hon)
    nr.Range(1, 13).Value = "Activo"
    MsgBox "Cliente agregado correctamente a la tabla.", vbInformation, "FACISAC"
End Sub

Sub FiltrarPorUltimoDigito()
    Dim dig As String
    dig = InputBox("Ingresa el último dígito del RUC (0-9) para filtrar, o deja vacío para mostrar todos:", "Filtro Tributario SUNAT")
    Dim ws As Worksheet
    Set ws = ThisWorkbook.Sheets("Clientes Activos")
    Dim tbl As ListObject
    Set tbl = ws.ListObjects(1)
    If Trim(dig) = "" Then
        If ws.FilterMode Then ws.ShowAllData
    Else
        tbl.Range.AutoFilter Field:=4, Criteria1:=Trim(dig)
    End If
End Sub

Sub ExportarHojaPDF()
    Dim outPath As String
    outPath = Environ("USERPROFILE") & "\\Desktop\\FACISAC_" & ActiveSheet.Name & "_" & Format(Date, "yyyymmdd") & ".pdf"
    ActiveSheet.ExportAsFixedFormat Type:=xlTypePDF, Filename:=outPath, Quality:=xlQualityStandard
    MsgBox "PDF exportado en tu Escritorio:" & vbCrLf & outPath, vbInformation, "FACISAC"
End Sub

Sub IrAResumenEjecutivo()
    ThisWorkbook.Sheets("Resumen Ejecutivo").Activate
End Sub
"@)
        $btn.OnAction = "AbrirPopupAgregarCliente"
        $btn2.OnAction = "FiltrarPorUltimoDigito"
        $wb.SaveAs("{xlsm_path}", 52)
        Write-Output "XLSM_OK"
    }} catch {{
        $wb.SaveAs("{xlsx_path}", 51)
        Write-Output "XLSX_SHAPES_OK"
    }}
    $wb.Close($false)
}} finally {{
    $excel.Quit()
    [System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
}}
'''
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True, text=True, timeout=25
        )
        if "XLSM_OK" in res.stdout and os.path.exists(xlsm_path):
            return xlsm_path
        return xlsx_path
    except Exception:
        return xlsx_path


def generate_facisac_excel(output_xlsx_path: str, db_path: str | None = None) -> str:
    conn = get_connection(db_path)

    active_clients = conn.execute(
        "SELECT * FROM clients WHERE is_active = 1 ORDER BY order_num ASC, business_name ASC"
    ).fetchall()
    inactive_clients = conn.execute(
        "SELECT * FROM clients WHERE is_active = 0 ORDER BY order_num ASC, business_name ASC"
    ).fetchall()
    expenses = conn.execute(
        "SELECT * FROM expense_items ORDER BY category ASC, sort_order ASC, id ASC"
    ).fetchall()
    deadlines = conn.execute(
        "SELECT category, code, last_digit, period, due_date FROM tax_deadlines ORDER BY period ASC, category ASC, last_digit ASC"
    ).fetchall()
    invoices = conn.execute(
        "SELECT * FROM invoices ORDER BY id DESC"
    ).fetchall()
    conn.close()

    wb = openpyxl.Workbook()
    ws_dash = wb.active
    ws_dash.title = "Resumen Ejecutivo"
    ws_dash.sheet_properties.tabColor = "1E3A8A"

    ws_act = wb.create_sheet("Clientes Activos")
    ws_act.sheet_properties.tabColor = "059669"
    active_end_row = build_clients_sheet(
        ws_act,
        active_clients,
        "FACISAC — DIRECTORIO DE CLIENTES ACTIVOS",
        f"Actualizado al {datetime.now().strftime('%d/%m/%Y %H:%M')} • Fórmulas dinámicas SUBTOTAL(9)",
        "TablaClientesActivos",
    )

    ws_inv = wb.create_sheet("Comprobantes Emitidos")
    ws_inv.sheet_properties.tabColor = "0284C7"
    build_invoices_sheet(ws_inv, [dict(i) for i in invoices])

    if inactive_clients:
        ws_inact = wb.create_sheet("Clientes Inactivos")
        ws_inact.sheet_properties.tabColor = "DC2626"
        build_clients_sheet(
            ws_inact,
            inactive_clients,
            "FACISAC — CLIENTES INACTIVOS (HISTÓRICO)",
            "Clientes marcados previamente en rojo con los que ya no se trabaja",
            "TablaClientesInactivos",
        )

    ws_fin = wb.create_sheet("Finanzas y Ahorro")
    ws_fin.sheet_properties.tabColor = "D97706"
    expenses_list = [dict(e) for e in expenses]
    fixed_total_row, net_savings_row = build_finance_sheet(ws_fin, active_end_row, expenses_list)

    ws_cron = wb.create_sheet("Cronogramas 2026")
    ws_cron.sheet_properties.tabColor = "475569"
    style_banner(ws_cron, "CRONOGRAMAS OFICIALES SUNAT / SIRE / AFP 2026", "Vencimientos por último dígito del RUC", 5)
    cron_headers = ["Obligación", "Código", "Último Dígito", "Periodo", "Fecha Vencimiento"]
    for i, h in enumerate(cron_headers, 1):
        c = ws_cron.cell(row=4, column=i, value=h)
        c.font = FONT_HEADER
        c.fill = FILL_BLUE
        c.border = BORDER_CELL
        c.alignment = Alignment(horizontal="center", vertical="center")
    for r_i, d in enumerate(deadlines, start=5):
        vals = [d["category"], d["code"], d["last_digit"], d["period"], d["due_date"]]
        for c_i, v in enumerate(vals, 1):
            cell = ws_cron.cell(row=r_i, column=c_i, value=v)
            cell.border = BORDER_CELL
            cell.font = FONT_REGULAR
            cell.alignment = Alignment(horizontal="center", vertical="center")
            if r_i % 2 == 1:
                cell.fill = FILL_ZEBRA
    ws_cron.freeze_panes = "A5"
    autofit_columns(ws_cron, skip_rows=3)
    configure_print_setup(ws_cron, landscape=True)

    # Construir Dashboard Resumen Ejecutivo al final para enlazar referencias exactas
    build_executive_dashboard(
        ws_dash,
        active_clients,
        [dict(i) for i in invoices],
        active_end_row,
        fixed_total_row,
        net_savings_row,
    )

    os.makedirs(os.path.dirname(output_xlsx_path), exist_ok=True)
    wb.save(output_xlsx_path)

    total_income = sum(float(c["monthly_fee"] or 0) for c in active_clients)
    total_exp = sum(float(e["amount"]) for e in expenses_list)
    net_savings = total_income - total_exp
    xlsm_path = output_xlsx_path.replace(".xlsx", ".xlsm")
    return enhance_with_rounded_shapes_and_macro(output_xlsx_path, xlsm_path, len(active_clients), total_income, net_savings)
