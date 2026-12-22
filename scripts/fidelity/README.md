# Pruebas de fidelidad

## Word → PDF (escritorio, Word preferido y LibreOffice como fallback)

Requisitos: Python 3 con `python-docx`, `pymupdf` y `Pillow`; LibreOffice instalado; Rust.

```powershell
python scripts/fidelity/make_word_fixtures.py test-results/fidelity/fixtures
python scripts/fidelity/check_word_fidelity.py
```

Genera en `test-results/fidelity/`:

- `report.md` y `report.json`: resultados por fixture.
- `salida/*.pdf`: PDF generados por el backend Rust real (`src-tauri/examples/convert_docx.rs`).
- `referencia/*.pdf`: conversión directa de LibreOffice, usada como referencia visual independiente.
- `renders/*.png`: páginas renderizadas para comparar.

Fixtures:

- `basico.docx`: A4, márgenes asimétricos, encabezado con logo, pie con “Página X de Y”, Calibri/Arial/Times New Roman, listas, tabla combinada con colores, imágenes y salto de página.
- `tabla_larga.docx`: tabla de 80 filas con encabezado repetido en varias páginas.
- `fuente_no_instalada.docx`: pide `Bebas Neue` (no instalada) para documentar la sustitución de fuentes.

## PDF → Word (motor WASM en el navegador)

Cubierto por `e2e/pdf-to-word.e2e.ts` dentro de `npm run test:e2e`:

- PDF digital de 2 páginas con texto, tabla e imagen → `.docx` válido con texto e imágenes.
- PDF escaneado (solo imagen) → error `PDF_SCANNED`.
- PDF de 101 páginas → error `PDF_TOO_MANY_PAGES`.
- PDF de más de 20 MB → error `TOO_LARGE`.
