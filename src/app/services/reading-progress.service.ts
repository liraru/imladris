import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { ReadingProgressRow } from '../shared/models/supabase.types';
import { ReadingProgress } from '@shared/models';

function toReadingProgress(row: ReadingProgressRow): ReadingProgress {
  return {
    id: row.id,
    readingId: row.reading_id,
    recordDate: row.record_date,
    page: row.page,
    percentage: row.percentage,
    pagesAdvanced: row.pages_advanced,
  };
}

/** yyyy-MM-dd de hoy, en hora local (sin el desfase UTC de `toISOString()`). */
function todayString(): string {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface ReadingProgressInput {
  readingId: number;
  recordDate: string;
  /** Solo uno de los dos debe llegar informado: el otro se calcula a partir de `totalPages`. */
  page?: number;
  percentage?: number;
}

/** Opciones de `getLatestPercentages`. */
export interface LatestPercentagesOptions {
  /**
   * Ignora los avances registrados hoy: el porcentaje es el del último registro anterior a hoy.
   * Lo usan los invitados, que no ven los valores del día actual.
   */
  excludeToday?: boolean;
}

/** Páginas leídas en una fecha concreta en una obra (lectura) determinada. */
export interface ReadingPagesOnDate {
  readingId: number;
  title: string;
  pages: number;
}

@Injectable({ providedIn: 'root' })
export class ReadingProgressService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly table = 'reading_progress';

  /**
   * Señal que se incrementa tras cada alta/edición/borrado de un avance, desde
   * cualquier punto de la app (Home, Lecturas anuales, histórico). El mapa de calor
   * de la home la observa para recargarse automáticamente sin acoplarse a quién hizo
   * el cambio.
   */
  readonly progressChanged = signal(0);

  async getByReadingId(readingId: number): Promise<ReadingProgress[]> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('*')
      .eq('reading_id', readingId)
      .order('record_date', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((row) => toReadingProgress(row as ReadingProgressRow));
  }

  /**
   * Último porcentaje registrado para cada una de las lecturas indicadas (fila con
   * `record_date` más reciente y, a igualdad de fecha, `id` más alto). Se resuelve con
   * una única consulta en vez de N, ya que Supabase no da "último por grupo" sin una
   * función RPC dedicada; a esta escala de datos el filtrado en cliente es suficiente.
   *
   * Con `excludeToday` se descartan los registros de hoy (y posteriores), de modo que una lectura
   * sin avances anteriores a hoy no aparece en el resultado (equivale a 0 %).
   */
  async getLatestPercentages(
    readingIds: number[],
    options: LatestPercentagesOptions = {},
  ): Promise<Record<number, number>> {
    if (readingIds.length === 0) return {};

    let query = this.supabase.from(this.table).select('*').in('reading_id', readingIds);
    if (options.excludeToday) query = query.lt('record_date', todayString());

    const { data, error } = await query
      .order('record_date', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;

    const result: Record<number, number> = {};
    for (const row of (data ?? []) as ReadingProgressRow[]) {
      result[row.reading_id] = row.percentage;
    }
    return result;
  }

  /**
   * Páginas leídas dentro de un año natural para cada una de las lecturas indicadas: suma de los
   * `pages_advanced` de sus avances con `record_date` entre el 1 de enero y el 31 de diciembre de
   * ese año. Una única consulta para todas. Las lecturas sin avances ese año no aparecen en el
   * resultado (equivale a 0).
   *
   * Con `excludeToday` se descartan los avances de hoy (y posteriores), como hacen los invitados.
   */
  async getPagesAdvancedInYearByReading(
    readingIds: number[],
    year: number,
    options: LatestPercentagesOptions = {},
  ): Promise<Record<number, number>> {
    if (readingIds.length === 0) return {};

    let query = this.supabase
      .from(this.table)
      .select('reading_id, pages_advanced')
      .in('reading_id', readingIds)
      .gte('record_date', `${year}-01-01`)
      .lt('record_date', `${year + 1}-01-01`);
    if (options.excludeToday) query = query.lt('record_date', todayString());

    const { data, error } = await query;
    if (error) throw error;

    const result: Record<number, number> = {};
    for (const row of (data ?? []) as { reading_id: number; pages_advanced: number }[]) {
      result[row.reading_id] = (result[row.reading_id] ?? 0) + row.pages_advanced;
    }
    return result;
  }

  /**
   * Páginas leídas en una fecha concreta (yyyy-MM-dd) para cada una de las lecturas
   * indicadas: suma de los `pages_advanced` de ese día. Una única consulta para todas.
   * Las lecturas sin avances ese día no aparecen en el resultado (equivale a 0).
   */
  async getPagesOnDateByReading(
    readingIds: number[],
    date: string,
  ): Promise<Record<number, number>> {
    if (readingIds.length === 0) return {};
    const { data, error } = await this.supabase
      .from(this.table)
      .select('reading_id, pages_advanced')
      .in('reading_id', readingIds)
      .eq('record_date', date);
    if (error) throw error;

    const result: Record<number, number> = {};
    for (const row of (data ?? []) as { reading_id: number; pages_advanced: number }[]) {
      result[row.reading_id] = (result[row.reading_id] ?? 0) + row.pages_advanced;
    }
    return result;
  }

  /**
   * Obras leídas en una fecha concreta (yyyy-MM-dd) con las páginas de cada una: suma de los
   * `pages_advanced` de ese día por lectura (en curso o ya finalizada), más su título. De más a
   * menos páginas; a igualdad, por título. Las obras sin páginas ese día no aparecen.
   */
  async getReadingsOnDate(date: string): Promise<ReadingPagesOnDate[]> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('reading_id, pages_advanced')
      .eq('record_date', date);
    if (error) throw error;

    const pagesByReading = new Map<number, number>();
    for (const row of (data ?? []) as { reading_id: number; pages_advanced: number }[]) {
      pagesByReading.set(
        row.reading_id,
        (pagesByReading.get(row.reading_id) ?? 0) + row.pages_advanced,
      );
    }

    const readingIds = [...pagesByReading.keys()];
    if (readingIds.length === 0) return [];

    const { data: readings, error: readingsError } = await this.supabase
      .from('yearly_readings')
      .select('id, title')
      .in('id', readingIds);
    if (readingsError) throw readingsError;

    const result: ReadingPagesOnDate[] = [];
    for (const reading of (readings ?? []) as { id: number; title: string }[]) {
      const pages = pagesByReading.get(reading.id) ?? 0;
      if (pages !== 0) result.push({ readingId: reading.id, title: reading.title, pages });
    }
    return result.sort((a, b) => b.pages - a.pages || a.title.localeCompare(b.title, 'es'));
  }

  /** Suma de páginas avanzadas por día (todas las lecturas), para el mapa de calor de la home. */
  async getPagesByDay(fromDate: string): Promise<Record<string, number>> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('record_date, pages_advanced')
      .gte('record_date', fromDate);
    if (error) throw error;

    const result: Record<string, number> = {};
    for (const row of (data ?? []) as { record_date: string; pages_advanced: number }[]) {
      result[row.record_date] = (result[row.record_date] ?? 0) + row.pages_advanced;
    }
    return result;
  }

  async create(totalPages: number, input: ReadingProgressInput): Promise<ReadingProgress> {
    const { page, percentage } = this._resolvePageAndPercentage(totalPages, input);
    const { data, error } = await this.supabase
      .from(this.table)
      .insert({
        reading_id: input.readingId,
        record_date: input.recordDate,
        page,
        percentage,
        pages_advanced: 0, // se recalcula justo después junto al resto de la cadena
      })
      .select('*')
      .single();
    if (error) throw error;

    await this._recalculateChain(input.readingId);
    const created = (await this._getById((data as ReadingProgressRow).id))!;
    this.progressChanged.update((n) => n + 1);
    return created;
  }

  async update(
    id: number,
    totalPages: number,
    input: ReadingProgressInput,
  ): Promise<ReadingProgress> {
    const { page, percentage } = this._resolvePageAndPercentage(totalPages, input);
    const { error } = await this.supabase
      .from(this.table)
      .update({ record_date: input.recordDate, page, percentage })
      .eq('id', id);
    if (error) throw error;

    await this._recalculateChain(input.readingId);
    const updated = (await this._getById(id))!;
    this.progressChanged.update((n) => n + 1);
    return updated;
  }

  async remove(id: number): Promise<void> {
    const existing = await this._getById(id);
    if (!existing) return;
    const { error } = await this.supabase.from(this.table).delete().eq('id', id);
    if (error) throw error;
    await this._recalculateChain(existing.readingId);
    this.progressChanged.update((n) => n + 1);
  }

  private _resolvePageAndPercentage(
    totalPages: number,
    input: ReadingProgressInput,
  ): { page: number; percentage: number } {
    if (input.page != null) {
      const page = input.page;
      const percentage = totalPages > 0 ? Math.round((page / totalPages) * 10000) / 100 : 0;
      return { page, percentage };
    }
    if (input.percentage != null) {
      const percentage = input.percentage;
      const page = Math.round((percentage / 100) * totalPages);
      return { page, percentage };
    }
    throw new Error('Debe indicarse página o porcentaje.');
  }

  private async _recalculateChain(readingId: number): Promise<void> {
    const records = await this.getByReadingId(readingId);
    const updates: Promise<void>[] = [];
    let previousPage = 0;

    for (const record of records) {
      const pagesAdvanced = record.page - previousPage;

      if (pagesAdvanced !== record.pagesAdvanced) {
        updates.push(
          (async () => {
            const { error } = await this.supabase
              .from(this.table)
              .update({ pages_advanced: pagesAdvanced })
              .eq('id', record.id);

            if (error) throw error;
          })(),
        );
      }

      previousPage = record.page;
    }

    await Promise.all(updates);
  }

  private async _getById(id: number): Promise<ReadingProgress | null> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data ? toReadingProgress(data as ReadingProgressRow) : null;
  }
}
