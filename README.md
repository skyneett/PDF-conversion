# Paperwave

Conversor de PDF a Word y Word a PDF que funciona completamente en el navegador.
No necesita backend, cuentas ni subida de documentos.

**Sitio:** https://skyneett.github.io/PDF-conversion/

## Funciones

- **PDF → Word (.docx)** con PyMuPDF y pdf2docx sobre WebAssembly.
- **Word (.docx) → PDF** renderizado en el navegador y convertido en un Web Worker.
- **Máxima fidelidad** para Word: abre la impresión del navegador con el tamaño de
  página correcto; solo hay que elegir **Guardar como PDF**.
- Detección de las fuentes declaradas en el DOCX y fuentes libres de respaldo.
- Sonido suave en los controles, con silencio persistente.
- Preferencia de partículas ambientales y soporte de movimiento reducido.

## Requisitos

- Node.js 22 recomendado.
- Un navegador moderno con WebAssembly, Web Workers y Web Audio.

## Desarrollo

```bash
npm ci
npm run dev
```

`npm run dev` copia automáticamente los recursos WASM a `public/assets/pymupdf`
antes de iniciar Vite.

### Build local

```bash
npm run build
npm run preview
```

El resultado estático queda en `dist/` y se puede servir desde cualquier hosting.
La base de Vite es relativa (`./`), por lo que también funciona en un subdirectorio
como GitHub Pages.

## Pruebas

```bash
npm test
npm run typecheck
npm run build
```

### Prueba end-to-end real

```bash
npx playwright install chromium
npm run test:e2e
```

Playwright compila la aplicación, inicia `vite preview` en el puerto `4317` y
comprueba en Chromium:

1. La subida de un DOCX sintético de dos páginas, sin datos personales.
2. La detección de Arial y Calibri.
3. La conversión y descarga automática.
4. Que el archivo sea un PDF válido, tenga dos páginas y tamaño legal
   (`612 × 1008 pt`).
5. Que la preferencia de silencio sobreviva a una recarga.

Los artefactos de Playwright se guardan en `test-results/` y están ignorados por
Git.

## Cómo funciona

- **Interfaz:** React, TypeScript y Vite.
- **Lectura de DOCX:** `docx-preview` y JSZip.
- **Conversión:** `@bentopdf/pymupdf-wasm` en un Web Worker para no bloquear la
  interfaz.
- **PDF → Word:** PyMuPDF extrae el documento y pdf2docx genera el DOCX; después
  se normalizan márgenes, encabezados y pies.
- **Word → PDF:** el DOCX se convierte a secciones HTML paginadas y el Worker
  genera el PDF.
- **Máxima fidelidad:** se imprime una copia del documento en un iframe oculto con
  `@page`, esperando a que las fuentes estén listas.

La primera conversión puede tardar más porque el navegador descarga el motor WASM.
Después queda disponible en la caché del navegador.

## Fuentes

Para Word se intenta primero la fuente instalada mediante `local()`. Si no está
disponible, se usan respaldos métricamente compatibles:

| Fuente de Word | Respaldo |
| --- | --- |
| Arial | Liberation Sans |
| Arial Narrow | Liberation Sans Narrow |
| Times New Roman | Liberation Serif |
| Courier New | Liberation Mono |
| Calibri | Carlito |
| Cambria | Caladea |

No se incluyen fuentes propietarias de Microsoft. Los respaldos conservan las
métricas, pero no son visualmente idénticos. Wingdings, Symbol, Tahoma y Arial
Unicode MS no tienen un equivalente incluido.

Los archivos, orígenes, hashes y licencias están en
[`public/fonts/`](public/fonts/README.md).

## Privacidad

- Los documentos se procesan en memoria y no se envían a una API.
- No hay cuentas, analítica, cookies ni historial de archivos.
- Las URLs temporales de descarga se revocan al reemplazar o limpiar el resultado.
- Solo se guardan en `localStorage` las preferencias `paperwave:effects` y
  `paperwave:sound`.
- Los recursos WASM y las fuentes de documentos se sirven desde el mismo sitio.
  Las fuentes decorativas de la interfaz se cargan desde Google Fonts; esto no
  envía el documento ni su contenido.

## Límites conocidos

- Archivos de hasta **20 MB** y **100 páginas**.
- Solo entrada **.docx** para Word; no se admite el formato antiguo **.doc**.
- Los PDF escaneados sin texto seleccionable se rechazan: no hay OCR.
- La descarga automática de Word a PDF puede diferir en saltos de línea, fuentes,
  tablas, formas o elementos flotantes complejos.
- Para conservar mejor un Word complejo, usa **Máxima fidelidad** y selecciona
  **Guardar como PDF** en el diálogo del navegador.
- El navegador no puede reproducir exactamente Microsoft Word sin las fuentes
  originales instaladas o incrustadas.

## Despliegue en GitHub Pages

El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) compila
y publica `dist/` en cada push a `main`.

En el repositorio, **Settings → Pages → Build and deployment** debe usar
**GitHub Actions** como fuente. No se necesitan secretos ni servicios externos.

## Estructura

```text
src/
  components/       Iconos y fondo ambiental
  hooks/            Estado y ciclo de conversión
  lib/              DOCX, fuentes, impresión, validación y utilidades
  worker/           Motor WASM y conversión en segundo plano
public/
  assets/pymupdf/   Recursos WASM generados antes del build
  fonts/            Fuentes libres y licencias
scripts/            Copia de recursos WASM
e2e/                Pruebas Playwright y DOCX sintético
.github/workflows/  Despliegue a GitHub Pages
```

## Licencia

El código del proyecto está bajo **AGPL-3.0-only**; consulta [`LICENSE`](LICENSE).
Las fuentes conservan sus licencias originales en `public/fonts/licenses/`.
