import JSZip from 'jszip';

const FONT_TABLE_PATH = 'word/fontTable.xml';
const FONT_PART_PREFIX = 'word/fonts/';

interface FontFaceSource {
  family: string;
  local: string;
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
}

const FONT_FALLBACKS: FontFaceSource[] = [
  {
    family: 'Arial',
    local: 'Arial',
    regular: 'fonts/liberation/LiberationSans-Regular.ttf',
    bold: 'fonts/liberation/LiberationSans-Bold.ttf',
    italic: 'fonts/liberation/LiberationSans-Italic.ttf',
    boldItalic: 'fonts/liberation/LiberationSans-BoldItalic.ttf'
  },
  {
    family: 'Arial Narrow',
    local: 'Arial Narrow',
    regular: 'fonts/liberation-narrow/LiberationSansNarrow-Regular.ttf',
    bold: 'fonts/liberation-narrow/LiberationSansNarrow-Bold.ttf',
    italic: 'fonts/liberation-narrow/LiberationSansNarrow-Italic.ttf',
    boldItalic: 'fonts/liberation-narrow/LiberationSansNarrow-BoldItalic.ttf'
  },
  {
    family: 'Times New Roman',
    local: 'Times New Roman',
    regular: 'fonts/liberation/LiberationSerif-Regular.ttf',
    bold: 'fonts/liberation/LiberationSerif-Bold.ttf',
    italic: 'fonts/liberation/LiberationSerif-Italic.ttf',
    boldItalic: 'fonts/liberation/LiberationSerif-BoldItalic.ttf'
  },
  {
    family: 'Courier New',
    local: 'Courier New',
    regular: 'fonts/liberation/LiberationMono-Regular.ttf',
    bold: 'fonts/liberation/LiberationMono-Bold.ttf',
    italic: 'fonts/liberation/LiberationMono-Italic.ttf',
    boldItalic: 'fonts/liberation/LiberationMono-BoldItalic.ttf'
  },
  {
    family: 'Calibri',
    local: 'Calibri',
    regular: 'fonts/carlito/Carlito-Regular.ttf',
    bold: 'fonts/carlito/Carlito-Bold.ttf',
    italic: 'fonts/carlito/Carlito-Italic.ttf',
    boldItalic: 'fonts/carlito/Carlito-BoldItalic.ttf'
  },
  {
    family: 'Cambria',
    local: 'Cambria',
    regular: 'fonts/caladea/Caladea-Regular.ttf',
    bold: 'fonts/caladea/Caladea-Bold.ttf',
    italic: 'fonts/caladea/Caladea-Italic.ttf',
    boldItalic: 'fonts/caladea/Caladea-BoldItalic.ttf'
  }
];

export interface DocxFontInfo {
  fonts: string[];
  embeddedFontCount: number;
}

function fontFaceRule(
  family: string,
  local: string,
  file: string,
  weight: number,
  style: 'normal' | 'italic',
  baseHref: string
): string {
  const url = new URL(file, baseHref).href;
  const suffix =
    weight === 700
      ? style === 'italic'
        ? ' Bold Italic'
        : ' Bold'
      : style === 'italic'
        ? ' Italic'
        : '';
  return `@font-face{font-family:"${family}";src:local("${local}${suffix}"),url("${url}") format("truetype");font-weight:${weight};font-style:${style};font-display:swap;}`;
}

export function buildDocxFontFaceCss(baseHref: string): string {
  return FONT_FALLBACKS.map((font) =>
    [
      fontFaceRule(font.family, font.local, font.regular, 400, 'normal', baseHref),
      fontFaceRule(font.family, font.local, font.bold, 700, 'normal', baseHref),
      fontFaceRule(font.family, font.local, font.italic, 400, 'italic', baseHref),
      fontFaceRule(font.family, font.local, font.boldItalic, 700, 'italic', baseHref)
    ].join('')
  ).join('');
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
