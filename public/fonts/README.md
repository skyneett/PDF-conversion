# Fuentes de respaldo

Estas fuentes se usan solo cuando el documento Word pide una fuente que no está
instalada en el sistema. La regla `@font-face` intenta primero `local()` y, si no
existe, carga el archivo incluido aquí. No se empaqueta ninguna fuente
propietaria de Microsoft.

## Correspondencias

| Fuente del DOCX | Respaldo incluido | Licencia |
| --- | --- | --- |
| Arial | Liberation Sans 2.1.5 | OFL 1.1 |
| Arial Narrow | Liberation Sans Narrow 1.07.5 | GPL 2.0 + excepción de fuente |
| Times New Roman | Liberation Serif 2.1.5 | OFL 1.1 |
| Courier New | Liberation Mono 2.1.5 | OFL 1.1 |
| Calibri | Carlito (Google Fonts) | OFL 1.1 |
| Cambria | Caladea (Google Fonts) | OFL 1.1 |

Son métricamente compatibles, no visualmente idénticas. Si la fuente original
está instalada, el navegador usa la original y no descarga la de respaldo.

## Origen y verificación

- Liberation 2.1.5:
  `https://github.com/liberationfonts/liberation-fonts/files/7261482/liberation-fonts-ttf-2.1.5.tar.gz`
  SHA-256 `7191c669bf38899f73a2094ed00f7b800553364f90e2637010a69c0e268f25d0`
- Liberation Sans Narrow 1.07.5:
  `https://github.com/liberationfonts/liberation-sans-narrow/releases/download/1.07.5/liberation-narrow-fonts-ttf-1.07.5.tar.gz`
  SHA-256 `64948564a34858912b746abc7aa239233c0083115c9386c2079ae92764040b22`
- Carlito y Caladea:
  `https://github.com/google/fonts/tree/main/ofl/carlito`
  `https://github.com/google/fonts/tree/main/ofl/caladea`

Las licencias completas están en `licenses/`. Los archivos TTF se copiaron sin
modificaciones desde sus releases oficiales.

## Fuentes sin equivalente incluido

Wingdings, Symbol, Tahoma y Arial Unicode MS no tienen un reemplazo libre
métricamente equivalente. En esos casos se usa la fuente de respaldo del
navegador.
