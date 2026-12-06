export interface Fuente {
  getCharacterSet(): number[];
  widthOfTextAtSize(texto: string, tamano: number): number;
}
interface Pagina {
  drawText(texto: string, opciones: {x: number; y: number; size: number; font: Fuente}): void;
}
interface Documento {
  embedFont(nombre: string): Promise<Fuente>;
  addPage(tamano: [number, number]): Pagina;
  save(): Promise<Uint8Array<ArrayBuffer>>;
  setTitle(titulo: string): void;
  setLanguage(idioma: string): void;
}
export const PDFDocument: { create(): Promise<Documento> };
