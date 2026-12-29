import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { restoreMissingPdfImages, type PdfImageAsset } from './docxPdfMedia';

function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>
<w:p><w:pPr><w:spacing w:line="220"/></w:pPr><w:r><w:t>hola</w:t></w:r></w:p>
</w:body></w:document>`;

async function buildDocx(): Promise<Blob> {
  const zip = new JSZip();
  zip.file('word/document.xml', DOCUMENT_XML);
  zip.file('word/media/image1.png', pngHeader(10, 10));
  zip.file(
    'word/_rels/document.xml.rels',
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>'
  );
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/></Types>'
  );
  return zip.generateAsync({ type: 'blob' });
}

const bbox = { x0: 10, y0: 20, x1: 110, y1: 220 };

describe('restoreMissingPdfImages', () => {
  it('inserta solo las imágenes que faltan y conserva las existentes', async () => {
    const assets: PdfImageAsset[] = [
      { data: pngHeader(10, 10), ext: 'png', width: 10, height: 10, bbox },
      { data: pngHeader(20, 20), ext: 'png', width: 20, height: 20, bbox }
    ];

    const result = await restoreMissingPdfImages(await buildDocx(), assets);
    const zip = await JSZip.loadAsync(result);
    const xml = await zip.file('word/document.xml')!.async('string');
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');

    expect(zip.file('word/media/paperwave-image-1.png')).not.toBeNull();
    expect(zip.file('word/media/paperwave-image-2.png')).toBeNull();
    expect(xml).toContain('<wp:positionH relativeFrom="page"><wp:posOffset>127000</wp:posOffset></wp:positionH>');
    expect(xml).toContain('<wp:positionV relativeFrom="page"><wp:posOffset>254000</wp:posOffset></wp:positionV>');
    expect(xml.indexOf('<w:spacing')).toBeLessThan(xml.indexOf('<w:drawing>'));
    expect(rels).toContain('Id="paperwaveImage1"');
    expect(rels).not.toContain('paperwaveImage2');
  });

  it('devuelve el original si todas las imágenes ya existen', async () => {
    const blob = await buildDocx();
    const result = await restoreMissingPdfImages(blob, [
      { data: pngHeader(10, 10), ext: 'png', width: 10, height: 10, bbox }
    ]);
    expect(result).toBe(blob);
  });
});
