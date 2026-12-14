import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { YearlyReadingRow } from '../shared/models/supabase.types';
import { YearlyReading, YearlyReadingLibraryType } from '@shared/models';

function toYearlyReading(row: YearlyReadingRow): YearlyReading {
  return {
    id: row.id,
    year: row.year,
    title: row.title,
    authors: row.authors ?? [],
    pages: row.pages,
    startDate: row.start_date,
    endDate: row.end_date,
    coverUrl: row.cover_url ?? '',
    libraryType: row.library_type ?? null,
    libraryId: row.library_id ?? null,
    totalPosition: row.total_position ?? null,
  };
}

/**
 * Datos para crear/editar una lectura. El enlace con la biblioteca es opcional:
 * `libraryType` y `libraryId` deben informarse siempre juntos (restricción de la tabla).
 * La posición total (Kindle) también es opcional: `null` la vacía, `undefined` la deja como está.
 */
export type YearlyReadingInput = Omit<
  YearlyReading,
  'id' | 'libraryType' | 'libraryId' | 'totalPosition'
> & {
  libraryType?: YearlyReadingLibraryType | null;
  libraryId?: number | null;
  totalPosition?: number | null;
};

function toRow(input: Partial<YearlyReadingInput>) {
  const row: Record<string, unknown> = {};
  if (input.year !== undefined) row['year'] = input.year;
  if (input.title !== undefined) row['title'] = input.title;
  if (input.authors !== undefined) row['authors'] = input.authors;
  if (input.pages !== undefined) row['pages'] = input.pages;
  if (input.startDate !== undefined) row['start_date'] = input.startDate;
  if (input.endDate !== undefined) row['end_date'] = input.endDate;
  if (input.coverUrl !== undefined) row['cover_url'] = input.coverUrl || null;
  if (input.libraryType !== undefined) row['library_type'] = input.libraryType;
  if (input.libraryId !== undefined) row['library_id'] = input.libraryId;
  if (input.totalPosition !== undefined) row['total_position'] = input.totalPosition;
  return row;
}

@Injectable({ providedIn: 'root' })
export class YearlyReadingService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly table = 'yearly_readings';

  /**
   * Orden base: primero por fecha de fin (las que no la tienen, es decir "en lectura",
   * quedan al final); a igualdad de fecha de fin, por id. Es el orden de la página
   * de Lecturas anuales.
   */
  async getAll(): Promise<YearlyReading[]> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('*')
      .order('end_date', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((row) => toYearlyReading(row as YearlyReadingRow));
  }

  async getByYear(year: number): Promise<YearlyReading[]> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('*')
      .eq('year', year)
      .order('end_date', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((row) => toYearlyReading(row as YearlyReadingRow));
  }

  /**
   * Lecturas que se ven en un año de la página de Lecturas anuales: las del propio año más las
   * lecturas de años anteriores que todavía no tienen fecha de fin (se "arrastran" mientras
   * siguen en curso). El arrastre llega como máximo hasta el año actual. Mismo orden base que
   * `getAll`.
   */
  async getByYearIncludingOngoing(year: number): Promise<YearlyReading[]> {
    const currentYear = new Date().getFullYear();
    const base = this.supabase.from(this.table).select('*');
    const filtered =
      year <= currentYear
        ? base.or(`year.eq.${year},and(end_date.is.null,year.lt.${year})`)
        : base.eq('year', year);

    const { data, error } = await filtered
      .order('end_date', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((row) => toYearlyReading(row as YearlyReadingRow));
  }

  /**
   * Las últimas `limit` lecturas finalizadas (con fecha de fin), en cualquier año,
   * en orden inverso al de Lecturas anuales: más reciente primero.
   */
  async getRecent(limit: number): Promise<YearlyReading[]> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('*')
      .not('end_date', 'is', null)
      .order('end_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map((row) => toYearlyReading(row as YearlyReadingRow));
  }

  /** Lecturas todavía en curso (sin fecha de fin), más recientes primero. */
  async getInProgress(limit?: number): Promise<YearlyReading[]> {
    const query = this.supabase
      .from(this.table)
      .select('*')
      .is('end_date', null)
      .order('id', { ascending: false });

    const { data, error } = await (limit !== undefined ? query.limit(limit) : query);
    if (error) throw error;
    return (data ?? []).map((row) => toYearlyReading(row as YearlyReadingRow));
  }

  async getById(id: number): Promise<YearlyReading | null> {
    const { data, error } = await this.supabase
      .from(this.table)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data ? toYearlyReading(data as YearlyReadingRow) : null;
  }

  async create(input: YearlyReadingInput): Promise<YearlyReading> {
    const { data, error } = await this.supabase
      .from(this.table)
      .insert(toRow(input))
      .select('*')
      .single();
    if (error) throw error;
    return toYearlyReading(data as YearlyReadingRow);
  }

  async update(id: number, input: Partial<YearlyReadingInput>): Promise<YearlyReading> {
    const { data, error } = await this.supabase
      .from(this.table)
      .update(toRow(input))
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return toYearlyReading(data as YearlyReadingRow);
  }

  async remove(id: number): Promise<void> {
    const { error } = await this.supabase.from(this.table).delete().eq('id', id);
    if (error) throw error;
  }
}
