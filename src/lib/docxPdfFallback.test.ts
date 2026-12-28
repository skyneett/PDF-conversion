import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { calculateDocxTextCoverage, embedPdfVisualFallback } from './docxPdfFallback';

function pngPixels(): Uint8Array {
  return new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10,
    0, 0, 0, 13, 73, 72, 68, 82,
    0, 0, 0, 1, 0, 0, 0, 1,
    8, 6, 0, 0, 0, 31, 21, 196, 137
  ]);
}

function minimalDocxXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body><w:p><w:r><w:t>Texto existente del PDF</w:t></w:r></w:p><w:sectPr/></w:body>
</w:document>`;
}

async function buildDocx(): Promise<Blob> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>');
  zip.file('word/document.xml', minimalDocxXml());
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>');
  return zip.generateAsync({ type: 'blob' });
}

describe('embedPdfVisualFallback', () => {
  it('calcula cobertura alta y baja de texto extraído', async () => {
    const docx = await buildDocx();
    expect(await calculateDocxTextCoverage(docx, 'Texto existente del PDF')).toBeGreaterThan(0.8);
    expect(await calculateDocxTextCoverage(docx, 'contenido completamente diferente')).toBeLessThan(0.2);
  });

  it('conserva una página raster y el texto extraído en el DOCX', async () => {
    const result = await embedPdfVisualFallback(await buildDocx(), [pngPixels()], 'Texto extraído completo');
    const zip = await JSZip.loadAsync(result);

    expect(Object.keys(zip.files).some((name) => name.startsWith('word/media/paperwave-page-'))).toBe(true);

    const documentXml = await zip.file('word/document.xml')?.async('string');
    expect(documentXml).toContain('Texto existente del PDF');
    expect(documentXml).toContain('Texto extraído completo');
    expect(documentXml).toContain('paperwave-page-1.png');
    expect(documentXml).toContain('<w:drawing>');
  });
});
