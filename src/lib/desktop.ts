import { invoke, isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';

export function isDesktop(): boolean {
  return isTauri();
}

export function ensureExtension(path: string, extension: 'pdf' | 'docx'): string {
  const suffix = `.${extension}`;
  return path.toLowerCase().endsWith(suffix) ? path : `${path}${suffix}`;
}

export function basename(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() || path;
}

export async function chooseSavePath(
  defaultName: string,
  extension: 'pdf' | 'docx'
): Promise<string | null> {
  const path = await save({
    title: 'Guardar como',
    defaultPath: defaultName,
    filters: [
      {
        name: extension === 'pdf' ? 'Documento PDF' : 'Documento Word',
        extensions: [extension]
      }
    ]
  });

  if (!path) return null;
  return ensureExtension(path, extension);
}

function outputPathHeaders(outputPath: string): Record<string, string> {
  return { 'x-output-path': encodeURIComponent(outputPath) };
}

export interface PdfEngineInfo {
  engine: 'word' | 'libreoffice';
  label: string;
}

export async function detectPdfEngineDesktop(): Promise<PdfEngineInfo> {
  return invoke<PdfEngineInfo>('detect_pdf_engine');
}

export async function convertDocxToPdfDesktop(file: File): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await invoke<ArrayBuffer>('convert_docx_bytes_to_pdf', bytes);
  return new Uint8Array(result);
}

export async function saveBytesDesktop(bytes: Uint8Array, outputPath: string): Promise<void> {
  await invoke('save_file_bytes', bytes, { headers: outputPathHeaders(outputPath) });
}
