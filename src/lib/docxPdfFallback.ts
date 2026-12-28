import JSZip from 'jszip';

export interface PdfFallbackPageSize {
  width: number;
  height: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function relationshipId(index: number): string {
  return `paperwaveVisual${index}`;
}

function pageDrawing(index: number, width: number, height: number): string {
  const relationship = relationshipId(index);
  const cx = Math.max(1, Math.round(width * 12700));
  const cy = Math.max(1, Math.round(height * 12700));

  return `<w:p><w:r><w:drawing>
    <wp:inline distT="0" distB="0" distL="0" distR="0">
      <wp:extent cx="${cx}" cy="${cy}"/>
      <wp:effectExtent l="0" t="0" r="0" b="0"/>
      <wp:docPr id="${index}" name="Vista visual de PDF ${index}" descr="Referencia visual de la página ${index}"/>
      <wp:cNvGraphicFramePr/>
      <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
            <pic:nvPicPr><pic:cNvPr id="${index}" name="paperwave-page-${index}.png"/><pic:cNvPicPr/></pic:nvPicPr>
            <pic:blipFill><a:blip r:embed="${relationship}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
            <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
          </pic:pic>
        </a:graphicData>
      </a:graphic>
    </wp:inline>
  </w:drawing></w:r></w:p>`;
}

function normalizedTokens(text: string): Set<string> {
  const normalized = text
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .toLowerCase();
  return new Set(normalized.split(/\s+/).filter((token) => token.length >= 2));
}

export async function calculateDocxTextCoverage(blob: Blob, extractedText: string): Promise<number> {
  if (!extractedText.trim()) return 1;

  try {
    const zip = await JSZip.loadAsync(blob);
    const documentFile = zip.file('word/document.xml');
    if (!documentFile) return 0;

    const xml = await documentFile.async('string');
    const text = Array.from(xml.matchAll(/<w:t[^>]*>(?:\s*)([^<]*)<\/w:t>/g), (match) => match[1])
      .join(' ');
    const expected = normalizedTokens(extractedText);
    if (expected.size === 0) return 1;

    const found = normalizedTokens(text);
    let matches = 0;
    expected.forEach((token) => {
      if (found.has(token)) matches += 1;
    });
    return matches / expected.size;
  } catch {
    return 0;
  }
}

function textParagraph(text: string): string {
  const lines = text.split(/\r?\n/);
  const runs = lines
    .map((line) => `<w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r><w:r><w:br/></w:r>`)
    .join('');
  return `<w:p><w:r><w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/><w:vanish/></w:rPr>${runs}</w:r></w:p>`;
}

export async function embedPdfVisualFallback(
  blob: Blob,
  pageImages: Uint8Array[],
  extractedText: string,
  pageSize?: PdfFallbackPageSize
): Promise<Blob> {
  if (pageImages.length === 0) return blob;

  const zip = await JSZip.loadAsync(blob);
  const documentFile = zip.file('word/document.xml');
  if (!documentFile) return blob;

  let documentXml = await documentFile.async('string');
  const relationshipsFile = zip.file('word/_rels/document.xml.rels');
  let relationshipsXml = relationshipsFile
    ? await relationshipsFile.async('string')
    : '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';

  const width = pageSize?.width ?? 612;
  const height = pageSize?.height ?? 792;
  const additions: string[] = [];

  pageImages.forEach((pixels, offset) => {
    const index = offset + 1;
    const mediaName = `word/media/paperwave-page-${index}.png`;
    zip.file(mediaName, pixels);
    const relationship = relationshipId(index);
    relationshipsXml = relationshipsXml.replace(
      '</Relationships>',
      `<Relationship Id="${relationship}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/paperwave-page-${index}.png"/></Relationships>`
    );
    additions.push(pageDrawing(index, width, height));
  });

  additions.push(textParagraph(extractedText));
  const appendix = `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t xml:space="preserve"> </w:t></w:r></w:p>${additions.join('')}`;

  if (/<w:sectPr\s*\/>/.test(documentXml)) {
    documentXml = documentXml.replace(/<w:sectPr\s*\/>/, (sect) => `${appendix}${sect}`);
  } else if (/<w:sectPr\b[^>]*>/.test(documentXml)) {
    documentXml = documentXml.replace(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/, (sect) => `${appendix}${sect}`);
  } else {
    documentXml = documentXml.replace('</w:body>', `${appendix}</w:body>`);
  }

  zip.file('word/document.xml', documentXml);
  zip.file('word/_rels/document.xml.rels', relationshipsXml);

  const contentTypesFile = zip.file('[Content_Types].xml');
  if (contentTypesFile) {
    let contentTypes = await contentTypesFile.async('string');
    if (!/Default\s+Extension="png"/.test(contentTypes)) {
      contentTypes = contentTypes.replace(
        '</Types>',
        '<Default Extension="png" ContentType="image/png"/></Types>'
      );
    }
    zip.file('[Content_Types].xml', contentTypes);
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });
}
