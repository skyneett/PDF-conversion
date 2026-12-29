import JSZip from 'jszip';

export interface DocxContentMargins {
  leftRatio: number;
  rightRatio: number;
}

const INLINE_SECTION_BREAK =
  /<w:p\b[^>]*><w:pPr><w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr><\/w:pPr><\/w:p>\s*(<w:p\b[^>]*>)\s*(<w:pPr\b[^>]*>)?/g;

function normalizeUnicodeText(value: string): string {
  return value
    .replace(/´in/g, 'ín')
    .replace(/´ın/g, 'ín')
    .replace(/´an/g, 'án')
    .replace(/´en/g, 'én')
    .replace(/´on/g, 'ón')
    .replace(/´un/g, 'ún')
    .replace(/´a/g, 'á')
    .replace(/´e/g, 'é')
    .replace(/´i/g, 'í')
    .replace(/´o/g, 'ó')
    .replace(/´u/g, 'ú')
    .replace(/Hern�n/g, 'Hernán')
    .replace(/Medell�n/g, 'Medellín')
    .replace(/se�or/g, 'señor')
    .replace(/C�dula/g, 'Cédula')
    .replace(/�tica/g, 'ática')
    .replace(/�nfasis/g, 'énfasis')
    .replace(/�n/g, 'ón')
    .replace(/�a/g, 'á')
    .replace(/�e/g, 'é')
    .replace(/�i/g, 'í')
    .replace(/�o/g, 'ó')
    .replace(/�u/g, 'ú')
    .replace(/˜n/g, 'ñ')
    .replace(/˜N/g, 'Ñ');
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 0.45);
}

function findTopLevelTables(xml: string): Array<{ start: number; end: number }> {
  const tables: Array<{ start: number; end: number }> = [];
  const tags = /<w:tbl\b[^>]*>|<\/w:tbl>/g;
  let depth = 0;
  let start = -1;
  let match: RegExpExecArray | null;

  while ((match = tags.exec(xml)) !== null) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        tables.push({ start, end: tags.lastIndex });
        start = -1;
      }
    } else {
      if (depth === 0) start = match.index;
      depth += 1;
    }
  }

  return tables;
}

interface DirectCell {
  width: number;
  span: number;
  widthStart: number;
  widthEnd: number;
}

interface DirectRow {
  cells: DirectCell[];
}

function parseDirectRows(table: string): DirectRow[] {
  const tokens = /<w:(tbl|tr|tc)\b[^>]*>|<\/w:(tbl|tr|tc)>/g;
  const rows: DirectRow[] = [];
  let depth = 0;
  let row: DirectRow | null = null;
  let match: RegExpExecArray | null;

  while ((match = tokens.exec(table)) !== null) {
    const open = match[1];
    const close = match[2];
    if (open) {
      if (open === 'tbl') {
        depth += 1;
      } else if (depth === 1 && open === 'tr') {
        row = { cells: [] };
      } else if (depth === 1 && open === 'tc' && row) {
        const tailStart = tokens.lastIndex;
        const tail = table.slice(tailStart, tailStart + 1200);
        const properties = /^\s*<w:tcPr\b[^>]*>[\s\S]*?<\/w:tcPr>/.exec(tail);
        let width = 0;
        let span = 1;
        let widthStart = -1;
        let widthEnd = -1;
        if (properties) {
          const widthMatch = /<w:tcW\b[^>]*\bw:w="([\d.]+)"/.exec(properties[0]);
          if (widthMatch) {
            width = Number(widthMatch[1]) || 0;
            widthStart = tailStart + properties.index + (widthMatch.index ?? 0) + widthMatch[0].lastIndexOf(widthMatch[1]);
            widthEnd = widthStart + widthMatch[1].length;
          }
          const spanMatch = /<w:gridSpan\b[^>]*\bw:val="(\d+)"/.exec(properties[0]);
          if (spanMatch) span = Math.max(1, Number(spanMatch[1]) || 1);
        }
        row.cells.push({ width, span, widthStart, widthEnd });
      }
    } else if (close) {
      if (close === 'tbl') {
        depth -= 1;
      } else if (depth === 1 && close === 'tr' && row) {
        rows.push(row);
        row = null;
      }
    }
  }

  return rows;
}

