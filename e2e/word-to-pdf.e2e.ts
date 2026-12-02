import { expect, test } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeSyntheticDocx } from './fixtures/syntheticDocx';

let fixturePath = '';

test.beforeAll(async () => {
  const directory = join(process.cwd(), 'test-results', 'fixtures');
  await mkdir(directory, { recursive: true });
  fixturePath = join(directory, 'paperwave-simple.docx');
  await writeSyntheticDocx(fixturePath);
});

test('convierte un DOCX legal a un PDF válido y detecta sus fuentes', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/');

  await page.locator('.mode-switch').getByRole('button', { name: /Word a PDF/ }).click();
  await expect(page.getByRole('heading', { name: 'Word a PDF', exact: true })).toBeVisible();

  await page.locator('input[type="file"]').setInputFiles(fixturePath);
  await expect(page.locator('.font-box')).toContainText('Arial');
  await expect(page.locator('.font-box')).toContainText('Calibri');
  await expect(page.getByRole('button', { name: 'Máxima fidelidad' })).toBeVisible();

  const downloadPromise = page.waitForEvent('download', { timeout: 180_000 });
  await page.locator('[data-convert]').click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();

  const bytes = await readFile(downloadPath!);
  const pdf = bytes.toString('latin1');

  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf).toContain('%%EOF');
  expect(pdf).toMatch(
    /\/MediaBox\s*\[\s*0(?:\.0+)?\s+0(?:\.0+)?\s+612(?:\.0+)?\s+1008(?:\.0+)?\s*\]/
  );
  expect((pdf.match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(2);

  await expect(page.locator('.result-box')).toContainText('PDF listo');
  await expect(page.locator('.result-box')).toContainText('.pdf');
  expect(consoleErrors).toEqual([]);
});

test('recuerda si el sonido está silenciado', async ({ page }) => {
  await page.goto('/');

  const soundToggle = page.locator('[data-sound-toggle]');
  await expect(soundToggle).toHaveAttribute('aria-label', 'Silenciar sonidos');

  await soundToggle.click();
  await expect(soundToggle).toHaveAttribute('aria-label', 'Activar sonidos');

  await page.reload();
  await expect(page.locator('[data-sound-toggle]')).toHaveAttribute(
    'aria-label',
    'Activar sonidos'
  );

  await page.locator('[data-sound-toggle]').click();
  await expect(page.locator('[data-sound-toggle]')).toHaveAttribute(
    'aria-label',
    'Silenciar sonidos'
  );
});
