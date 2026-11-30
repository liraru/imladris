import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { YearlyReading } from '@shared/models';
import {
  LibraryLink,
  LibraryLinkOption,
  LibraryLookupService,
  normalizeSearchText,
} from '../../../../services/library-lookup.service';

export interface LibraryLinkPickerModalData {
  reading: Pick<YearlyReading, 'title' | 'authors'>;
  /** Enlace actual de la lectura (null si no tiene). */
  currentLink: LibraryLink | null;
}

/** `link: null` = quitar el enlace. Si el usuario cancela, la modal se cierra sin resultado. */
export interface LibraryLinkPickerModalResult {
  link: LibraryLink | null;
}

/** Máximo de resultados pintados a la vez (la biblioteca puede tener cientos de elementos). */
const MAX_RESULTS = 50;

@Component({
  selector: 'app-library-link-picker-modal',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './library-link-picker-modal.html',
  styleUrl: './library-link-picker-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryLinkPickerModal implements OnInit {
  private readonly _dialogRef = inject(
    MatDialogRef<LibraryLinkPickerModal, LibraryLinkPickerModalResult>,
  );
  private readonly _lookup = inject(LibraryLookupService);
  protected readonly data = inject<LibraryLinkPickerModalData>(MAT_DIALOG_DATA);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  private readonly _options = signal<LibraryLinkOption[]>([]);

  /** Arranca con el título de la lectura para que salgan de entrada todas las ediciones de la obra. */
  protected readonly searchControl = new FormControl(this.data.reading.title, {
    nonNullable: true,
  });
  private readonly _term = toSignal(this.searchControl.valueChanges, {
    initialValue: this.searchControl.value,
  });

  /** Resultados del buscador: primero los de título idéntico al de la lectura, luego por título. */
  protected readonly filtered = computed(() => {
    const query = normalizeSearchText(this._term());
    const readingKey = normalizeSearchText(this.data.reading.title);
    const all = this._options();
    const matches = query ? all.filter((o) => o.searchKey.includes(query)) : all;

    return [...matches].sort((a, b) => {
      const rankA = a.titleKey === readingKey ? 0 : 1;
      const rankB = b.titleKey === readingKey ? 0 : 1;
      return rankA - rankB || a.title.localeCompare(b.title, 'es');
    });
  });

  protected readonly visible = computed(() => this.filtered().slice(0, MAX_RESULTS));
  protected readonly hiddenCount = computed(() => this.filtered().length - this.visible().length);

  async ngOnInit(): Promise<void> {
    try {
      this._options.set(await this._lookup.loadLinkOptions());
    } catch (err) {
      console.error('Error cargando la biblioteca', err);
      this.error.set('No se pudo cargar la biblioteca. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  protected isCurrent(option: LibraryLinkOption): boolean {
    const current = this.data.currentLink;
    return !!current && current.type === option.link.type && current.id === option.link.id;
  }

  protected detailLine(option: LibraryLinkOption): string {
    return [option.kindLabel, ...option.details].join(' · ');
  }

  protected select(option: LibraryLinkOption): void {
    if (this.isCurrent(option)) {
      this.cancel();
      return;
    }
    this._dialogRef.close({ link: option.link });
  }

  protected unlink(): void {
    this._dialogRef.close({ link: null });
  }

  protected cancel(): void {
    this._dialogRef.close();
  }
}