function rebuildTableGrid(table: string, rows: DirectRow[]): { table: string; width: number } {
  if (rows.length === 0) return { table, width: 0 };

  const columnCount = Math.max(...rows.map((row) => row.cells.reduce((sum, cell) => sum + cell.span, 0)));
  if (columnCount <= 0) return { table, width: 0 };

  const candidates = rows.filter(
    (row) =>
      row.cells.length > 0 &&
      row.cells.reduce((sum, cell) => sum + cell.span, 0) === columnCount &&
      row.cells.every((cell) => cell.width > 0)
  );
  if (candidates.length === 0) return { table, width: 0 };

  const finest = candidates.reduce((best, row) => {
    const bestSingles = best.cells.filter((cell) => cell.span === 1).length;
    const rowSingles = row.cells.filter((cell) => cell.span === 1).length;
    if (row.cells.length !== best.cells.length) {
      return row.cells.length > best.cells.length ? row : best;
    }
    return rowSingles > bestSingles ? row : best;
  });

  const columns: number[] = [];
  for (const cell of finest.cells) {
    const share = cell.width / cell.span;
    for (let index = 0; index < cell.span; index += 1) columns.push(share);
  }
  if (columns.length !== columnCount) return { table, width: 0 };

  const existingGrid = /<w:tblGrid\b[^>]*>[\s\S]*?<\/w:tblGrid>/.exec(table);
  const gridColumns = existingGrid
    ? Array.from(existingGrid[0].matchAll(/<w:gridCol\b[^>]*\bw:w="([\d.]+)"/g), (m) => Number(m[1]))
    : [];

  const rounded = columns.map((column) => Math.max(1, Math.round(column)));
  const width = rounded.reduce((sum, value) => sum + value, 0);
  const unchanged =
    gridColumns.length === rounded.length && gridColumns.every((value, index) => value === rounded[index]);
  if (unchanged) return { table, width };

  const gridXml = `<w:tblGrid>${rounded.map((value) => `<w:gridCol w:w="${value}"/>`).join('')}</w:tblGrid>`;
  let updated = existingGrid
    ? `${table.slice(0, existingGrid.index)}${gridXml}${table.slice(existingGrid.index + existingGrid[0].length)}`
    : table;

  if (/<w:tblW\b[^>]*\/>/.test(updated)) {
    updated = updated.replace(/<w:tblW\b[^>]*\/>/, `<w:tblW w:type="dxa" w:w="${width}"/>`);
  }

  return { table: updated, width };
}

function scaleDirectWidths(table: string, rows: DirectRow[], factor: number): string {
  const edits: Array<{ start: number; end: number; value: string }> = [];
  for (const row of rows) {
    for (const cell of row.cells) {
      if (cell.widthStart < 0 || cell.widthEnd <= cell.widthStart || cell.width <= 0) continue;
      edits.push({
        start: cell.widthStart,
        end: cell.widthEnd,
        value: String(Math.max(1, Math.round(cell.width * factor)))
      });
    }
  }

  const grid = /<w:tblGrid\b[^>]*>[\s\S]*?<\/w:tblGrid>/.exec(table);
  if (grid) {
    const base = grid.index;
    for (const column of grid[0].matchAll(/<w:gridCol\b[^>]*\bw:w="([\d.]+)"/g)) {
      const value = column[1];
      const start = base + (column.index ?? 0) + column[0].lastIndexOf(value);
      edits.push({
        start,
        end: start + value.length,
        value: String(Math.max(1, Math.round(Number(value) * factor)))
      });
    }
  }

  let updated = table;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    updated = `${updated.slice(0, edit.start)}${edit.value}${updated.slice(edit.end)}`;
  }
  return updated;
}

