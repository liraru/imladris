import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { YearlyReading } from '@shared/models';
import { BookService } from '../../../../services/book.service';
import { FanficService } from '../../../../services/fanfic.service';
import {
  LibraryLink,
  LibraryLookupService,
  toLibraryLink,
} from '../../../../services/library-lookup.service';
import { MangaVolumeService } from '../../../../services/manga-volume.service';
import { YearlyReadingService } from '../../../../services/yearly-reading.service';
import { dateRangeValidator } from '../../../../shared/validators/date-range.validator';
import { confirmDiscardChanges } from '../../../../shared/utils/confirm-discard.util';
import { compareLibrarySuggestions } from '../../../../shared/utils/library-suggestion-sort.util';
import { isRead } from '../../../../shared/utils/reading-status.util';

export interface YearlyReadingsFormModalData {
  year: number;
  reading?: YearlyReading;
}

interface LibrarySuggestion {
  title: string;
  authors: string[];
  coverUrl?: string;
  /**
   * Solo disponible en sugerencias provenientes de fanfics: libros y tomos de manga no
   * llevan un número de páginas propio en su ficha, así que para ellos queda `undefined`.
   */
  pages?: number;
  /** Registro de la biblioteca del que procede la sugerencia. */
  link: LibraryLink;
  /** Si el elemento de la biblioteca ya se ha leído (finalizado o leído al menos una vez). */
  read: boolean;
  /** Nombre de la serie; si no tiene serie, su propio título (solo para ordenar). */
  seriesKey: string;
  /** Número de volumen dentro de la serie; null si no lo tiene (solo para ordenar). */
  volume: number | null;
}

