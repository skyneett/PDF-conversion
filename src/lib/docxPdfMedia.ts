import JSZip from 'jszip';

export interface PdfImageAsset {
  data: Uint8Array;
  ext: string;
  width: number;
  height: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.length < 24 ||
    bytes[0] !== 137 ||
    bytes[1] !== 80 ||
    bytes[2] !== 78 ||
    bytes[3] !== 71
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function readJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const sofMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = bytes[offset + 1];
    offset += 2;
    while (marker === 0xff && offset < bytes.length) {
      marker = bytes[offset];
      offset += 1;
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) return null;
    if (sofMarkers.has(marker)) {
      if (length < 8) return null;
      return {
        height: (bytes[offset + 3] << 8) | bytes[offset + 4],
        width: (bytes[offset + 5] << 8) | bytes[offset + 6]
      };
    }
    offset += length;
  }
  return null;
}

function imageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  return readPngDimensions(bytes) ?? readJpegDimensions(bytes);
}

function dimensionKey(width: number, height: number): string {
  return `${width}x${height}`;
}

function normalizeExtension(ext: string): string | null {
  const lower = ext.toLowerCase();
  if (lower === 'png') return 'png';
  if (lower === 'jpg' || lower === 'jpeg') return 'jpeg';
  return null;
}

function anchoredDrawing(
  index: number,
  asset: PdfImageAsset,
  extension: string,
  docPrId: number
): string {
  const x = Math.round(asset.bbox.x0 * 12700);
  const y = Math.round(asset.bbox.y0 * 12700);
  const width = Math.max(1, Math.round((asset.bbox.x1 - asset.bbox.x0) * 12700));
  const height = Math.max(1, Math.round((asset.bbox.y1 - asset.bbox.y0) * 12700));
  const relationship = `paperwaveImage${index}`;
  const mediaName = `paperwave-image-${index}.${extension}`;

  return `<w:r><w:drawing>
    <wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251658240 + index}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
      <wp:simplePos x="0" y="0"/>
      <wp:positionH relativeFrom="page"><wp:posOffset>${x}</wp:posOffset></wp:positionH>
      <wp:positionV relativeFrom="page"><wp:posOffset>${y}</wp:posOffset></wp:positionV>
      <wp:extent cx="${width}" cy="${height}"/>
      <wp:effectExtent l="0" t="0" r="0" b="0"/>
      <wp:wrapNone/>
      <wp:docPr id="${docPrId}" name="${mediaName}" descr="Imagen restaurada del PDF"/>
      <wp:cNvGraphicFramePr/>
      <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
            <pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${mediaName}"/><pic:cNvPicPr/></pic:nvPicPr>
            <pic:blipFill><a:blip r:embed="${relationship}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
            <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
          </pic:pic>
        </a:graphicData>
      </a:graphic>
    </wp:anchor>
  </w:drawing></w:r>`;
}

function insertAnchors(documentXml: string, anchors: string): string {
  if (!anchors) return documentXml;

  let xml = documentXml;
  if (!/xmlns:wp=/.test(xml)) {
    xml = xml.replace(/<w:document\b[^>]*>/, (tag) =>
      tag.replace(/>$/, ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">')
    );
  }

  const paragraph = /<w:p\b[^>]*>/.exec(xml);
  if (paragraph) {
    const afterOpen = paragraph.index + paragraph[0].length;
    const rest = xml.slice(afterOpen);
    const properties = /^<w:pPr\b[^>]*>/.exec(rest);
    let insertAt = afterOpen;
    if (properties) {
      const selfClosing = /^<w:pPr\b[^>]*\/>/.exec(properties[0]);
      if (selfClosing) {
        insertAt += properties[0].length;
      } else {
        const closing = rest.indexOf('</w:pPr>');
        if (closing >= 0) insertAt += closing + '</w:pPr>'.length;
      }
    }
    return `${xml.slice(0, insertAt)}${anchors}${xml.slice(insertAt)}`;
  }

  const paragraphXml = `<w:p>${anchors}</w:p>`;
  if (/<w:sectPr\s*\/>/.test(xml)) {
    return xml.replace(/<w:sectPr\s*\/>/, (sect) => `${paragraphXml}${sect}`);
  }
  return xml.replace('</w:body>', `${paragraphXml}</w:body>`);
}

export async function restoreMissingPdfImages(
  blob: Blob,
  assets: PdfImageAsset[]
): Promise<Blob> {
  const usableAssets = assets
    .map((asset) => ({ asset, extension: normalizeExtension(asset.ext) }))
    .filter((entry): entry is { asset: PdfImageAsset; extension: string } => entry.extension !== null);
  if (usableAssets.length === 0) return blob;

  const zip = await JSZip.loadAsync(blob);
  const documentFile = zip.file('word/document.xml');
  if (!documentFile) return blob;

  const relationshipsFile = zip.file('word/_rels/document.xml.rels');
  let relationshipsXml = relationshipsFile
    ? await relationshipsFile.async('string')
    : '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';

  const existingMedia = new Map<string, number>();
  for (const name of Object.keys(zip.files)) {
    if (!/^word\/media\/[^/]+$/.test(name) || name.includes('paperwave-')) continue;
    const file = zip.file(name);
    if (!file) continue;
    const dimensions = imageDimensions(await file.async('uint8array'));
    if (!dimensions) continue;
    const key = dimensionKey(dimensions.width, dimensions.height);
    existingMedia.set(key, (existingMedia.get(key) ?? 0) + 1);
  }

  let documentXml = await documentFile.async('string');
  const existingIds = Array.from(documentXml.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g), (match) =>
    Number(match[1])
  );
  let nextDocPrId = Math.max(0, ...existingIds) + 1;
  let contentTypes = (await zip.file('[Content_Types].xml')?.async('string')) ?? '';
  const anchors: string[] = [];
  let embedded = 0;

  for (const { asset, extension } of usableAssets) {
    const key = dimensionKey(asset.width, asset.height);
    const available = existingMedia.get(key) ?? 0;
    if (available > 0) {
      existingMedia.set(key, available - 1);
      continue;
    }

    embedded += 1;
    const mediaName = `paperwave-image-${embedded}.${extension}`;
    zip.file(`word/media/${mediaName}`, asset.data);
    relationshipsXml = relationshipsXml.replace(
      '</Relationships>',
      `<Relationship Id="paperwaveImage${embedded}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/></Relationships>`
    );
    anchors.push(anchoredDrawing(embedded, asset, extension, nextDocPrId));
    nextDocPrId += 1;

    if (contentTypes) {
      const contentType = extension === 'png' ? 'image/png' : 'image/jpeg';
      if (!new RegExp(`Default\\s+Extension="${extension}"`, 'i').test(contentTypes)) {
        contentTypes = contentTypes.replace(
          '</Types>',
          `<Default Extension="${extension}" ContentType="${contentType}"/></Types>`
        );
      }
    }
  }

  if (embedded === 0) return blob;

  documentXml = insertAnchors(documentXml, anchors.join(''));
  zip.file('word/document.xml', documentXml);
  zip.file('word/_rels/document.xml.rels', relationshipsXml);
  if (contentTypes) zip.file('[Content_Types].xml', contentTypes);

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });
}
