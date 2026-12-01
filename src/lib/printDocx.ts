import type { RenderedDocx } from './docxToHtml';
import type { WordPageSize } from '../types';

const PAGE_SIZES: Record<WordPageSize, { width: number; height: number }> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
  legal: { width: 612, height: 1008 },
  a3: { width: 841.89, height: 1190.55 },
  a5: { width: 419.53, height: 595.28 }
};

export function buildPrintDocument(rendered: RenderedDocx): string {
  const size = PAGE_SIZES[rendered.pageSize];

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Paperwave</title>
<style>
${rendered.css}
@page { size: ${size.width}pt ${size.height}pt; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
section.docx { break-after: page; page-break-after: always; }
section.docx:last-child { break-after: auto; page-break-after: auto; }
</style>
</head>
<body>${rendered.printHtml}</body>
</html>`;
}

export function printDocx(rendered: RenderedDocx): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText =
    'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
  document.body.append(frame);

  const frameDocument = frame.contentDocument;
  const frameWindow = frame.contentWindow;
  if (!frameDocument || !frameWindow) {
    frame.remove();
    return;
  }

  const cleanup = () => frame.remove();

  frameDocument.open();
  frameDocument.write(buildPrintDocument(rendered));
  frameDocument.close();

  const run = () => {
    try {
      frameWindow.focus();
      frameWindow.print();
    } catch {
      cleanup();
      return;
    }

    window.setTimeout(cleanup, 1500);
  };

  if (frameDocument.fonts?.ready) {
    void frameDocument.fonts.ready.then(run).catch(run);
  } else {
    window.setTimeout(run, 100);
  }
}