@Component({
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatDatepickerModule,
    MatProgressSpinnerModule,
  ],
  selector: 'app-yearly-readings-form-modal',
  styleUrl: './yearly-readings-form-modal.css',
  templateUrl: './yearly-readings-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class YearlyReadingsFormModal implements OnInit {
  private readonly _fb = inject(FormBuilder);
  private readonly _dialogRef = inject(MatDialogRef<YearlyReadingsFormModal>);
  private readonly _service = inject(YearlyReadingService);
  private readonly _bookService = inject(BookService);
  private readonly _mangaVolumeService = inject(MangaVolumeService);
  private readonly _fanficService = inject(FanficService);
  private readonly _libraryLookup = inject(LibraryLookupService);
  private readonly _dialog = inject(MatDialog);
  protected readonly data = inject<YearlyReadingsFormModalData>(MAT_DIALOG_DATA);

  protected readonly isEdit = !!this.data.reading;
  protected readonly saving = signal(false);

  protected readonly librarySearchControl = new FormControl<string>('', { nonNullable: true });
  private readonly _librarySuggestions = signal<LibrarySuggestion[]>([]);
  protected readonly filteredLibrarySuggestions = signal<LibrarySuggestion[]>([]);

  /** Registro de la biblioteca enlazado a esta lectura (el que ya tenía o el de la sugerencia elegida). */
  private _link: LibraryLink | null = null;
  /** Título con el que se estableció el enlace: si el usuario lo cambia a mano, el enlace deja de valer. */
  private _linkedTitle = '';

  protected readonly form = this._fb.nonNullable.group(
    {
      title: ['', Validators.required],
      authors: ['', Validators.required],
      pages: [0, [Validators.required, Validators.min(1)]],
      startDate: [null as Date | null, Validators.required],
      endDate: [null as Date | null],
      coverUrl: [''],
    },
    { validators: dateRangeValidator('startDate', 'endDate') },
  );

  constructor() {
    this.librarySearchControl.valueChanges.subscribe((term) => {
      this.filteredLibrarySuggestions.set(this._filterSuggestions(term));
    });

    this.form.controls.title.valueChanges.subscribe((title) => {
      if (this._link && title.trim() !== this._linkedTitle) this._link = null;
    });
  }

  async ngOnInit(): Promise<void> {
    const reading = this.data.reading;
    if (reading) {
      this._link = toLibraryLink(reading);
      this._linkedTitle = reading.title.trim();
      this.form.patchValue({
        title: reading.title,
        authors: reading.authors.join(', '),
        pages: reading.pages,
        startDate: new Date(`${reading.startDate}T00:00:00`),
        endDate: reading.endDate ? new Date(`${reading.endDate}T00:00:00`) : null,
        coverUrl: reading.coverUrl,
      });
    }
    await this.loadLibrarySuggestions();
  }

  protected onLibraryOptionSelected(event: MatAutocompleteSelectedEvent): void {
    const suggestion = event.option.value as LibrarySuggestion;
    this.form.patchValue({
      title: suggestion.title,
      authors: suggestion.authors.join(', '),
      coverUrl: suggestion.coverUrl ?? '',
      ...(suggestion.pages != null ? { pages: suggestion.pages } : {}),
    });
    // Después del patchValue: este cambia el título y habría descartado el enlace.
    this._link = suggestion.link;
    this._linkedTitle = suggestion.title.trim();
    this.librarySearchControl.setValue('', { emitEvent: false });
    this.filteredLibrarySuggestions.set(this._librarySuggestions());
  }

  protected async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    const input = {
      year: this.data.year,
      title: raw.title.trim(),
      authors: raw.authors
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean),
      pages: raw.pages,
      startDate: this._toDateString(raw.startDate)!,
      endDate: this._toDateString(raw.endDate),
      coverUrl: raw.coverUrl?.trim() ?? '',
    };

    this.saving.set(true);
    try {
      const reading = this.data.reading;

      // Antes de guardar: localiza el registro de la biblioteca (por enlace o por título y autor)
      // y pregunta lo que corresponda. Si el usuario cancela, no se guarda nada.
      const libraryPlan = await this._libraryLookup.prepareLibrarySync(
        {
          title: input.title,
          authors: input.authors,
          startDate: input.startDate,
          endDate: input.endDate,
          link: this._link,
        },
        reading ? { startDate: reading.startDate, endDate: reading.endDate } : null,
      );
      if (!libraryPlan) return;

      const payload = {
        ...input,
        libraryType: libraryPlan.link?.type ?? null,
        libraryId: libraryPlan.link?.id ?? null,
      };

      if (reading) {
        await this._service.update(reading.id, payload);
      } else {
        await this._service.create(payload);
      }
      await libraryPlan.apply();
      this._dialogRef.close(true);
    } finally {
      this.saving.set(false);
    }
  }

  protected async cancel(): Promise<void> {
    if (await confirmDiscardChanges(this._dialog, this.form)) {
      this._dialogRef.close(false);
    }
  }

  private async loadLibrarySuggestions(): Promise<void> {
    const [books, volumes, fanfics] = await Promise.all([
      this._bookService.getAll(),
      this._mangaVolumeService.getAll(),
      this._fanficService.getAll(),
    ]);

    const fromBooks: LibrarySuggestion[] = books.map((b) => ({
      title: b.title,
      authors: b.authors.map((a) => a.name),
      coverUrl: b.coverImageUrl,
      link: { type: 'book', id: b.id },
      read: isRead(b),
      seriesKey: b.serie?.title ?? b.title,
      volume: b.serie ? (b.serieVolume ?? null) : null,
    }));

    const fromVolumes: LibrarySuggestion[] = volumes.map((v) => ({
      title: `${v.title} ${!!v.volumeNumber ? `Vol. ${v.volumeNumber}` : v.notes}`,
      authors: v.authors.map((a) => a.name),
      coverUrl: v.coverImageUrl,
      link: { type: 'manga', id: v.id },
      read: isRead(v),
      seriesKey: v.title,
      volume: v.volumeNumber ?? null,
    }));

    const fromFanfics: LibrarySuggestion[] = fanfics.map((f) => ({
      title: f.title,
      authors: f.authors.map((a) => a),
      coverUrl: f.coverUrl,
      pages: f.pages,
      link: { type: 'fanfic', id: f.id },
      read: isRead(f),
      seriesKey: f.title,
      volume: null,
    }));

    // Orden: serie > número de volumen > título (sin serie, por título).
    const all = [...fromBooks, ...fromVolumes, ...fromFanfics].sort(compareLibrarySuggestions);
    this._librarySuggestions.set(all);
    this.filteredLibrarySuggestions.set(all);
  }

  private _filterSuggestions(term: string): LibrarySuggestion[] {
    const q = (term ?? '').trim().toLowerCase();
    const all = this._librarySuggestions();
    if (!q) return all;
    return all.filter((s) => s.title.toLowerCase().includes(q));
  }

  private _toDateString(date: Date | null): string | null {
    if (!date) return null;
    const d = new Date(date);
    const offset = d.getTimezoneOffset();
    const local = new Date(d.getTime() - offset * 60_000);
    return local.toISOString().slice(0, 10);
  }
}
