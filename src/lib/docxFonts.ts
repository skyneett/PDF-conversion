import JSZip from 'jszip';

const FONT_TABLE_PATH = 'word/fontTable.xml';
const FONT_PART_PREFIX = 'word/fonts/';

export interface DocxFontInfo {
  fonts: string[];
  embeddedFontCount: number;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export async function extractDocxFonts(file: Blob): Promise<DocxFontInfo> {
  const zip = await JSZip.loadAsync(file);
  const fontTable = zip.file(FONT_TABLE_PATH);
  const fonts = new Set<string>();

  if (fontTable) {
    const xml = await fontTable.async('string');
    for (const match of xml.matchAll(/<w:font\b[^>]*\bw:name="([^"]+)"/gi)) {
      const name = decodeXmlEntities(match[1]).trim();
      if (name && !name.startsWith('@')) fonts.add(name);
    }
  }

  const embeddedFontCount = Object.keys(zip.files).filter(
    (path) => path.startsWith(FONT_PART_PREFIX) && !zip.files[path].dir
  ).length;

  return {
    fonts: [...fonts].sort((left, right) => left.localeCompare(right, 'es')),
    embeddedFontCount
  };
}
