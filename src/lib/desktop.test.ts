import { describe, expect, it } from 'vitest';
import { basename, ensureExtension } from './desktop';

describe('desktop helpers', () => {
  it('adds the extension only when missing', () => {
    expect(ensureExtension('C:\\docs\\salida', 'pdf')).toBe('C:\\docs\\salida.pdf');
    expect(ensureExtension('C:\\docs\\salida.PDF', 'pdf')).toBe('C:\\docs\\salida.PDF');
    expect(ensureExtension('/tmp/carta.docx', 'docx')).toBe('/tmp/carta.docx');
  });

  it('extracts the file name from Windows and POSIX paths', () => {
    expect(basename('C:\\Users\\luis\\Documentos\\carta.pdf')).toBe('carta.pdf');
    expect(basename('/home/luis/carta.docx')).toBe('carta.docx');
    expect(basename('carta.pdf')).toBe('carta.pdf');
  });
});
