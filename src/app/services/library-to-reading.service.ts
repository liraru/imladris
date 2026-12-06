import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { Fanfic } from '@shared/models';
import { TYPE } from '../pages/library/constants/library.constants';
import { LibraryItem } from '../pages/library/models/library-item.model';
import {
  PagesPromptModal,
  PagesPromptModalData,
} from '../shared/components/pages-prompt-modal/pages-prompt-modal';
import { DialogService } from './dialog.service';
import { LibraryLink, LibraryLookupService } from './library-lookup.service';
import { ReadingPlanService } from './reading-plan.service';
import { YearlyReadingService } from './yearly-reading.service';

/** Datos de un elemento de la biblioteca que se envía al plan de lectura o a Lecturas anuales. */
export interface LibrarySendSource {
  /** Registro de la biblioteca de origen (tabla + id). */
  link: LibraryLink;
  title: string;
  authors: string[];
  coverUrl: string;
  /** Páginas conocidas (solo fanfics); null = se piden al usuario. */
  pages: number | null;
}

/** Libro o tomo de manga de la biblioteca (`type` indica cuál de los dos es). */
export function libraryItemSource(item: LibraryItem, type: TYPE): LibrarySendSource {
  return {
    link: { type: type === TYPE.BOOK ? 'book' : 'manga', id: item.id },
    title: item.title,
    authors: item.authors.map((author) => author.name),
    coverUrl: item.coverImageUrl ?? '',
    pages: null,
  };
}

export function fanficSource(fanfic: Fanfic): LibrarySendSource {
  return {
    link: { type: 'fanfic', id: fanfic.id },
    title: fanfic.title,
    authors: [...fanfic.authors],
    coverUrl: fanfic.coverUrl ?? '',
    pages: fanfic.pages || null,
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

/**
 * Normaliza un título para detectar duplicados: sin tildes, en minúsculas y sin espacios ni
 * signos ("Atelier of Witch Hat: Vol.4" y "Atelier of Witch Hat - Vol. 4" dan el mismo resultado).
 */
function normalizeTitle(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
  return normalized || title.trim().toLowerCase();
}

/** Envía elementos de la biblioteca al plan de lectura o a Lecturas anuales. */
@Injectable({ providedIn: 'root' })
export class LibraryToReadingService {
  private readonly _dialog = inject(MatDialog);
  private readonly _dialogs = inject(DialogService);
  private readonly _snackBar = inject(MatSnackBar);
  private readonly _readingPlanSrv = inject(ReadingPlanService);
  private readonly _yearlyReadingSrv = inject(YearlyReadingService);
  private readonly _libraryLookup = inject(LibraryLookupService);

  /**
   * Añade el elemento al final de la cola del plan de lectura. Si ya está en la lista (mismo
   * título normalizado), pide confirmación antes de añadirlo de nuevo.
   * Devuelve `true` si se ha añadido.
   */
  async sendToReadingPlan(source: LibrarySendSource): Promise<boolean> {
    try {
      const queue = await this._readingPlanSrv.getAll();

      // La confirmación va antes de pedir las páginas, para no preguntar de más si se cancela.
      const titleKey = normalizeTitle(source.title);
      const alreadyInPlan = queue.some((item) => normalizeTitle(item.title) === titleKey);
      if (alreadyInPlan) {
        const confirmed = await this._dialogs.confirm({
          title: 'Ya está en el plan de lectura',
          message: `«${source.title}» ya está en tu plan de lectura.\n\n¿Quieres añadirlo de nuevo?`,
          confirmText: 'Añadir de todos modos',
          cancelText: 'Cancelar',
          confirmColor: 'tertiary',
        });
        if (!confirmed) return false;
      }

      const pages = await this._resolvePages(source, 'el plan de lectura');
      if (pages === null) return false;

      const order = queue.reduce((max, item) => Math.max(max, item.order), -1) + 1;
      await this._readingPlanSrv.create({
        title: source.title,
        authors: source.authors,
        pages,
        coverUrl: source.coverUrl,
        order,
      });
      this._snackBar.open(`«${source.title}» añadido al plan de lectura.`, 'Cerrar', {
        duration: 4000,
      });
      return true;
    } catch (err) {
      console.error('Error enviando el elemento al plan de lectura', err);
      this._snackBar.open('No se pudo añadir al plan de lectura. Inténtalo de nuevo.', 'Cerrar', {
        duration: 6000,
      });
      return false;
    }
  }

  /**
   * Crea una lectura en curso (fecha de inicio = hoy, sin fecha de fin) enlazada al elemento y
   * actualiza su registro de la biblioteca con la misma lógica que Lecturas anuales (estado
   * "leyendo" y fecha de inicio). Devuelve `true` si se ha creado: quien llama debe recargar la
   * biblioteca, porque el registro puede haber cambiado.
   */
  async sendToYearlyReadings(source: LibrarySendSource): Promise<boolean> {
    const pages = await this._resolvePages(source, 'Lecturas anuales');
    if (pages === null) return false;

    const startDate = todayString();
    try {
      const libraryPlan = await this._libraryLookup.prepareLibrarySync(
        {
          title: source.title,
          authors: source.authors,
          startDate,
          endDate: null,
          link: source.link,
        },
        null,
      );
      if (!libraryPlan) return false;

      await this._yearlyReadingSrv.create({
        year: Number(startDate.slice(0, 4)),
        title: source.title,
        authors: source.authors,
        pages,
        startDate,
        endDate: null,
        coverUrl: source.coverUrl,
        libraryType: libraryPlan.link?.type ?? null,
        libraryId: libraryPlan.link?.id ?? null,
      });

      this._snackBar.open(`«${source.title}» enviado a Lecturas anuales.`, 'Cerrar', {
        duration: 4000,
      });
      // Si actualiza la biblioteca, su propia notificación sustituye a la anterior.
      await libraryPlan.apply();
      return true;
    } catch (err) {
      console.error('Error enviando el elemento a Lecturas anuales', err);
      this._snackBar.open('No se pudo enviar a Lecturas anuales. Inténtalo de nuevo.', 'Cerrar', {
        duration: 6000,
      });
      return false;
    }
  }

  /** Páginas del elemento: las conocidas o, si no las hay, las que indique el usuario (null = cancelado). */
  private async _resolvePages(
    source: LibrarySendSource,
    destination: string,
  ): Promise<number | null> {
    if (source.pages != null && source.pages > 0) return source.pages;

    const ref = this._dialog.open<PagesPromptModal, PagesPromptModalData, number>(
      PagesPromptModal,
      {
        data: { title: source.title, destination },
        width: '420px',
        maxWidth: '95vw',
      },
    );
    const pages = await firstValueFrom(ref.afterClosed());
    return pages ?? null;
  }
}
