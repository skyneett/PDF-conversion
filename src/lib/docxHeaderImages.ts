import JSZip from 'jszip';

export interface DocxHeaderImageAnchor {
  dataUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
  relativeX: string;
  relativeY: string;
}

const EMU_PER_POINT = 12700;
const HEADER_PART = /^word\/header\d*\.xml$/;
const BLIP = /<a:blip\b[^>]*>/g;
const RELATIONSHIP = /<Relationship\b[^>]*>/g;
const ANCHOR = /<wp:anchor\b[\s\S]*?<\/wp:anchor>/g;
const POSITION_H = /<wp:positionH\b([^>]*)>([\s\S]*?)<\/wp:positionH>/;
const POSITION_V = /<wp:positionV\b([^>]*)>([\s\S]*?)<\/wp:positionV>/;
const POS_OFFSET = /<wp:posOffset>\s*(-?\d+)\s*<\/wp:posOffset>/;

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return match ? match[1] : null;
}

function emuToPt(value: string | null): number {
  if (!value) return 0;

  const amount = Number(value);
  return Number.isFinite(amount) ? amount / EMU_PER_POINT : 0;
}

function resolveMediaPath(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  if (target.startsWith('word/')) return target;
  return `word/${target}`;
}

function mimeType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';

  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'gif') return 'image/gif';
  if (extension === 'bmp') return 'image/bmp';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'tif' || extension === 'tiff') return 'image/tiff';

  return 'image/png';
}

export function parseHeaderImageAnchors(
  xml: string,
  relationships: Map<string, string>,
  media: Map<string, string>
): DocxHeaderImageAnchor[] {
  const anchors: DocxHeaderImageAnchor[] = [];

  for (const match of xml.matchAll(ANCHOR)) {
    const anchorXml = match[0];
    const blip = anchorXml.match(BLIP)?.[0];
    const embed = blip ? attribute(blip, 'r:embed') : null;
    if (!embed) continue;

    const target = relationships.get(embed);
    if (!target) continue;

    const path = resolveMediaPath(target);
    const base64 = media.get(path);
    if (!base64) continue;

    const extent = anchorXml.match(/<wp:extent\b[^>]*>/)?.[0];
    if (!extent) continue;

    const width = emuToPt(attribute(extent, 'cx'));
    const height = emuToPt(attribute(extent, 'cy'));
    if (width <= 0 || height <= 0) continue;

    const positionH = anchorXml.match(POSITION_H);
    const positionV = anchorXml.match(POSITION_V);
    const offsetH = positionH?.[2].match(POS_OFFSET)?.[1] ?? '0';
    const offsetV = positionV?.[2].match(POS_OFFSET)?.[1] ?? '0';

    anchors.push({
      dataUrl: `data:${mimeType(path)};base64,${base64}`,
      x: emuToPt(offsetH),
      y: emuToPt(offsetV),
      width,
      height,
      relativeX: positionH ? attribute(positionH[1], 'relativeFrom') ?? 'page' : 'page',
      relativeY: positionV ? attribute(positionV[1], 'relativeFrom') ?? 'paragraph' : 'paragraph'
    });
  }

  return anchors;
}

export async function extractHeaderImageAnchors(blob: Blob): Promise<DocxHeaderImageAnchor[]> {
  const zip = await JSZip.loadAsync(blob);
  const anchors: DocxHeaderImageAnchor[] = [];
  const seen = new Set<string>();

  for (const headerPath of Object.keys(zip.files).filter((path) => HEADER_PART.test(path))) {
    const headerFile = zip.file(headerPath);
    if (!headerFile) continue;

    const xml = await headerFile.async('string');
    const relationships = new Map<string, string>();
    const relsFile = zip.file(`word/_rels/${headerPath.slice('word/'.length)}.rels`);

    if (relsFile) {
      const relsXml = await relsFile.async('string');
      for (const match of relsXml.matchAll(RELATIONSHIP)) {
        const id = attribute(match[0], 'Id');
        const target = attribute(match[0], 'Target');
        if (id && target) relationships.set(id, target);
      }
    }

    const media = new Map<string, string>();
    for (const match of xml.matchAll(BLIP)) {
      const embed = attribute(match[0], 'r:embed');
      if (!embed) continue;

      const target = relationships.get(embed);
      if (!target) continue;

      const path = resolveMediaPath(target);
      if (media.has(path)) continue;

      const file = zip.file(path);
      if (!file) continue;

      media.set(path, await file.async('base64'));
    }

    for (const anchor of parseHeaderImageAnchors(xml, relationships, media)) {
      const key = `${anchor.dataUrl}|${anchor.x}|${anchor.y}|${anchor.width}|${anchor.height}`;
      if (seen.has(key)) continue;

      seen.add(key);
      anchors.push(anchor);
    }
  }

  return anchors;
}
