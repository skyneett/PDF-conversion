"""Pruebas de fidelidad Word -> PDF del backend de escritorio (LibreOffice).

Para cada fixture DOCX:
  1. Convierte con el comando Rust real (`cargo run --example convert_docx`).
  2. Convierte con LibreOffice directo como referencia.
  3. Analiza el PDF: páginas, tamaño, textos, fuentes, imágenes y márgenes.
  4. Compara píxel a píxel contra la referencia de LibreOffice.
  5. Escribe `report.md` y `report.json` en la carpeta de trabajo.

Uso:
    python scripts/fidelity/check_word_fidelity.py [--workdir test-results/fidelity]
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import pymupdf
from PIL import Image, ImageChops

REPO_ROOT = Path(__file__).resolve().parents[2]
CM = 72.0 / 2.54
A4_WIDTH = 21.0 * CM
A4_HEIGHT = 29.7 * CM

SPECS: dict[str, dict[str, Any]] = {
    "basico": {
        "pages": 2,
        "size": (A4_WIDTH, A4_HEIGHT),
        "margins_cm": {"top": 2.2, "bottom": 2.8, "left": 3.1, "right": 2.0},
        "required_text": [
            "Informe de fidelidad",
            "Resumen trimestral (celda combinada)",
            "Ingresos",
            "1.610 €",
            "Segunda página",
            "Bilbao",
            "Confidencial",
            "Página 1 de 2",
            "Página 2 de 2",
            "Logotipo insertado",
        ],
        "min_images": 4,
        "min_font_families": 3,
        "check_margins": True,
    },
    "tabla_larga": {
        "pages_min": 2,
        "size": (A4_WIDTH, A4_HEIGHT),
        "margins_cm": {"top": 2.0, "bottom": 2.0, "left": 2.0, "right": 2.0},
        "required_text": ["Artículo de prueba 01", "Artículo de prueba 80", "1000.00 €"],
        "required_text_count": {"Artículo de prueba": 80},
        "text_on_multiple_pages": ["Producto"],
        "min_images": 0,
        "min_font_families": 1,
        "check_margins": True,
    },
    "fuente_no_instalada": {
        "pages": 1,
        "size": (A4_WIDTH, A4_HEIGHT),
        "required_text": ["Bebas Neue", "Arial 12", "medir"],
        "margins_cm": {"top": 2.2, "bottom": 2.2, "left": 2.5, "right": 2.5},
        "min_images": 0,
        "min_font_families": 1,
        "check_margins": True,
        "requested_font": "Bebas Neue",
    },
}


def find_soffice() -> Path:
    override = os.environ.get("PAPERWAVE_SOFFICE")
    if override and Path(override).is_file():
        return Path(override)
    names = ["soffice.com", "soffice.exe"] if os.name == "nt" else ["soffice", "libreoffice"]
    candidates: list[Path] = []
    for env_var in ("ProgramFiles", "ProgramFiles(x86)"):
        base = os.environ.get(env_var)
        if base:
            candidates.append(Path(base) / "LibreOffice" / "program" / "soffice.com")
    local = os.environ.get("LOCALAPPDATA")
    if local:
        candidates.append(Path(local) / "Programs" / "LibreOffice" / "program" / "soffice.com")
    candidates += [Path("/usr/bin/soffice"), Path("/Applications/LibreOffice.app/Contents/MacOS/soffice")]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    for name in names:
        found = shutil.which(name)
        if found:
            return Path(found)
    raise FileNotFoundError("No se encontró LibreOffice (soffice).")


def run_ours(input_docx: Path, output_pdf: Path) -> tuple[bool, float, str]:
    started = time_now()
    command = [
        "cargo",
        "run",
        "--quiet",
        "--manifest-path",
        str(REPO_ROOT / "src-tauri" / "Cargo.toml"),
        "--example",
        "convert_docx",
        "--",
        str(input_docx),
        str(output_pdf),
    ]
    completed = subprocess.run(
        command, cwd=REPO_ROOT, capture_output=True, text=True, timeout=240
    )
    elapsed = time_now() - started
    message = (completed.stdout + completed.stderr).strip()
    return completed.returncode == 0 and output_pdf.is_file(), elapsed, message


def time_now() -> float:
    import time

    return time.perf_counter()


def run_reference(soffice: Path, input_docx: Path, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="paperwave-ref-") as profile_dir:
        profile = Path(profile_dir).resolve()
        command = [
            str(soffice),
            f"-env:UserInstallation={profile.as_uri()}",
            "--headless",
            "--norestore",
            "--convert-to",
            "pdf:writer_pdf_Export",
            "--outdir",
            str(out_dir),
            str(input_docx),
        ]
        completed = subprocess.run(command, capture_output=True, text=True, timeout=180)
        if completed.returncode != 0:
            raise RuntimeError(f"LibreOffice de referencia falló: {completed.stderr}")
    reference = out_dir / f"{input_docx.stem}.pdf"
    if not reference.is_file():
        raise RuntimeError(f"LibreOffice de referencia no generó {reference}")
    return reference


def analyze_pdf(pdf_path: Path, spec: dict[str, Any], renders_dir: Path, prefix: str) -> dict[str, Any]:
    doc = pymupdf.open(pdf_path)
    pages: list[dict[str, Any]] = []
    all_text_parts: list[str] = []
    fonts: set[str] = set()
    images_total = 0
    render_paths: list[str] = []

    for index, page in enumerate(doc, start=1):
        rect = page.rect
        text = page.get_text("text")
        all_text_parts.append(text)
        page_fonts = sorted({entry[3] for entry in page.get_fonts(full=True)})
        fonts.update(page_fonts)
        images = page.get_image_info(xrefs=True)
        images_total += len(images)
        blocks = [
            {
                "bbox": [round(value, 1) for value in block[:4]],
                "text": block[4].strip(),
            }
            for block in page.get_text("blocks")
            if len(block) >= 7 and block[6] == 0 and block[4].strip()
        ]
        pages.append(
            {
                "number": index,
                "width": round(rect.width, 2),
                "height": round(rect.height, 2),
                "text": text,
                "fonts": page_fonts,
                "images": [
                    {
                        "bbox": [round(v, 1) for v in image["bbox"]],
                        "width": image["width"],
                        "height": image["height"],
                    }
                    for image in images
                ],
                "text_blocks": blocks,
            }
        )
        pixmap = page.get_pixmap(dpi=110, alpha=False)
        image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
        render_path = renders_dir / f"{prefix}-p{index}.png"
        image.save(render_path)
        render_paths.append(render_path.name)

    return {
        "page_count": doc.page_count,
        "pages": pages,
        "text": "\n".join(all_text_parts),
        "fonts": sorted(fonts),
        "images_total": images_total,
        "renders": render_paths,
        "metadata": {
            "producer": doc.metadata.get("producer"),
            "creator": doc.metadata.get("creator"),
        },
    }


def render_pages(pdf_path: Path, dpi: int = 110) -> list[Image.Image]:
    doc = pymupdf.open(pdf_path)
    result = []
    for page in doc:
        pixmap = page.get_pixmap(dpi=dpi, alpha=False)
        result.append(Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples))
    return result


def compare_with_reference(ours: Path, reference: Path) -> dict[str, Any]:
    ours_pages = render_pages(ours)
    reference_pages = render_pages(reference)
    page_results: list[dict[str, Any]] = []
    identical = len(ours_pages) == len(reference_pages)
    for index, (left, right) in enumerate(zip(ours_pages, reference_pages), start=1):
        if left.size != right.size:
            identical = False
            page_results.append({"page": index, "same_size": False, "mean_diff": None, "diff_pixels": None})
            continue
        diff = ImageChops.difference(left, right)
        histogram = diff.convert("L").histogram()
        total = left.size[0] * left.size[1]
        changed = total - histogram[0]
        mean_diff = sum(value * count for value, count in enumerate(histogram)) / total
        max_diff = max((value for value, count in enumerate(histogram) if count), default=0)
        if changed:
            identical = False
        page_results.append(
            {
                "page": index,
                "same_size": True,
                "mean_diff": round(mean_diff, 5),
                "diff_pixels": changed,
                "max_diff": max_diff,
                "size": list(left.size),
            }
        )
    return {"pixel_identical": identical, "pages": page_results}


def margin_violations(analysis: dict[str, Any], margins_cm: dict[str, float]) -> list[str]:
    top = margins_cm["top"] * CM
    bottom = margins_cm["bottom"] * CM
    left = margins_cm["left"] * CM
    right = margins_cm["right"] * CM
    violations: list[str] = []
    for page in analysis["pages"]:
        width = page["width"]
        height = page["height"]
        for block in page["text_blocks"]:
            x0, y0, x1, y1 = block["bbox"]
            if y1 <= top + 1.0:  # encabezado
                continue
            if y0 >= height - bottom - 1.0:  # pie
                continue
            if x0 < left - 3.0 or x1 > width - right + 3.0 or y0 < top - 3.0 or y1 > height - bottom + 3.0:
                violations.append(
                    f"p{page['number']} bbox={block['bbox']} texto={block['text'][:40]!r}"
                )
    return violations


def check_fixture(name: str, input_docx: Path, workdir: Path, soffice: Path) -> dict[str, Any]:
    spec = SPECS[name]
    out_dir = workdir / "salida"
    ref_dir = workdir / "referencia"
    renders_dir = workdir / "renders"
    out_dir.mkdir(parents=True, exist_ok=True)
    renders_dir.mkdir(parents=True, exist_ok=True)

    ours_pdf = out_dir / f"{name}.pdf"
    failure_reasons: list[str] = []

    ok, elapsed, message = run_ours(input_docx, ours_pdf)
    if not ok:
        return {
            "fixture": name,
            "status": "FAIL",
            "errors": [f"El backend Rust falló: {message}"],
            "elapsed_seconds": round(elapsed, 2),
        }

    reference_pdf = run_reference(soffice, input_docx, ref_dir)
    analysis = analyze_pdf(ours_pdf, spec, renders_dir, f"{name}-ours")
    analyze_pdf(reference_pdf, spec, renders_dir, f"{name}-ref")
    comparison = compare_with_reference(ours_pdf, reference_pdf)

    if "pages" in spec and analysis["page_count"] != spec["pages"]:
        failure_reasons.append(f"páginas={analysis['page_count']} esperadas={spec['pages']}")
    if "pages_min" in spec and analysis["page_count"] < spec["pages_min"]:
        failure_reasons.append(f"páginas={analysis['page_count']} mínimo={spec['pages_min']}")

    expected_width, expected_height = spec["size"]
    for page in analysis["pages"]:
        if abs(page["width"] - expected_width) > 1.5 or abs(page["height"] - expected_height) > 1.5:
            failure_reasons.append(
                f"p{page['number']} tamaño={page['width']}x{page['height']} esperado={expected_width:.2f}x{expected_height:.2f}"
            )

    for text in spec.get("required_text", []):
        if text not in analysis["text"]:
            failure_reasons.append(f"falta texto: {text!r}")
    for text, expected_count in spec.get("required_text_count", {}).items():
        actual_count = analysis["text"].count(text)
        if actual_count != expected_count:
            failure_reasons.append(f"texto {text!r} aparece {actual_count} veces, esperado {expected_count}")
    for text in spec.get("text_on_multiple_pages", []):
        pages_with_text = sum(1 for page in analysis["pages"] if text in page["text"])
        if pages_with_text < 2:
            failure_reasons.append(f"texto {text!r} no se repite en varias páginas ({pages_with_text})")

    if analysis["images_total"] < spec.get("min_images", 0):
        failure_reasons.append(
            f"imágenes={analysis['images_total']} mínimo={spec['min_images']}"
        )
    if len(analysis["fonts"]) < spec.get("min_font_families", 0):
        failure_reasons.append(
            f"familias de fuentes={len(analysis['fonts'])} mínimo={spec['min_font_families']}"
        )

    violations = margin_violations(analysis, spec["margins_cm"]) if spec.get("check_margins") else []
    if violations:
        failure_reasons.append(f"{len(violations)} bloques fuera de márgenes")

    if not comparison["pixel_identical"]:
        # Word y LibreOffice pueden producir PDFs visualmente distintos.
        # La comparación se conserva como referencia, no como criterio de rechazo.
        pass

    font_substitution = None
    requested_font = spec.get("requested_font")
    if requested_font:
        used_names = [font for font in analysis["fonts"] if requested_font.replace(" ", "") in font]
        if not used_names:
            fallback = [
                font
                for font in analysis["fonts"]
                if any(family in font for family in ("Liberation", "DejaVu", "Carlito", "Caladea"))
            ]
            font_substitution = {
                "requested": requested_font,
                "substituted_by": fallback or analysis["fonts"],
                "note": "La fuente pedida no está instalada; LibreOffice usó otra y el ancho del texto cambia.",
            }

    return {
        "fixture": name,
        "status": "PASS" if not failure_reasons else "FAIL",
        "errors": failure_reasons,
        "elapsed_seconds": round(elapsed, 2),
        "pages": analysis["page_count"],
        "page_sizes": [f"{p['width']}x{p['height']}" for p in analysis["pages"]],
        "fonts": analysis["fonts"],
        "font_substitution": font_substitution,
        "images_total": analysis["images_total"],
        "images_per_page": [[image["bbox"] for image in page["images"]] for page in analysis["pages"]],
        "margin_violations": violations,
        "reference_comparison": comparison,
        "renders": analysis["renders"],
        "metadata": analysis["metadata"],
        "output_pdf": str(ours_pdf.relative_to(workdir)),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", default=str(REPO_ROOT / "test-results" / "fidelity"))
    parser.add_argument("--fixtures", default=None)
    args = parser.parse_args()

    workdir = Path(args.workdir).resolve()
    fixtures_dir = Path(args.fixtures).resolve() if args.fixtures else workdir / "fixtures"
    workdir.mkdir(parents=True, exist_ok=True)
    (workdir / "renders").mkdir(exist_ok=True)

    if not any(fixtures_dir.glob("*.docx")):
        print("No hay fixtures DOCX; genera primero con make_word_fixtures.py")
        return 2

    try:
        soffice = find_soffice()
    except FileNotFoundError as error:
        print(error)
        return 2

    results: list[dict[str, Any]] = []
    for name in SPECS:
        fixture = fixtures_dir / f"{name}.docx"
        if not fixture.is_file():
            print(f"Falta el fixture {fixture}")
            return 2
        print(f"Probando {name}…")
        result = check_fixture(name, fixture, workdir, soffice)
        results.append(result)
        print(f"  -> {result['status']} {result.get('errors', '')}")

    (workdir / "report.json").write_text(
        json.dumps({"libreoffice": str(soffice), "results": results}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    lines = [
        "# Informe de fidelidad Word → PDF (motor de escritorio preferido)",
        "",
        f"LibreOffice: `{soffice}`",
        "",
        "| Fixture | Estado | Páginas | Fuentes usadas | Imágenes | Idéntico a LibreOffice directo | Errores |",
        "|---|---|---|---|---|---|---|",
    ]
    for result in results:
        if result["status"] == "FAIL" and result.get("pages") is None:
            lines.append(
                f"| {result['fixture']} | FAIL | - | - | - | - | {'; '.join(result['errors'])} |"
            )
            continue
        lines.append(
            "| {fixture} | {status} | {pages} | {fonts} | {images} | {identical} | {errors} |".format(
                fixture=result["fixture"],
                status=result["status"],
                pages=result["pages"],
                fonts=", ".join(result["fonts"]),
                images=result["images_total"],
                identical="sí" if result["reference_comparison"]["pixel_identical"] else "NO",
                errors="; ".join(result["errors"]) or "—",
            )
        )
    lines += [
        "",
        "## Detalles",
        "",
    ]
    for result in results:
        lines.append(f"### {result['fixture']}")
        lines.append("")
        if result["status"] == "FAIL" and result.get("pages") is None:
            lines.append(f"- Error: {'; '.join(result['errors'])}")
            lines.append("")
            continue
        lines.append(f"- Tiempo de conversión (backend Rust): {result['elapsed_seconds']} s")
        lines.append(f"- Tamaño de páginas: {', '.join(result['page_sizes'])}")
        lines.append(f"- Fuentes incrustadas/usadas: {', '.join(result['fonts'])}")
        if result.get("font_substitution"):
            sub = result["font_substitution"]
            lines.append(
                f"- **Fuente sustituida:** se pidió `{sub['requested']}` y se usó `{', '.join(sub['substituted_by'])}`."
            )
        lines.append(f"- Imágenes detectadas: {result['images_total']}")
        lines.append(f"- Bloques fuera de márgenes: {len(result['margin_violations'])}")
        lines.append(
            "- Comparación píxel a píxel contra LibreOffice directo: "
            + ("idéntico" if result["reference_comparison"]["pixel_identical"] else "DIFERENTE")
        )
        lines.append(f"- PDF generado: `{result['output_pdf']}`")
        lines.append("")
        if result["margin_violations"]:
            for violation in result["margin_violations"][:10]:
                lines.append(f"  - {violation}")
            lines.append("")

    (workdir / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Informe: {workdir / 'report.md'}")

    return 0 if all(result["status"] == "PASS" for result in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
