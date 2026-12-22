<div align="center">

<img src="public/favicon.svg" alt="Paperwave" width="128" />

# Paperwave

**Convierte PDF a Word y Word a PDF, gratis y sin subir tus documentos.**

Una aplicación web y una versión de escritorio para Windows que conserva el archivo en tu equipo. Sin cuentas, sin análisis y sin servicios intermediarios.

<br />

[![Descargar para Windows](https://img.shields.io/badge/DESCARGAR%20PARA%20WINDOWS-Instalador%20%C2%B7%2043%20MB-7A9A92?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/skyneett/PDF-conversion/releases/latest)
[![Versión](https://img.shields.io/github/v/release/skyneett/PDF-conversion?style=for-the-badge&label=versi%C3%B3n&color=8A6A42)](https://github.com/skyneett/PDF-conversion/releases)
[![Sitio web](https://img.shields.io/badge/WEB-GitHub%20Pages-4F6F64?style=for-the-badge&logo=github&logoColor=white)](https://skyneett.github.io/PDF-conversion/)

[![React](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4?style=flat-square&logo=windows&logoColor=white)](#descargar)

<a href="#descargar">Descargar</a> ·
<a href="#funciones">Funciones</a> ·
<a href="#cómo-funciona">Cómo funciona</a> ·
<a href="#desarrollo">Desarrollo</a>

</div>

---

## Descargar

### Instalador recomendado

<p align="center">
  <a href="https://github.com/skyneett/PDF-conversion/releases/latest">
    <img src="https://img.shields.io/badge/DESCARGAR%20INSTALADOR-Windows%2010%2F11%20x64-7A9A92?style=for-the-badge&logo=windows&logoColor=white" alt="Descargar Paperwave para Windows" />
  </a>
</p>

| | |
| --- | --- |
| **Archivo** | `Paperwave_0.1.0_x64-setup.exe` |
| **Alternativa** | `Paperwave_0.1.0_x64_en-US.msi` |
| **Tamaño** | Aproximadamente 43 MB |
| **Sistema** | Windows 10 u 11, 64 bits |
| **Incluye** | Paperwave y el motor PDF → Word WASM |
| **No incluye** | Microsoft Office ni LibreOffice |
| **No necesitas** | Cuenta, clave API, Node.js ni servidor propio |

Los instaladores locales generados están en:

- `src-tauri/target/release/bundle/nsis/Paperwave_0.1.0_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Paperwave_0.1.0_x64_en-US.msi`

> [!IMPORTANT]
> Los instaladores no están firmados digitalmente. Windows SmartScreen puede mostrar la advertencia **“Windows protegió tu PC”** la primera vez. Pulsa **Más información → Ejecutar de todas formas** solo si confías en el archivo descargado.

También puedes usar la [versión web](https://skyneett.github.io/PDF-conversion/) sin instalar nada.

---

## Funciones

- **PDF → Word (.docx)** con PyMuPDF y pdf2docx sobre WebAssembly.
- **Word → PDF de alta fidelidad** en escritorio con Microsoft Word si está instalado.
- **LibreOffice como alternativa** si Word no está disponible.
- **Funcionamiento local**: los documentos no se envían a una API ni a un servidor.
- **Diálogos nativos de guardar** en la aplicación de escritorio.
- **Detección de fuentes** declaradas por el DOCX y respaldos métricamente compatibles.
- **Límites claros**: 20 MB y 100 páginas.
- **Sonido opcional**, preferencia persistente y soporte de movimiento reducido.

### Motores Word → PDF

La aplicación detecta automáticamente el motor disponible:

1. Microsoft Word, si está instalado.
2. LibreOffice, si Word no está disponible o si Word falla.
3. Error claro si no hay ningún motor compatible.

También se puede forzar el motor en Windows:

```powershell
$env:PAPERWAVE_ENGINE="word"
$env:PAPERWAVE_ENGINE="libreoffice"
```

No hay que instalar ni empaquetar LibreOffice para PDF → Word: ese flujo usa el motor WASM incluido.

---

## Todo lo que necesitas

| | |
| --- | --- |
| **Privado** | La conversión ocurre en el navegador o en procesos locales del equipo. |
| **Sin cuentas** | No hay registro, datos personales ni historial de documentos. |
| **Sin código propietario requerido** | LibreOffice es una opción gratuita y Word es opcional. |
| **Máxima fidelidad cuando existe Word** | Aprovecha el motor de diseño de Microsoft Office. |
| **Fallback libre** | LibreOffice permite convertir aunque no haya Office. |
| **Responsive** | Interfaz adaptable y compatible con la versión web. |

---

## Cómo funciona

### PDF → Word

1. El navegador valida tamaño, tipo y número de páginas.
2. El archivo se abre con PyMuPDF dentro de un Web Worker WASM.
3. pdf2docx genera un documento Word local.
4. Paperwave normaliza márgenes y estructura básica.
5. En escritorio puedes elegir con el diálogo nativo dónde guardar el `.docx`.

Los PDF escaneados sin texto seleccionable no tienen OCR y se rechazan.

### Word → PDF

**En la versión web:**

1. El DOCX se lee y se convierte a secciones HTML paginadas.
2. El Worker prepara el PDF dentro del navegador.
3. La descarga comienza automáticamente.

**En la versión de escritorio:**

1. Elige Microsoft Word o LibreOffice según estén disponibles.
2. El DOCX se copia a una carpeta temporal aislada.
3. El motor genera el PDF con un timeout y perfil temporal.
4. Paperwave guarda el PDF mediante el diálogo nativo de Windows.

```text
Tauri 2
  └── React + TypeScript + Vite
        ├── PDF → Word: PyMuPDF + pdf2docx WASM
        └── Word → PDF: Microsoft Word COM o LibreOffice headless
```

No se sube ningún documento a Internet.

---

## Desarrollo

### Requisitos

- Node.js 22 recomendado
- npm
- Rust y Cargo para la versión de escritorio
- Windows 10 u 11 para empaquetar y probar Tauri
- Microsoft Word o LibreOffice para las pruebas reales de Word → PDF

No es necesario Word ni LibreOffice para ejecutar o compilar la parte web de PDF → Word.

### Poner en marcha

```powershell
git clone https://github.com/skyneett/PDF-conversion.git
cd PDF-conversion
npm ci
npm run dev
```

La aplicación web abre en `http://localhost:5173`.

### Abrir como aplicación de escritorio

```powershell
npm run tauri dev
```

### Generar los instaladores

```powershell
npm run tauri build
```

Los artefactos quedan en:

```text
src-tauri/target/release/bundle/nsis/
src-tauri/target/release/bundle/msi/
```

Al crear una etiqueta `v*`, el workflow `.github/workflows/release.yml` genera
MSI, NSIS y `SHA256SUMS.txt`, crea automáticamente una Release y adjunta los tres
archivos. No es necesario firmar los instaladores para que se puedan descargar,
pero Windows seguirá mostrando SmartScreen por falta de firma comercial.

### Scripts útiles

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Inicia Vite con el flujo web |
| `npm run build` | Verifica TypeScript y genera `dist/` |
| `npm run typecheck` | Ejecuta el comprobador de TypeScript |
| `npm test` | Ejecuta las pruebas unitarias con Vitest |
| `npm run test:e2e` | Ejecuta las pruebas Playwright |
| `npm run tauri dev` | Abre la app Tauri en desarrollo |
| `npm run tauri build` | Genera MSI y NSIS para Windows |

---

## Bajo el capó

| Capa | Tecnología |
| --- | --- |
| Escritorio | Tauri 2, Rust, WebView2 |
| Interfaz | React 19, TypeScript, Vite 8 |
| PDF → Word | `@bentopdf/pymupdf-wasm`, PyMuPDF, pdf2docx |
| Word → PDF | Microsoft Word COM o LibreOffice headless |
| Diálogos | `@tauri-apps/plugin-dialog` |
| Pruebas | Vitest, Playwright, pruebas Rust |
| Empaquetado | Tauri CLI (NSIS + MSI) |

### IPC

El frontend envía el DOCX como bytes binarios a Rust; no expone el archivo original como ruta compartida. La ruta de salida viaja en una cabecera codificada y se usa solo para guardar con permiso del usuario.

---

## Fuentes

Paperwave intenta usar las fuentes solicitadas por el DOCX y aplica respaldos libres cuando no están instaladas:

| Fuente de Word | Respaldo posible |
| --- | --- |
| Arial | Liberation Sans |
| Arial Narrow | Liberation Sans Narrow |
| Times New Roman | Liberation Serif |
| Courier New | Liberation Mono |
| Calibri | Carlito |
| Cambria | Caladea |

Microsoft Word con las fuentes originales ofrece normalmente la mejor fidelidad. LibreOffice puede sustituir una fuente ausente y cambiar el ancho del texto, los saltos y la paginación.

Las fuentes libres y sus licencias están en [`public/fonts/`](public/fonts/).

---

## Verificación

Probado en Windows x64 con Tauri 2.13.1, LibreOffice 26.8.2.2 y Microsoft Office 16:

- `cargo test`: 12 pruebas unitarias y 2 de integración.
- `cargo fmt --check`: correcto.
- `npm run typecheck`: correcto.
- `npm test`: 46 pruebas unitarias.
- `npm run test:e2e`: 3 pruebas Playwright.
- Build web: correcto.
- Conversión real con Word: PDF válido generado.
- Conversiones reales con LibreOffice: PDF válido generado.
- Generación MSI y NSIS: correcta.

### Fidelidad probada

Los tests de fidelidad usan DOCX reales con:

- Márgenes asimétricos y tamaño A4.
- Encabezados con imágenes y pies con numeración.
- Calibri, Arial y Times New Roman.
- Tablas combinadas y tablas largas de 80 filas.
- Imágenes, saltos de página y fuente no instalada.

Los informes quedan en `fidelity-results/report.md` y `fidelity-results/report.json`.

### Checklist para un PC limpio

- Instalar con el MSI o NSIS.
- Abrir la aplicación sin Node.js instalado.
- Abrir la opción Word → PDF con y sin Microsoft Office.
- Convertir un DOCX simple y otro con tablas e imágenes.
- Convertir un PDF digital y un PDF escaneado.
- Comprobar el diálogo de guardar y una ruta con espacios o caracteres Unicode.
- Confirmar que Windows SmartScreen solo muestra la advertencia esperada por falta de firma.

Esto todavía debe repetirse en una máquina virtual sin Word ni LibreOffice para comprobar el fallback y el mensaje de instalación.

---

## Privacidad y límites

- Los documentos se procesan en memoria o en carpetas temporales locales.
- No hay cuentas, analítica, historial de archivos ni subida a servidores.
- Las URL temporales del navegador se revocan al limpiar o reemplazar el resultado.
- Solo se guardan las preferencias visuales y de sonido en `localStorage`.
- Archivos de hasta **20 MB** y **100 páginas**.
- Solo entrada **.docx** para Word; no se admite `.doc`.
- Los PDF escaneados sin texto seleccionable se rechazan: no hay OCR.
- PDF → Word es aproximado y no preserva el diseño con fidelidad pixel-perfect.
- Word → PDF puede variar con SmartArt, ecuaciones, cuadros flotantes, fuentes ausentes o objetos incrustados.

## Problemas comunes

**Windows muestra “Windows protegió tu PC”**

El instalador no tiene firma comercial. Pulsa **Más información → Ejecutar de todas formas** solo si el archivo procede de este proyecto.

**No aparece ningún motor de Word → PDF**

Instala Microsoft Word o LibreOffice. Paperwave no incluye esos programas dentro del instalador.

**La fuente cambia o aparecen saltos distintos**

Instala la fuente original usada en el DOCX. Word ofrece normalmente la mejor coincidencia; LibreOffice puede sustituirla si no está disponible.

**El PDF no tiene texto seleccionable**

Es probable que sea una imagen escaneada. Paperwave no realiza OCR por ahora.

**El PDF tiene demasiadas páginas**

El límite actual es 100 páginas.

**El PDF o DOCX supera los 20 MB**

Reduce el archivo o divide el documento antes de convertirlo.

---

## Despliegue en GitHub Pages

El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) compila y publica `dist/` en cada push a `main`.

En GitHub Pages, **Settings → Pages → Build and deployment** debe usar **GitHub Actions** como fuente.

La base de Vite es relativa (`./`), por lo que la web también puede funcionar desde un subdirectorio.

---

## Estructura

```text
src/
  components/       Interfaz, iconos y ambiente visual
  hooks/            Estado y ciclo de conversión
  lib/              DOCX, fuentes, diálogos y utilidades
  worker/           Motor WASM PDF → Word
src-tauri/
  src/              Comandos Rust, Word, LibreOffice e IPC
  tests/            Fixtures y pruebas de integración
  icons/            Iconos de Windows y escritorio
public/
  assets/pymupdf/   Recursos WASM
  fonts/            Fuentes libres y licencias
scripts/
  copy-pyodide-assets.mjs
  fidelity/         Generación y comparación de pruebas DOCX

e2e/                Pruebas Playwright
.github/workflows/  Despliegue web
```

---

## Aviso legal

El Word original, el PDF y las imágenes pueden tener derechos o restricciones de uso. Usa Paperwave solo con documentos propios o para los que tengas permiso.

Este proyecto no está afiliado a Microsoft, LibreOffice, Adobe ni GitHub.

<div align="center">

<br />

**Paperwave** · Documentos convertidos sin salir del equipo

<sub>Gratis, local y de código abierto.</sub>

</div>

## Licencia

El código está bajo **AGPL-3.0-only**. Consulta [`LICENSE`](LICENSE).
Las fuentes conservan sus licencias originales en `public/fonts/licenses/`.
