"""Genera fixtures DOCX realistas para las pruebas de fidelidad Word -> PDF.

Requiere: python-docx, Pillow. Ejecutar con:
    python scripts/fidelity/make_word_fixtures.py <carpeta_salida>
"""

from __future__ import annotations

import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw


def make_logo(path: Path, width: int = 360, height: int = 120) -> None:
    img = Image.new("RGB", (width, height), "#0b1f33")
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([10, 10, width - 10, height - 10], radius=18, outline="#22e3c3", width=6)
    draw.ellipse([32, 34, 84, 86], fill="#22e3c3")
    draw.rectangle([104, 42, width - 34, 60], fill="#f2f7ff")
    draw.rectangle([104, 72, width - 80, 86], fill="#6c8cff")
    img.save(path, "PNG")


def make_chart(path: Path, width: int = 900, height: int = 380) -> None:
    img = Image.new("RGB", (width, height), "#f6f9fc")
    draw = ImageDraw.Draw(img)
    values = [120, 260, 180, 320, 240, 300, 200]
    bar_w = 80
    for i, value in enumerate(values):
        x0 = 60 + i * (bar_w + 35)
        draw.rectangle([x0, height - 40 - value, x0 + bar_w, height - 40], fill="#22e3c3" if i % 2 == 0 else "#6c8cff")
    draw.line([40, height - 40, width - 30, height - 40], fill="#0b1f33", width=3)
    img.save(path, "PNG")


def shade_cell(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def add_field(paragraph, instruction: str) -> None:
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = instruction
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    text = OxmlElement("w:t")
    text.text = "1"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(separate)
    run._r.append(text)
    run._r.append(end)


def add_footer(section, label: str) -> None:
    footer = section.footer
    paragraph = footer.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    prefix = paragraph.add_run(f"{label} · Página ")
    prefix.font.size = Pt(9)
    prefix.font.color.rgb = RGBColor(0x55, 0x66, 0x77)
    add_field(paragraph, "PAGE")
    middle = paragraph.add_run(" de ")
    middle.font.size = Pt(9)
    middle.font.color.rgb = RGBColor(0x55, 0x66, 0x77)
    add_field(paragraph, "NUMPAGES")


def add_header(section, title: str, logo: Path) -> None:
    header = section.header
    paragraph = header.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run()
    run.add_picture(str(logo), width=Cm(2.4))
    text_run = paragraph.add_run(f"  {title}")
    text_run.font.name = "Arial"
    text_run.font.size = Pt(9)
    text_run.font.color.rgb = RGBColor(0x22, 0x33, 0x44)


def add_heading(doc: Document, text: str, level: int = 1) -> None:
    doc.add_heading(text, level=level)


def add_mixed_run_paragraph(doc: Document) -> None:
    paragraph = doc.add_paragraph()
    r1 = paragraph.add_run("Texto en Calibri 11. ")
    r1.font.name = "Calibri"
    r1.font.size = Pt(11)
    r2 = paragraph.add_run("Arial 12 en negrita. ")
    r2.font.name = "Arial"
    r2.font.size = Pt(12)
    r2.bold = True
    r3 = paragraph.add_run("Times New Roman 11 en cursiva. ")
    r3.font.name = "Times New Roman"
    r3.font.size = Pt(11)
    r3.italic = True
    r4 = paragraph.add_run("Texto coloreado y subrayado.")
    r4.font.name = "Calibri"
    r4.font.size = Pt(11)
    r4.font.color.rgb = RGBColor(0xB0, 0x1C, 0x2E)
    r4.underline = True


def build_basico(output: Path, assets: Path) -> None:
    logo = assets / "logo.png"
    chart = assets / "chart.png"
    make_logo(logo)
    make_chart(chart)

    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.2)
    section.bottom_margin = Cm(2.8)
    section.left_margin = Cm(3.1)
    section.right_margin = Cm(2.0)
    section.header_distance = Cm(1.0)
    section.footer_distance = Cm(1.1)

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)

    add_header(section, "Informe Paperwave", logo)
    add_footer(section, "Confidencial")

    heading = doc.add_heading("Informe de fidelidad — Paperwave", level=1)
    heading.alignment = WD_ALIGN_PARAGRAPH.LEFT

    subtitle = doc.add_paragraph()
    sub_run = subtitle.add_run("Prueba de márgenes, fuentes, tablas, imágenes y encabezados")
    sub_run.font.name = "Arial"
    sub_run.font.size = Pt(13)
    sub_run.italic = True
    sub_run.font.color.rgb = RGBColor(0x33, 0x55, 0x77)

    doc.add_paragraph(
        "Este documento comprueba que la conversión local Word a PDF conserva la "
        "maquetación: márgenes asimétricos, encabezado con logo, pie con numeración "
        "de página, distintos tipos de letra, listas y una tabla con colores."
    )
    add_mixed_run_paragraph(doc)

    add_heading(doc, "Listas", level=2)
    for item in ["Primer punto con viñeta", "Segundo punto con viñeta", "Tercer punto con viñeta"]:
        doc.add_paragraph(item, style="List Bullet")
    for item in ["Paso uno del procedimiento", "Paso dos del procedimiento", "Paso tres del procedimiento"]:
        doc.add_paragraph(item, style="List Number")

    add_heading(doc, "Tabla de resultados", level=2)
    table = doc.add_table(rows=5, cols=4)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    merged = table.cell(0, 0).merge(table.cell(0, 3))
    merged.text = "Resumen trimestral (celda combinada)"
    shade_cell(merged, "DCE6F1")
    headers = ["Concepto", "Enero", "Febrero", "Marzo"]
    for idx, text in enumerate(headers):
        cell = table.cell(1, idx)
        cell.text = text
        shade_cell(cell, "1F4E79")
        for run in cell.paragraphs[0].runs:
            run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            run.bold = True
    rows = [
        ["Ingresos", "1.200 €", "1.450 €", "1.610 €"],
        ["Gastos", "740 €", "790 €", "805 €"],
        ["Margen", "460 €", "660 €", "805 €"],
    ]
    for row_idx, row in enumerate(rows, start=2):
        for col_idx, value in enumerate(row):
            cell = table.cell(row_idx, col_idx)
            cell.text = value
            if col_idx == 0:
                cell.paragraphs[0].runs[0].bold = True
            if row_idx % 2 == 0:
                shade_cell(cell, "F2F6FA")

    doc.add_paragraph("")
    logo_paragraph = doc.add_paragraph()
    logo_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    logo_run = logo_paragraph.add_run()
    logo_run.add_picture(str(logo), width=Cm(5.5))
    caption = doc.add_paragraph("Logotipo insertado en el cuerpo del documento.")
    caption.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for run in caption.runs:
        run.italic = True
        run.font.size = Pt(9)

    doc.add_page_break()

    add_heading(doc, "Segunda página", level=1)
    doc.add_paragraph(
        "El salto de página explícito debe respetarse. En esta página se incluye un "
        "gráfico de barras generado como imagen PNG y una tabla adicional."
    )
    chart_paragraph = doc.add_paragraph()
    chart_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    chart_paragraph.add_run().add_picture(str(chart), width=Cm(14.5))

    doc.add_paragraph("Párrafo final con Arial 10 para comprobar el interlineado y los márgenes inferiores. " * 2)
    for run in doc.paragraphs[-1].runs:
        run.font.name = "Arial"
        run.font.size = Pt(10)

    small_table = doc.add_table(rows=3, cols=3)
    small_table.style = "Table Grid"
    for idx, text in enumerate(["Sede", "Ciudad", "País"]):
        cell = small_table.cell(0, idx)
        cell.text = text
        shade_cell(cell, "E2EFDA")
        cell.paragraphs[0].runs[0].bold = True
    for row_idx, row in enumerate(
        [["Norte", "Bilbao", "España"], ["Sur", "Sevilla", "España"]], start=1
    ):
        for col_idx, value in enumerate(row):
            small_table.cell(row_idx, col_idx).text = value

    doc.save(output)


