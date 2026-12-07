// src/app/services/month-readings.service.ts
import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';

/** Una lectura con avances en el mes consultado. */
export interface MonthReading {
  readingId: number;
  title: string;
  authors: string[];
  coverUrl: string;
  /** Páginas totales del libro. */
  totalPages: number;
  /** Páginas leídas durante el mes. */
  pagesRead: number;
  /** Días de lectura dentro del mes (base de la media). */
  activeDays: number;
  /** Media de páginas por día durante el mes. */
  averagePerDay: number;
  /** true si la lectura terminó en este mismo mes. */
  finishedInMonth: boolean;
}

export interface MonthReadingsOptions {
  /** false para invitados: se ignoran los avances de hoy (y posteriores). */
  includeToday: boolean;
}

interface ProgressRow {
  reading_id: number;
  record_date: string;
  pages_advanced: number;
}

interface ReadingRow {
  id: number;
  title: string;
  authors: string[] | null;
  pages: number | null;
  start_date: string | null;
  end_date: string | null;
  cover_url: string | null;
}

const MS_PER_DAY = 86_400_000;

/** yyyy-MM-dd → nº de día absoluto (días desde 1970, sin influencia de zonas horarias). */
function dayNumber(value: string): number {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

/** yyyy-MM-dd de hoy, en hora local (sin el desfase UTC de `toISOString()`). */
function todayString(): string {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Primer día del mes siguiente a `monthKey` (yyyy-MM), como yyyy-MM-dd. */
function nextMonthStart(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

@Injectable({ providedIn: 'root' })
export class MonthReadingsService {
  private readonly supabase = inject(SupabaseService).client;

  /**
   * Lecturas con páginas avanzadas en el mes `monthKey` (yyyy-MM), de más a menos páginas leídas
   * ese mes; a igualdad, por título.
   */
  async getMonthReadings(monthKey: string, options: MonthReadingsOptions): Promise<MonthReading[]> {
    const firstDay = `${monthKey}-01`;
    const nextFirstDay = nextMonthStart(monthKey);

    const { data, error } = await this.supabase
      .from('reading_progress')
      .select('reading_id, record_date, pages_advanced')
      .gte('record_date', firstDay)
      .lt('record_date', nextFirstDay);
    if (error) throw error;

    const today = todayString();
    const byReading = new Map<number, { pages: number; first: string; last: string }>();
    for (const row of (data ?? []) as ProgressRow[]) {
      const day = row.record_date.slice(0, 10);
      if (!options.includeToday && day >= today) continue;

      const entry = byReading.get(row.reading_id);
      if (entry) {
        entry.pages += row.pages_advanced;
        if (day < entry.first) entry.first = day;
        if (day > entry.last) entry.last = day;
      } else {
        byReading.set(row.reading_id, { pages: row.pages_advanced, first: day, last: day });
      }
    }

    const readingIds = [...byReading.entries()]
      .filter(([, entry]) => entry.pages > 0)
      .map(([id]) => id);
    if (readingIds.length === 0) return [];

    const { data: readings, error: readingsError } = await this.supabase
      .from('yearly_readings')
      .select('id, title, authors, pages, start_date, end_date, cover_url')
      .in('id', readingIds);
    if (readingsError) throw readingsError;

    const monthStart = dayNumber(firstDay);
    // Último día contable: fin de mes, sin pasar de hoy (ni de ayer para invitados).
    const lastCountable = Math.min(
      dayNumber(nextFirstDay) - 1,
      dayNumber(today) - (options.includeToday ? 0 : 1),
    );

    const result: MonthReading[] = [];
    for (const row of (readings ?? []) as ReadingRow[]) {
      const entry = byReading.get(row.id);
      if (!entry) continue;

      const first = dayNumber(entry.first);
      const last = dayNumber(entry.last);
      const start = row.start_date ? Math.min(dayNumber(row.start_date), first) : first;
      const end = row.end_date ? Math.max(dayNumber(row.end_date), last) : lastCountable;

      const rangeStart = Math.max(start, monthStart);
      const rangeEnd = Math.min(end, lastCountable);
      const activeDays = Math.max(1, rangeEnd - rangeStart + 1);

      result.push({
        readingId: row.id,
        title: row.title,
        authors: row.authors ?? [],
        coverUrl: row.cover_url ?? '',
        totalPages: row.pages ?? 0,
        pagesRead: entry.pages,
        activeDays,
        averagePerDay: entry.pages / activeDays,
        finishedInMonth: !!row.end_date && row.end_date.slice(0, 7) === monthKey,
      });
    }

    return result.sort((a, b) => b.pagesRead - a.pagesRead || a.title.localeCompare(b.title, 'es'));
  }
}
