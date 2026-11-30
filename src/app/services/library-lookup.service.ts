import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { READING_STATUS } from '@shared/constants';
import { Fanfic, YearlyReading } from '@shared/models';
import {
  FanficDetailModal,
  FanficDetailModalData,
  FanficDetailModalResult,
} from '../pages/library/components/fanfic-detail-modal/fanfic-detail-modal';
import {
  FanficFormModal,
  FanficFormModalData,
  FanficFormModalResult,
} from '../pages/library/components/fanfic-form-modal/fanfic-form-modal';
import {
  LibraryDetailModal,
  LibraryDetailModalData,
  LibraryDetailModalResult,
} from '../pages/library/components/library-detail-modal/library-detail-modal';
import {
  LibraryFormModal,
  LibraryFormModalData,
  LibraryFormModalResult,
} from '../pages/library/components/library-form-modal/library-form-modal';
import { FORM_MODE } from '../pages/library/constants/library-form.constants';
import { TYPE } from '../pages/library/constants/library.constants';
import { fromBook, fromMangaVolume, LibraryItem } from '../pages/library/models/library-item.model';
import { AuthService } from './auth.service';
import { BookService } from './book.service';
import { FanficService } from './fanfic.service';
import { MangaVolumeService } from './manga-volume.service';
import { MangaService } from './manga.service';

/** Elemento de la biblioteca encontrado para una lectura. */
type LibraryTarget =
  | { kind: 'book'; item: LibraryItem }
  | { kind: 'manga'; item: LibraryItem }
  | { kind: 'fanfic'; fanfic: Fanfic };

interface Candidate {
  /** Títulos con los que este elemento puede aparecer en una lectura (ya normalizados). */
  titleKeys: string[];
  authorNames: string[];
  target: LibraryTarget;
}

/** Datos de la lectura que se vuelcan en la biblioteca. */
export interface ReadingSyncInput {
  title: string;
  authors: string[];
  /** yyyy-MM-dd */
  startDate: string;
  /** yyyy-MM-dd; null = lectura en curso. */
  endDate: string | null;
}

/** Fechas de la lectura antes del cambio (no se informa al crearla). */
export interface ReadingSyncPrevious {
  startDate: string;
  endDate: string | null;
}

/** Resultado de `prepareLibrarySync`: lo que hay que ejecutar una vez guardada la lectura. */
export interface LibrarySyncPlan {
  apply(): Promise<void>;
}

const NOOP_PLAN: LibrarySyncPlan = { apply: async () => {} };

/** Minúsculas, sin tildes y sin ningún carácter que no sea letra o número (espacios incluidos). */
function titleKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Como `titleKey`, pero independiente del orden de las palabras ("King, Stephen" = "Stephen King"). */
function authorKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .sort()
    .join('');
}