function normalizeTable(tablesXml: string, leftMargin: number, availablePageWidth: number): string {
  let table = tablesXml;
  const tableProperties = /^<w:tbl\b[^>]*>\s*<w:tblPr\b[^>]*>[\s\S]*?<\/w:tblPr>/.exec(table);
  let indent = 0;

  if (tableProperties) {
    const indentTag = /<w:tblInd\b[^>]*\/>/.exec(tableProperties[0]);
    if (indentTag) {
      const widthMatch = /\bw:w="([\d.]+)"/.exec(indentTag[0]);
      const oldIndent = widthMatch ? Number(widthMatch[1]) || 0 : 0;
      indent = Math.max(0, Math.round(oldIndent - leftMargin));
      const updatedTag = widthMatch
        ? indentTag[0].replace(/\bw:w="[\d.]+"/, `w:w="${indent}"`)
        : indentTag[0];
      table =
        table.slice(0, tableProperties.index) +
        tableProperties[0].replace(indentTag[0], updatedTag) +
        table.slice(tableProperties.index + tableProperties[0].length);
    }
  }

  const rows = parseDirectRows(table);
  const rebuilt = rebuildTableGrid(table, rows);
  table = rebuilt.table;

  const available = Math.max(200, availablePageWidth - indent);
  const currentWidth = rebuilt.width;
  if (currentWidth <= 0) return table;

  const tooWide = currentWidth > available;
  const nearlyFullWidth = currentWidth >= available * 0.92 && currentWidth < available;
  if (!tooWide && !nearlyFullWidth) return table;

  const factor = available / currentWidth;
  return scaleDirectWidths(table, parseDirectRows(table), factor);
}

export async function normalizeDocxLayout(
  blob: Blob,
  margins: DocxContentMargins
): Promise<Blob> {
  const zip = await JSZip.loadAsync(blob);
  const documentFile = zip.file('word/document.xml');
  if (!documentFile) return blob;

  let xml = await documentFile.async('string');
  const before = xml;

  const pageWidthMatch = xml.match(/<w:pgSz\b[^>]*\bw:w="(\d+)"/);
  const pageWidth = pageWidthMatch ? Number(pageWidthMatch[1]) : 11900;
  const left = Math.round(pageWidth * clampRatio(margins.leftRatio));
  const right = Math.round(pageWidth * clampRatio(margins.rightRatio));
  const pageMargin = `<w:pgMar w:top="0" w:right="${right}" w:bottom="0" w:left="${left}" w:header="720" w:footer="720" w:gutter="0"/>`;

  xml = xml.replace(INLINE_SECTION_BREAK, (_match, nextParagraph: string, nextPPr?: string) => {
    const breakTag = nextPPr
      ? `${nextParagraph}${nextPPr}`
      : `${nextParagraph}<w:pPr>`;

    if (/<w:cols\b[^>]*>|<w:type w:val="nextColumn"\/>/.test(_match)) {
      return breakTag;
    }

    return nextPPr
      ? `${breakTag}<w:pageBreakBefore/>`
      : `${breakTag}<w:pageBreakBefore/></w:pPr>`;
  });

  xml = xml.replace(/<w:t\b([^>]*)>([\s\S]*?)<\/w:t>/g,
    (_match, attributes: string, text: string) =>
      `<w:t${attributes}>${normalizeUnicodeText(text)}<\/w:t>`
  );

  xml = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (paragraph) => {
    const text = paragraph.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)?.join('') ?? '';
    const hasContent = /<w:t\b[^>]*>[\s\S]*?[^\s<][\s\S]*?<\/w:t>|<w:drawing\b|<w:pict\b|<w:object\b|<w:br\b|<w:tab\b/.test(paragraph);
    if (text || hasContent) return paragraph;
    return paragraph
      .replace(/<w:before="\d+"/g, '<w:before="0"')
      .replace(/<w:after="\d+"/g, '<w:after="0"')
      .replace(/<w:spacing\b[^>]*\/>/g, '<w:spacing/>');
  });

  xml = xml.replace(/<w:pgMar\b[^>]*\/>/g, pageMargin);

  const contentWidth = Math.max(200, pageWidth - left - right);
  const tables = findTopLevelTables(xml);
  for (let index = tables.length - 1; index >= 0; index -= 1) {
    const { start, end } = tables[index];
    const normalizedTable = normalizeTable(xml.slice(start, end), left, contentWidth);
    xml = `${xml.slice(0, start)}${normalizedTable}${xml.slice(end)}`;
  }

  if (xml === before) return blob;

  zip.file('word/document.xml', xml);
  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });
}
