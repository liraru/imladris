// src/app/pages/home/components/month-readings-modal/month-readings-modal.ts
import {
  ChangeDetectionStrategy,
  Component,
  LOCALE_ID,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { formatNumber } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthService } from '../../../../services/auth.service';
import { MonthReadingsService } from '../../../../services/month-readings.service';

export interface MonthReadingsModalData {
  /** Mes consultado (yyyy-MM). */
  monthKey: string;
  /** Título del mes ya formateado (p. ej. "Noviembre 2026"). */
  title: string;
}

interface MonthReadingCard {
  id: number;
  title: string;
  authors: string;
  coverUrl: string;
  totalPagesText: string;
  pagesReadText: string;
  averageText: string;
  finishedInMonth: boolean;
}

/**
 * Libros leídos en un mes (clic en una barra de "Páginas por mes" de la home): galería de
 * portadas con las páginas de cada libro, las leídas ese mes y la media por día.
 */
@Component({
  selector: 'app-month-readings-modal',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './month-readings-modal.html',
  styleUrl: './month-readings-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonthReadingsModal implements OnInit {
  private readonly _dialogRef = inject(MatDialogRef<MonthReadingsModal>);
  private readonly _service = inject(MonthReadingsService);
  private readonly _authService = inject(AuthService);
  private readonly _locale = inject(LOCALE_ID);
  protected readonly data = inject<MonthReadingsModalData>(MAT_DIALOG_DATA);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly cards = signal<MonthReadingCard[]>([]);
  private readonly _totalPagesRead = signal(0);

  /** "3 libros · 1.250 págs. leídas" */
  protected readonly summary = computed(() => {
    const count = this.cards().length;
    return `${count} ${count === 1 ? 'libro' : 'libros'} · ${this._format(this._totalPagesRead())} págs. leídas`;
  });

  async ngOnInit(): Promise<void> {
    try {
      // Los invitados no ven las páginas de hoy, igual que en el resto de la home.
      const readings = await this._service.getMonthReadings(this.data.monthKey, {
        includeToday: this._authService.isAdmin(),
      });

      this._totalPagesRead.set(readings.reduce((sum, reading) => sum + reading.pagesRead, 0));
      this.cards.set(
        readings.map((reading) => ({
          id: reading.readingId,
          title: reading.title,
          authors: reading.authors.join(', ') || 'Autor desconocido',
          coverUrl: reading.coverUrl,
          totalPagesText: this._format(reading.totalPages),
          pagesReadText: this._format(reading.pagesRead),
          averageText: this._format(Math.round(reading.averagePerDay)),
          finishedInMonth: reading.finishedInMonth,
        })),
      );
    } catch (err) {
      console.error(err);
      this.error.set('No se pudieron cargar los libros de este mes.');
    } finally {
      this.loading.set(false);
    }
  }

  protected close(): void {
    this._dialogRef.close();
  }

  private _format(value: number): string {
    return formatNumber(value, this._locale, '1.0-0');
  }
}