/** yyyy-MM-dd → Date a medianoche en hora local (evita el desfase UTC de `new Date('yyyy-MM-dd')`). */
function parseLocalDate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00`);
}

/**
 * Las lecturas (`yearly_readings`) no están enlazadas con la biblioteca: este servicio localiza el
 * libro, tomo de manga o fanfic equivalente por título y autor, abre su ficha de detalle y
 * mantiene sus fechas, estado y veces leído en sintonía con la lectura.
 */
@Injectable({ providedIn: 'root' })
export class LibraryLookupService {
  private readonly _dialog = inject(MatDialog);
  private readonly _snackBar = inject(MatSnackBar);
  private readonly _authService = inject(AuthService);
  private readonly _bookSrv = inject(BookService);
  private readonly _mangaSrv = inject(MangaService);
  private readonly _mangaVolumeSrv = inject(MangaVolumeService);
  private readonly _fanficSrv = inject(FanficService);

  /** Evita lanzar varias búsquedas a la vez si se pulsa la opción varias veces seguidas. */
  private _searching = false;

  // ---------- Ver en biblioteca ----------

  /**
   * Busca la lectura en la biblioteca y, si hay coincidencia, abre su modal de detalle.
   * Si no la hay, avisa con una notificación.
   */
  async openFromReading(reading: Pick<YearlyReading, 'title' | 'authors'>): Promise<void> {
    if (this._searching) return;
    this._searching = true;

    let target: LibraryTarget | null;
    try {
      target = await this._find(reading);
    } catch (err) {
      console.error('Error buscando la lectura en la biblioteca', err);
      this._snackBar.open('No se pudo consultar la biblioteca. Inténtalo de nuevo.', 'Cerrar', {
        duration: 6000,
      });
      return;
    } finally {
      this._searching = false;
    }

    if (!target) {
      this._snackBar.open('No se encontraron coincidencias en la biblioteca.', 'Cerrar', {
        duration: 5000,
      });
      return;
    }

    await this._openDetail(target);
  }

  // ---------- Sincronizar lectura → biblioteca ----------

  /**
   * Prepara la actualización del registro de la biblioteca asociado a una lectura. Se llama ANTES
   * de guardar la lectura:
   *
   *  - Edición sin cambios en las fechas de inicio/fin: no hace nada (ni busca ni pregunta).
   *  - Sin registro asociado: alerta "¿continuar igualmente?". Si el usuario cancela devuelve
   *    `null` y quien llama no debe guardar nada.
   *  - Con registro asociado: en una edición pregunta si se desea actualizarlo; en un alta lo
   *    actualiza sin preguntar.
   *
   * El plan devuelto se ejecuta con `apply()` una vez guardada la lectura. `apply()` no lanza
   * errores: avisa con una notificación.
   *
   * Reglas de actualización: inicio y fin se copian literalmente de la lectura; con fecha fin el
   * estado pasa a finalizado (y veces leído +1 solo si antes no tenía fecha fin, para no contar
   * dos veces la misma lectura); sin fecha fin el estado pasa a leyendo.
   *
   * @param previous fechas de la lectura antes del cambio; `null` al crearla.
   */
  async prepareLibrarySync(
    reading: ReadingSyncInput,
    previous: ReadingSyncPrevious | null,
  ): Promise<LibrarySyncPlan | null> {
    const isUpdate = previous !== null;
    if (
      previous &&
      previous.startDate === reading.startDate &&
      previous.endDate === reading.endDate
    ) {
      return NOOP_PLAN;
    }

    let target: LibraryTarget | null;
    try {
      target = await this._find(reading);
    } catch (err) {
      console.error('Error buscando la lectura en la biblioteca', err);
      return confirm(
        'No se pudo consultar la biblioteca, así que no se actualizará su registro.\n\n' +
          '¿Deseas continuar igualmente? (Cancelar no guarda los cambios.)',
      )
        ? NOOP_PLAN
        : null;
    }

    if (!target) {
      return confirm(
        `No se ha encontrado ningún registro de la biblioteca asociado a "${reading.title}".\n\n` +
          '¿Deseas continuar igualmente? (Cancelar no guarda los cambios.)',
      )
        ? NOOP_PLAN
        : null;
    }

    if (isUpdate) {
      const update = confirm(
        `Se ha encontrado "${this._targetTitle(target)}" en la biblioteca.\n\n` +
          '¿Deseas actualizar también su registro con las fechas y el estado de esta lectura? ' +
          '(Cancelar guarda la lectura sin tocar la biblioteca.)',
      );
      if (!update) return NOOP_PLAN;
    }

    const found = target;
    return { apply: () => this._applyToLibrary(found, reading, previous) };
  }

  private async _applyToLibrary(
    target: LibraryTarget,
    reading: ReadingSyncInput,
    previous: ReadingSyncPrevious | null,
  ): Promise<void> {
    const finished = !!reading.endDate;
    // Veces leído +1 solo al pasar a finalizada: editar la fecha de una lectura que ya lo estaba no suma otra vez.
    const increment = finished && !previous?.endDate;

    const patch = {
      readingStatus: finished ? READING_STATUS.FINISHED : READING_STATUS.READING,
      startDate: parseLocalDate(reading.startDate),
      finishDate: reading.endDate ? parseLocalDate(reading.endDate) : null,
    };
    const timesRead = (current: number) => (increment ? { timesRead: current + 1 } : {});

    try {
      switch (target.kind) {
        case 'book':
          await this._bookSrv.update(target.item.id, {
            ...patch,
            ...timesRead(target.item.timesRead),
          });
          break;
        case 'manga':
          await this._mangaVolumeSrv.update(target.item.id, {
            ...patch,
            ...timesRead(target.item.timesRead),
          });
          break;
        case 'fanfic':
          await this._fanficSrv.update(target.fanfic.id, {
            ...patch,
            ...timesRead(target.fanfic.timesRead),
          });
          break;
      }
      this._snackBar.open('Registro de la biblioteca actualizado.', 'Cerrar', { duration: 4000 });
    } catch (err) {
      console.error('Error actualizando el registro de la biblioteca', err);
      this._snackBar.open('No se pudo actualizar el registro de la biblioteca.', 'Cerrar', {
        duration: 6000,
      });
    }
  }

  private _targetTitle(target: LibraryTarget): string {
    return target.kind === 'fanfic' ? target.fanfic.title : target.item.title;
  }

  // ---------- Búsqueda ----------

  private async _find(
    reading: Pick<YearlyReading, 'title' | 'authors'>,
  ): Promise<LibraryTarget | null> {
    const readingTitleKey = titleKey(reading.title ?? '');
    if (!readingTitleKey) return null;

    const readingAuthorKeys = (reading.authors ?? []).map(authorKey).filter(Boolean);

    const [books, volumes, mangas, fanfics] = await Promise.all([
      this._bookSrv.getAll(),
      this._mangaVolumeSrv.getAll(),
      this._mangaSrv.getAll(),
      this._fanficSrv.getAll(),
    ]);
    const mangaTitleById = new Map(mangas.map((manga) => [manga.id, manga.title]));

    const candidates: Candidate[] = [
      ...books.map((book): Candidate => ({
        titleKeys: [titleKey(book.title)],
        authorNames: book.authors.map((a) => a.name),
        target: { kind: 'book', item: fromBook(book) },
      })),
      ...volumes.map((volume): Candidate => {
        // En una lectura, un tomo aparece como "Título Vol. N" (autocompletado) o "Título nota".
        const keys = new Set<string>();
        if (volume.volumeNumber != null) {
          keys.add(titleKey(`${volume.title} Vol. ${volume.volumeNumber}`));
        }
        if (volume.notes) keys.add(titleKey(`${volume.title} ${volume.notes}`));
        if (volume.volumeNumber == null && !volume.notes) keys.add(titleKey(volume.title));

        return {
          titleKeys: [...keys],
          authorNames: volume.authors.map((a) => a.name),
          target: {
            kind: 'manga',
            item: fromMangaVolume(volume, mangaTitleById.get(volume.mangaId)),
          },
        };
      }),
      ...fanfics.map((fanfic): Candidate => ({
        titleKeys: [titleKey(fanfic.title)],
        authorNames: [...fanfic.authors],
        target: { kind: 'fanfic', fanfic },
      })),
    ];

    const sameTitle = candidates.filter((c) => c.titleKeys.includes(readingTitleKey));
    if (sameTitle.length === 0) return null;

    // 1.º título y algún autor en común.
    const withAuthor = sameTitle.find((c) => {
      const keys = c.authorNames.map(authorKey);
      return readingAuthorKeys.some((k) => keys.includes(k));
    });
    if (withAuthor) return withAuthor.target;

    // 2.º mismo título cuando a alguno de los dos lados le faltan los autores.
    const withoutAuthors = sameTitle.find(
      (c) => c.authorNames.length === 0 || readingAuthorKeys.length === 0,
    );
    return withoutAuthors?.target ?? null;
  }

  // ---------- Detalle y edición ----------

  private async _openDetail(target: LibraryTarget): Promise<void> {
    if (target.kind === 'fanfic') {
      const ref = this._dialog.open<
        FanficDetailModal,
        FanficDetailModalData,
        FanficDetailModalResult
      >(FanficDetailModal, {
        data: { item: target.fanfic },
        width: '620px',
        maxWidth: '95vw',
        autoFocus: false,
      });
      const result = await firstValueFrom(ref.afterClosed());
      if (result?.edit) this._openFanficForm(target.fanfic.id);
      return;
    }

    const type = target.kind === 'book' ? TYPE.BOOK : TYPE.MANGA;
    const ref = this._dialog.open<
      LibraryDetailModal,
      LibraryDetailModalData,
      LibraryDetailModalResult
    >(LibraryDetailModal, {
      data: { item: target.item, type },
      width: '620px',
      maxWidth: '95vw',
      autoFocus: false,
    });
    const result = await firstValueFrom(ref.afterClosed());
    if (result?.edit) this._openLibraryForm(type, target.item.id);
  }

  /** Sin sesión de admin no se abre nunca ningún formulario de edición. */
  private _openLibraryForm(type: TYPE, itemId: number): void {
    if (!this._authService.isAdmin()) return;

    this._dialog.open<LibraryFormModal, LibraryFormModalData, LibraryFormModalResult>(
      LibraryFormModal,
      {
        data: { mode: FORM_MODE.EDICION, type, itemId },
        width: '760px',
        maxWidth: '95vw',
        autoFocus: false,
        disableClose: true,
      },
    );
  }

  private _openFanficForm(fanficId: number): void {
    if (!this._authService.isAdmin()) return;

    this._dialog.open<FanficFormModal, FanficFormModalData, FanficFormModalResult>(
      FanficFormModal,
      {
        data: { mode: FORM_MODE.EDICION, fanficId },
        width: '760px',
        maxWidth: '95vw',
        autoFocus: false,
        disableClose: true,
      },
    );
  }
}
