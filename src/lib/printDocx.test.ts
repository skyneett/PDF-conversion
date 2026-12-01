import { describe, expect, it } from 'vitest';
import type { RenderedDocx } from './docxToHtml';
import { buildPrintDocument } from './printDocx';

const RENDERED: RenderedDocx = {
  css: '.docx { color: red; }',
  pages: [],
  printHtml: '<section class="docx" data-page="1"><p>Hola</p></section>',
  pageSize: 'legal',
  fonts: ['Arial']
};

describe('buildPrintDocument', () => {
  it('incluye el tamaño de página y el contenido imprimible', () => {
    const html = buildPrintDocument(RENDERED);

    expect(html).toContain('@page { size: 612pt 1008pt; margin: 0; }');
    expect(html).toContain('section.docx { break-after: page;');
    expect(html).toContain(RENDERED.css);
    expect(html).toContain(RENDERED.printHtml);
  });

  it('cambia el tamaño de página según el documento', () => {
    const html = buildPrintDocument({ ...RENDERED, pageSize: 'a4' });

    expect(html).toContain('@page { size: 595.28pt 841.89pt; margin: 0; }');
  });
});
