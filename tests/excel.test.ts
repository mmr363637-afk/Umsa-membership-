import { describe, expect, it } from 'vitest';
import XlsxPopulate from 'xlsx-populate/browser/xlsx-populate-no-encryption.min.js';
import Papa from 'papaparse';

describe('group import formats', () => {
  it('writes and reads an XLSX template with Persian headers', async () => {
    const workbook = await XlsxPopulate.fromBlankAsync();
    workbook.sheet(0).cell('A1').value([['نام', 'نام خانوادگی']]);
    workbook.sheet(0).cell('A2').value([['مهدی', 'محمد رحیمی']]);
    const output = await workbook.outputAsync();
    const buffer = output instanceof Blob ? await output.arrayBuffer() : output as ArrayBuffer;
    const read = await XlsxPopulate.fromDataAsync(buffer);
    expect(read.sheet(0).usedRange().value()).toEqual([
      ['نام', 'نام خانوادگی'],
      ['مهدی', 'محمد رحیمی'],
    ]);
  });

  it('parses CSV with Persian headers', () => {
    const result = Papa.parse<Record<string, string>>('نام,شماره عضویت\nمهدی,UMSA-001', {
      header: true,
      skipEmptyLines: true,
    });
    expect(result.data[0]).toEqual({ 'نام': 'مهدی', 'شماره عضویت': 'UMSA-001' });
  });
});
