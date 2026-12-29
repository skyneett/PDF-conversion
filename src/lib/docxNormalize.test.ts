import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { normalizeDocxLayout } from './docxNormalize';

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>uno</w:t></w:r></w:p>
<w:p><w:pPr><w:sectPr><w:pgSz w:w="11900" w:h="16840"/><w:pgMar w:top="840" w:right="1440" w:bottom="76" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>
<w:p><w:pPr><w:spacing w:line="220"/></w:pPr><w:r><w:t>dos</w:t></w:r></w:p>
<w:p><w:pPr><w:sectPr><w:pgSz w:w="11900" w:h="16840"/><w:pgMar w:top="0" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>
<w:p><w:r><w:t>tres</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11900" w:h="16840"/><w:pgMar w:top="0" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;

async function buildDocx(): Promise<Blob> {
  const zip = new JSZip();
  zip.file('word/document.xml', DOCUMENT_XML);
  return zip.generateAsync({ type: 'blob' });
}

describe('normalizeDocxLayout', () => {
  it('une las secciones con saltos de página y márgenes uniformes', async () => {
    const result = await normalizeDocxLayout(await buildDocx(), {
      leftRatio: 84 / 595,
      rightRatio: 84 / 595
    });
    const zip = await JSZip.loadAsync(result);
    const xml = await zip.file('word/document.xml')!.async('string');

    expect(xml.match(/<w:sectPr\b/g)).toHaveLength(1);
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(2);
    expect(xml).not.toContain('<w:pPr><w:sectPr');
    expect(xml).toContain(
      '<w:pgMar w:top="0" w:right="1680" w:bottom="0" w:left="1680" w:header="720" w:footer="720" w:gutter="0"/>'
    );
    expect(xml).toContain('<w:pPr><w:pageBreakBefore/><w:spacing w:line="220"/></w:pPr>');
    expect(xml).toContain('<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>tres</w:t></w:r></w:p>');
  });

  it('ajusta sangría y ancho de tablas al área útil de la página', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:tbl><w:tblPr><w:tblW w:type="auto" w:w="0"/><w:tblInd w:w="1000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="6000"/><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="0" w:right="1000" w:bottom="0" w:left="1000" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    const result = await normalizeDocxLayout(blob, { leftRatio: 0.05, rightRatio: 0.05 });
    const out = await JSZip.loadAsync(result);
    const xml = await out.file('word/document.xml')!.async('string');

    const left = 12240 * 0.05;
    const contentWidth = 12240 - left * 2;
    const indent = 1000 - left;
    expect(xml).toContain(`<w:tblInd w:w="${Math.round(indent)}"`);
    const widths = Array.from(xml.matchAll(/<w:(?:gridCol|tcW)\b[^>]*\bw:w="([\d.]+)"/g), (m) =>
      Number(m[1])
    );
    expect(widths.length).toBe(4);
    const gridSum = widths[0] + widths[1];
    const rowSum = widths[2] + widths[3];
    expect(gridSum).toBeLessThanOrEqual(contentWidth - indent + 1);
    expect(gridSum).toBeGreaterThanOrEqual(contentWidth - indent - 4);
    expect(rowSum).toBeLessThanOrEqual(contentWidth - indent + 1);
    expect(rowSum).toBeGreaterThanOrEqual(contentWidth - indent - 4);
  });

  it('reconstruye columnas desde las celdas y completa tablas casi del ancho útil', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:tbl><w:tblPr><w:tblW w:type="auto" w:w="0"/><w:tblInd w:w="600" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/><w:gridSpan w:val="2"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p/></w:tc></w:tr><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>
<w:sectPr><w:pgSz w:w="12000" w:h="15840"/><w:pgMar w:top="0" w:right="600" w:bottom="0" w:left="600" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    const result = await normalizeDocxLayout(blob, { leftRatio: 0.05, rightRatio: 0.05 });
    const out = await JSZip.loadAsync(result);
    const xml = await out.file('word/document.xml')!.async('string');
    const grid = xml.match(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/)![0];
    const columns = Array.from(grid.matchAll(/<w:gridCol w:w="([\d.]+)"/g), (m) => Number(m[1]));
    expect(columns).toHaveLength(4);
    expect(columns.reduce((sum, value) => sum + value, 0)).toBe(10800);
    expect(columns[0] / columns[1]).toBeCloseTo(2, 1);
    expect(columns[2] / columns[1]).toBeCloseTo(3, 1);
    expect(columns[3] / columns[1]).toBeCloseTo(4, 1);
    const firstRowWidths = Array.from(xml.match(/<w:tr>[\s\S]*?<\/w:tr>/)![0].matchAll(/<w:tcW w:w="([\d.]+)"/g), (m) =>
      Number(m[1])
    );
    expect(firstRowWidths[0]).toBeGreaterThan(firstRowWidths[2]);
  });

  it('elimina saltos de columna de pdf2docx sin romper texto ni secciones finales', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>Formaci´on Acad´emica</w:t></w:r></w:p>
<w:p><w:pPr><w:sectPr><w:type w:val="nextColumn"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="0" w:right="579" w:bottom="0" w:left="576" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:num="2" w:equalWidth="0"><w:col w:w="6988" w:space="0"/><w:col w:w="4120" w:space="0"/></w:cols></w:sectPr></w:pPr></w:p>
<w:p><w:r><w:t>Medell´ın, Espa˜nol, inform�tica, Hern�n, Medell�n, se�or, C�dula, énfasis</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="0" w:right="579" w:bottom="0" w:left="576" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`
    );

    const blob = await zip.generateAsync({ type: 'blob' });
    const result = await normalizeDocxLayout(blob, { leftRatio: 0.05, rightRatio: 0.05 });
    const out = await JSZip.loadAsync(result);
    const xml = await out.file('word/document.xml')!.async('string');

    expect(xml).toContain('Formación Académica');
    expect(xml).toContain('Medellín, Español, informática, Hernán, Medellín, señor, Cédula, énfasis');
    expect(xml).not.toContain('<w:type w:val="nextColumn"/>');
    expect(xml).not.toContain('<w:cols ');
    expect(xml.match(/<w:sectPr\b/g)).toHaveLength(1);
  });

  it('limpia espaciado excesivo solo en párrafos vacíos', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:spacing w:before="5630" w:after="33414"/></w:pPr></w:p>
<w:p><w:pPr><w:spacing w:before="200" w:after="100"/></w:pPr><w:r><w:t>Texto real</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11920" w:h="16840"/><w:pgMar w:top="0" w:right="1000" w:bottom="0" w:left="1000" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    const result = await normalizeDocxLayout(blob, { leftRatio: 0.05, rightRatio: 0.05 });
    const out = await JSZip.loadAsync(result);
    const xml = await out.file('word/document.xml')!.async('string');

    expect(xml).not.toContain('w:before="5630"');
    expect(xml).not.toContain('w:after="33414"');
    expect(xml).toContain('Texto real');
    expect(xml).toContain('w:before="200"');
  });

  it('conserva pageBreakBefore de contenido real', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:spacing w:before="5630"/><w:pageBreakBefore/></w:pPr></w:p>
<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Contenido real</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11920" w:h="16840"/><w:pgMar w:top="0" w:right="1000" w:bottom="0" w:left="1000" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    const result = await normalizeDocxLayout(blob, { leftRatio: 0.05, rightRatio: 0.05 });
    const out = await JSZip.loadAsync(result);
    const xml = await out.file('word/document.xml')!.async('string');

    expect(xml).toContain('Contenido real');
    expect(xml).not.toContain('w:before="5630"');
    expect(xml).toContain('<w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Contenido real</w:t></w:r>');
  });

  it('devuelve el original si no hay document.xml', async () => {
    const zip = new JSZip();
    zip.file('word/other.xml', '<root/>');
    const blob = await zip.generateAsync({ type: 'blob' });
    const result = await normalizeDocxLayout(blob, { leftRatio: 0.1, rightRatio: 0.1 });
    expect(result).toBe(blob);
  });
});
