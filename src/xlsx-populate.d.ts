declare module 'xlsx-populate/browser/xlsx-populate-no-encryption.min.js' {
  interface Cell {
    value(): unknown;
    value(value: unknown): Cell;
  }
  interface Range {
    value(): unknown[][];
  }
  interface Sheet {
    cell(address: string): Cell;
    usedRange(): Range;
  }
  interface Workbook {
    sheet(index: number | string): Sheet;
    outputAsync(type?: string): Promise<Blob | ArrayBuffer | Uint8Array>;
  }
  const XlsxPopulate: {
    fromBlankAsync(): Promise<Workbook>;
    fromDataAsync(data: ArrayBuffer | Blob): Promise<Workbook>;
  };
  export default XlsxPopulate;
}
