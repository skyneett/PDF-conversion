import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildDocxFontFaceCss, extractDocxFonts } from './docxFonts';

const FONT_TABLE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:font w:name="Arial"/>
  <w:font w:name="Arial Narrow"/>
  <w:font w:name="Calibri"/>
  <w:font w:name="Times New Roman"/>
  <w:font w:name="Arial"/>
</w:fonts>`;

async function buildDocx(options: { fontTable?: string; embeddedFonts?: number }): Promise<Blob> {
  const zip = new JSZip();

  if (options.fontTable) zip.file('word/fontTable.xml', options.fontTable);

  for (let index = 0; index < (options.embeddedFonts ?? 0); index += 1) {
    zip.file(`word/fonts/font${index}.odttf`, 'fuente');
  }

  return zip.generateAsync({ type: 'blob' });
}

describe('extractDocxFonts', () => {
  it('extrae las fuentes declaradas sin duplicados y las ordena', async () => {
    const info = await extractDocxFonts(await buildDocx({ fontTable: FONT_TABLE }));

    expect(info.fonts).toEqual(['Arial', 'Arial Narrow', 'Calibri', 'Times New Roman']);
    expect(info.embeddedFontCount).toBe(0);
  });

  it('cuenta las fuentes incrustadas en word/fonts', async () => {
    const info = await extractDocxFonts(
      await buildDocx({ fontTable: FONT_TABLE, embeddedFonts: 2 })
    );

    expect(info.embeddedFontCount).toBe(2);
  });

  it('devuelve una lista vacía si el DOCX no declara fuentes', async () => {
    const info = await extractDocxFonts(await buildDocx({}));

    expect(info).toEqual({ fonts: [], embeddedFontCount: 0 });
  });
});

describe('buildDocxFontFaceCss', () => {
  it('genera caras locales y de respaldo para las fuentes de Word', () => {
    const css = buildDocxFontFaceCss('https://example.com/app/');

    expect(css.match(/@font-face/g)).toHaveLength(24);
    expect(css).toContain('font-family:"Arial"');
    expect(css).toContain(
      'src:local("Arial"),url("https://example.com/app/fonts/liberation/LiberationSans-Regular.ttf") format("truetype")'
    );
    expect(css).toContain('font-family:"Arial Narrow"');
    expect(css).toContain(
      'src:local("Arial Bold"),url("https://example.com/app/fonts/liberation/LiberationSans-Bold.ttf")'
    );
    expect(css).toContain('LiberationSansNarrow-BoldItalic.ttf');
    expect(css).toContain('font-family:"Calibri"');
    expect(css).toContain('Carlito-Bold.ttf');
    expect(css).toContain('font-family:"Cambria"');
    expect(css).toContain('Caladea-Italic.ttf');
  });
});
