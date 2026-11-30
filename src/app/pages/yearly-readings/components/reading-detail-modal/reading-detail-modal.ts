import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { YearlyReading } from '@shared/models';
import { AuthService } from '../../../../services/auth.service';
import {
  LibraryLink,
  LibraryLookupService,
  toLibraryLink,
} from '../../../../services/library-lookup.service';
import { ReadingProgressService } from '../../../../services/reading-progress.service';
import { YearlyReadingService } from '../../../../services/yearly-reading.service';
import { ReadingDailyChart } from '../../../../shared/components/reading-daily-chart/reading-daily-chart';
import { ThousandsPipe } from '../../../../shared/pipes/thousands.pipe';
import {
  LibraryLinkPickerModal,
  LibraryLinkPickerModalData,
  LibraryLinkPickerModalResult,
} from '../library-link-picker-modal/library-link-picker-modal';

export interface ReadingDetailModalData {
  reading: YearlyReading;
  /**
   * Se invoca cuando, desde la ficha, cambia el enlace de la lectura con la biblioteca: quien
   * abre la modal debe recargar sus lecturas para no trabajar con el enlace antiguo.
   */
  linkChanged?: () => void;
}

export interface ReadingDetailModalResult {
  /** `true` si el usuario ha pulsado "Editar": el llamante debe abrir el formulario en modo edición. */
  edit: boolean;
}

/** Resumen de páginas por día de la lectura. */
interface ReadingDayStats {
  /** Páginas leídas ÷ días de la lectura (mismos días que las columnas del gráfico diario). */
  averagePerDay: number;
  /** Máximo de páginas leídas en un solo día. */
  maxPages: number;
  /** Día (yyyy-MM-dd) en que se alcanzó ese máximo; si hay empate, el primero. */
  maxDate: string;
}

const MS_PER_DAY = 86_400_000;

/** yyyy-MM-dd → Date a medianoche en hora local (evita el desfase de `new Date('yyyy-MM-dd')`, que es UTC). */
function parseDate(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

@Component({
  selector: 'app-reading-detail-modal',
  imports: [
    DatePipe,
    DecimalPipe,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    ReadingDailyChart,
    ThousandsPipe,
  ],
  templateUrl: './reading-detail-modal.html',
  styleUrl: './reading-detail-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingDetailModal implements OnInit {
  private readonly _dialogRef = inject(MatDialogRef<ReadingDetailModal, ReadingDetailModalResult>);
  private readonly _dialog = inject(MatDialog);
  private readonly _snackBar = inject(MatSnackBar);
  private readonly _progressSrv = inject(ReadingProgressService);
  private readonly _yearlyReadingSrv = inject(YearlyReadingService);
  private readonly _lookup = inject(LibraryLookupService);
  protected readonly data = inject<ReadingDetailModalData>(MAT_DIALOG_DATA);

  protected readonly authService = inject(AuthService);
  protected readonly reading = this.data.reading;

  /** null mientras carga o si la lectura no tiene avances: la plantilla muestra "—" y reserva el sitio. */
  protected readonly stats = signal<ReadingDayStats | null>(null);

  /** Enlace actual con la biblioteca (arranca con el de la lectura y se actualiza al cambiarlo aquí). */
  private readonly _link = signal<LibraryLink | null>(toLibraryLink(this.data.reading));
  protected readonly hasLink = computed(() => this._link() !== null);

  /** Texto de la fila "Biblioteca": el elemento enlazado (con editorial, idioma…) o "Sin enlazar". */
  protected readonly linkText = signal('Sin enlazar');

  /** true mientras se guarda un cambio de enlace. */
  protected readonly linking = signal(false);

  ngOnInit(): void {
    void this._loadStats();
    void this._loadLinkText();
  }

  protected close(): void {
    this._dialogRef.close({ edit: false });
  }

  protected edit(): void {
    if (!this.authService.isAdmin()) return;
    this._dialogRef.close({ edit: true });
  }

  /** Abre el selector de la biblioteca para enlazar (o cambiar / quitar el enlace de) esta lectura. */
  protected async changeLink(): Promise<void> {
    if (!this.authService.isAdmin() || this.linking()) return;

    const ref = this._dialog.open<
      LibraryLinkPickerModal,
      LibraryLinkPickerModalData,
      LibraryLinkPickerModalResult
    >(LibraryLinkPickerModal, {
      width: '560px',
      maxWidth: '95vw',
      data: { reading: this.reading, currentLink: this._link() },
    });
    const result = await firstValueFrom(ref.afterClosed());
    if (!result) return;

    await this._saveLink(result.link);
  }

  private async _saveLink(link: LibraryLink | null): Promise<void> {
    this.linking.set(true);
    try {
      await this._yearlyReadingSrv.update(this.reading.id, {
        libraryType: link?.type ?? null,
        libraryId: link?.id ?? null,
      });
      this._link.set(link);
      this.data.linkChanged?.();
      await this._loadLinkText();
      this._snackBar.open(link ? 'Enlace actualizado.' : 'Enlace eliminado.', 'Cerrar', {
        duration: 4000,
      });
    } catch (err) {
      console.error('Error guardando el enlace con la biblioteca', err);
      this._snackBar.open('No se pudo guardar el enlace con la biblioteca.', 'Cerrar', {
        duration: 6000,
      });
    } finally {
      this.linking.set(false);
    }
  }

  private async _loadLinkText(): Promise<void> {
    const link = this._link();
    if (!link) {
      this.linkText.set('Sin enlazar');
      return;
    }

    this.linkText.set('—');
    try {
      const option = await this._lookup.describeLink(link);
      this.linkText.set(
        option
          ? [option.title, option.kindLabel, ...option.details].join(' · ')
          : 'El registro enlazado ya no existe',
      );
    } catch (err) {
      console.error(err);
      this.linkText.set('No se pudo consultar el enlace');
    }
  }

  private async _loadStats(): Promise<void> {
    try {
      const records = await this._progressSrv.getByReadingId(this.reading.id);

      const pagesByDay: Record<string, number> = {};
      for (const record of records) {
        const date = record.recordDate.slice(0, 10);
        pagesByDay[date] = (pagesByDay[date] ?? 0) + record.pagesAdvanced;
      }

      const recordedDates = Object.keys(pagesByDay).sort();
      if (recordedDates.length === 0) return;

      // Mismo rango de días que el gráfico diario: desde el inicio (o el primer avance, si es
      // anterior) hasta hoy (lectura en curso) o hasta la fecha de fin (lectura finalizada).
      const startStr = this.reading.startDate?.slice(0, 10);
      const firstDate = startStr && startStr < recordedDates[0] ? startStr : recordedDates[0];

      let end: Date;
      if (this.reading.endDate) {
        const lastRecorded = recordedDates[recordedDates.length - 1];
        const endStr = this.reading.endDate.slice(0, 10);
        end = parseDate(endStr > lastRecorded ? endStr : lastRecorded);
      } else {
        end = new Date();
        end.setHours(0, 0, 0, 0);
      }

      const totalDays = Math.max(
        1,
        Math.round((end.getTime() - parseDate(firstDate).getTime()) / MS_PER_DAY) + 1,
      );

      let totalPages = 0;
      let maxPages = 0;
      let maxDate = '';
      for (const date of recordedDates) {
        const pages = pagesByDay[date];
        totalPages += pages;
        if (pages > maxPages) {
          maxPages = pages;
          maxDate = date;
        }
      }

      this.stats.set({ averagePerDay: totalPages / totalDays, maxPages, maxDate });
    } catch (err) {
      console.error(err);
    }
  }
}
