import { expect, test } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';

function buildManyPagesPdf(pageCount: number): Buffer {
  const objects: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  const kids: string[] = [];
  let nextId = 4;
  for (let index = 0; index < pageCount; index += 1) {
    const contentId = nextId;
    const pageId = nextId + 1;
    nextId += 2;
    const stream = `BT /F1 12 Tf 72 720 Td (Pagina ${index + 1}) Tj ET`;
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    kids.push(`${pageId} 0 R`);
  }
  objects[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  const maxId = objects.length - 1;
  pdf += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

test('PDF a Word: documento digital, PDF escaneado y límites', async ({ page }) => {
  test.setTimeout(420_000);

  const directory = join(process.cwd(), 'test-results', 'fixtures');
  await mkdir(directory, { recursive: true });

  await page.setContent('<html><body><h1>Preparando fixtures</h1></body></html>');
  const logoDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 90;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#0b1f33';
    context.fillRect(0, 0, 240, 90);
    context.fillStyle = '#22e3c3';
    context.fillRect(20, 25, 50, 40);
    context.fillStyle = '#f2f7ff';
    context.fillRect(90, 30, 130, 12);
    context.fillRect(90, 52, 90, 10);
    return canvas.toDataURL('image/png');
  });
  const scanDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 1100;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, 800, 1100);
    context.strokeStyle = '#222222';
    context.lineWidth = 4;
    for (let line = 0; line < 18; line += 1) {
      context.beginPath();
      context.moveTo(80, 120 + line * 45);
      context.lineTo(80 + 400 + ((line * 53) % 200), 120 + line * 45);
      context.stroke();
    }
    return canvas.toDataURL('image/png');
  });

  const digitalPath = join(directory, 'digital.pdf');
  await page.setContent(`<!doctype html><html><head><style>
    body { font-family: Arial, sans-serif; margin: 0; }
    .page { padding: 2cm; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    h1 { font-size: 24pt; color: #1f4e79; }
    p { font-size: 12pt; }
    table { border-collapse: collapse; width: 100%; }
    td, th { border: 1px solid #333; padding: 6px; }
  </style></head><body>
    <div class="page">
      <h1>Informe PDF Paperwave</h1>
      <p>Primera página con texto seleccionable para comprobar la conversión a Word.</p>
      <img src="${logoDataUrl}" width="200" />
      <table><tr><th>Concepto</th><th>Importe</th></tr><tr><td>Total</td><td>1234 EUR</td></tr></table>
    </div>
    <div class="page">
      <h1>Segunda página del informe</h1>
      <p>Contenido adicional en la segunda página para verificar que se conservan varias páginas.</p>
    </div>
  </body></html>`);
  await writeFile(digitalPath, await page.pdf({ format: 'A4', printBackground: true }));

  const scannedPath = join(directory, 'escaneado.pdf');
  await page.setContent(
    `<!doctype html><html><body style="margin:0"><img src="${scanDataUrl}" style="width:100%" /></body></html>`
  );
  await writeFile(scannedPath, await page.pdf({ format: 'A4' }));

  const manyPagesPath = join(directory, '101-paginas.pdf');
  await writeFile(manyPagesPath, buildManyPagesPdf(101));

  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/');
  await page.locator('.mode-switch').getByRole('button', { name: /PDF a Word/ }).click();

  // Límite de tamaño (20 MB): se rechaza sin cargar el motor.
  const oversized = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(20 * 1024 * 1024 + 1024)
  ]);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'demasiado-grande.pdf',
    mimeType: 'application/pdf',
    buffer: oversized
  });
  await expect(page.locator('.error-box')).toContainText('20 MB');
  await expect(page.locator('.error-code')).toHaveText('TOO_LARGE');

  // PDF digital de 2 páginas: produce un .docx con texto e imagen.
  await page.locator('input[type="file"]').setInputFiles(digitalPath);
  const downloadPromise = page.waitForEvent('download', { timeout: 300_000 });
  await page.locator('[data-convert]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.docx$/i);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();

  const zip = await JSZip.loadAsync(await readFile(downloadPath!));
  const documentXml = await zip.file('word/document.xml')?.async('string');
  expect(documentXml).toBeTruthy();
  expect(documentXml).toContain('Informe PDF Paperwave');
  expect(documentXml).toContain('Segunda página del informe');
  expect(documentXml).toContain('1234 EUR');
  const mediaFiles = Object.keys(zip.files).filter((name) => name.startsWith('word/media/'));
  expect(mediaFiles.length).toBeGreaterThan(0);
  await expect(page.locator('.result-box')).toContainText('Word listo');

  // PDF escaneado (solo imagen, sin texto seleccionable).
  await page.locator('input[type="file"]').setInputFiles(scannedPath);
  await page.locator('[data-convert]').click();
  await expect(page.locator('.error-box')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.error-code')).toHaveText('PDF_SCANNED');

  // Límite de 100 páginas.
  await page.locator('input[type="file"]').setInputFiles(manyPagesPath);
  await page.locator('[data-convert]').click();
  await expect(page.locator('.error-box')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.error-code')).toHaveText('PDF_TOO_MANY_PAGES');
  await expect(page.locator('.error-box')).toContainText('101');

  expect(consoleErrors).toEqual([]);
});
