/** Datos de ordenación de un resultado del buscador de biblioteca. */
export interface LibrarySuggestionSortable {
  title: string;
  /** Nombre de la serie; si no tiene serie, su propio título. */
  seriesKey: string;
  /** Número de volumen dentro de la serie; null si no lo tiene. */
  volume: number | null;
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/**
 * Orden del buscador: serie (o título si no tiene serie) > número de volumen > título.
 * Los elementos sin número de volumen van al final de su serie.
 */
export function compareLibrarySuggestions(
  a: LibrarySuggestionSortable,
  b: LibrarySuggestionSortable,
): number {
  const bySeries = collator.compare(a.seriesKey, b.seriesKey);
  if (bySeries !== 0) return bySeries;

  if (a.volume !== b.volume) {
    if (a.volume === null) return 1;
    if (b.volume === null) return -1;
    return a.volume - b.volume;
  }

  return collator.compare(a.title, b.title);
}
