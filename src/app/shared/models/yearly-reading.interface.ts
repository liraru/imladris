/**
 * Tabla de la biblioteca a la que apunta `libraryId`:
 * `book` → `books`, `manga` → `manga_volumes`, `fanfic` → `fanfics`.
 */
export type YearlyReadingLibraryType = 'book' | 'manga' | 'fanfic';

export interface YearlyReading {
  id: number;
  year: number;
  title: string;
  authors: string[];
  pages: number;
  startDate: string; // yyyy-MM-dd
  endDate: string | null; // yyyy-MM-dd — null = todavía en lectura
  coverUrl: string;
  /** Registro de la biblioteca asociado (tabla + id); null = sin enlazar. */
  libraryType: YearlyReadingLibraryType | null;
  libraryId: number | null;
  /**
   * Posición total (Kindle) propia de esta lectura, usada por la calculadora de la modal
   * de avance para convertir posición → página; null = sin definir.
   */
  totalPosition: number | null;
}