def build_tabla_larga(output: Path) -> None:
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.0)
    section.bottom_margin = Cm(2.0)
    section.left_margin = Cm(2.0)
    section.right_margin = Cm(2.0)
    add_footer(section, "Tabla larga")

    doc.add_heading("Tabla larga con encabezado repetido", level=1)
    doc.add_paragraph("La tabla debe dividirse en varias páginas sin perder filas ni bordes.")
    table = doc.add_table(rows=1, cols=4)
    table.style = "Table Grid"
    for idx, text in enumerate(["Nº", "Producto", "Cantidad", "Importe"]):
        cell = table.cell(0, idx)
        cell.text = text
        shade_cell(cell, "D9E2F3")
        cell.paragraphs[0].runs[0].bold = True
    tr_pr = table.rows[0]._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)

    for i in range(1, 81):
        row = table.add_row()
        values = [str(i), f"Artículo de prueba {i:02d}", str((i % 7) + 1), f"{(i * 12.5):.2f} €"]
        for idx, value in enumerate(values):
            row.cells[idx].text = value
            if i % 2 == 0:
                shade_cell(row.cells[idx], "F5F7FA")

    doc.save(output)


def build_fuente_no_instalada(output: Path) -> None:
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.2)
    section.bottom_margin = Cm(2.2)
    section.left_margin = Cm(2.5)
    section.right_margin = Cm(2.5)
    doc.add_heading("Fuente no instalada", level=1)
    p1 = doc.add_paragraph()
    r1 = p1.add_run("Este párrafo pide la fuente Bebas Neue, que no está instalada en el sistema. ")
    r1.font.name = "Bebas Neue"
    r1.font.size = Pt(16)
    r2 = p1.add_run("El resto usa Arial 12 como referencia de comparación.")
    r2.font.name = "Arial"
    r2.font.size = Pt(12)

    p2 = doc.add_paragraph()
    r3 = p2.add_run("Segunda línea con la misma fuente ausente Bebas Neue para medir anchos.")
    r3.font.name = "Bebas Neue"
    r3.font.size = Pt(16)
    doc.save(output)


def main() -> int:
    if len(sys.argv) != 2:
        print("Uso: python scripts/fidelity/make_word_fixtures.py <carpeta_salida>")
        return 2
    out_dir = Path(sys.argv[1]).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    assets = out_dir / "_assets"
    assets.mkdir(exist_ok=True)

    build_basico(out_dir / "basico.docx", assets)
    build_tabla_larga(out_dir / "tabla_larga.docx")
    build_fuente_no_instalada(out_dir / "fuente_no_instalada.docx")
    print(f"Fixtures generados en {out_dir}")
    for path in sorted(out_dir.glob("*.docx")):
        print(f" - {path.name} ({path.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
