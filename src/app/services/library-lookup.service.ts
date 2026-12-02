import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { LANGUAGE_LABELS, READING_STATUS } from '@shared/constants';
import { Fanfic, YearlyReading, YearlyReadingLibraryType } from '@shared/models';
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
import { DialogService } from './dialog.service';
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

/** Referencia a un registro de la biblioteca (columnas `library_type` + `library_id`). */
export interface LibraryLink {
  type: YearlyReadingLibraryType;
  id: number;
}

/** Elemento de la biblioteca listo para mostrarse en el selector de enlace manual. */
export interface LibraryLinkOption {
  link: LibraryLink;
  title: string;
  authors: string[];
  /** "Libro", "Manga" o "Fanfic". */
  kindLabel: string;
  coverUrl?: string;
  /** Datos que ayudan a distinguir ediciones de una misma obra (editorial, idioma, publicación…). */
  details: string[];
  /** Título normalizado: sirve para ordenar los que coinciden exactamente con una lectura. */
  titleKey: string;
  /** Título + autores normalizados: sirve para filtrar con el buscador. */
  searchKey: string;
}

/** Datos de la lectura que se vuelcan en la biblioteca. */
export interface ReadingSyncInput {
  title: string;
  authors: string[];
  /** yyyy-MM-dd */
  startDate: string;
  /** yyyy-MM-dd; null = lectura en curso. */
  endDate: string | null;
  /** Enlace ya conocido con la biblioteca; si falta o ya no existe se busca por título y autor. */
  link?: LibraryLink | null;
}

/** Fechas de la lectura antes del cambio (no se informa al crearla). */
export interface ReadingSyncPrevious {
  startDate: string;
  endDate: string | null;
}

/** Resultado de `prepareLibrarySync`: lo que hay que guardar y ejecutar tras guardar la lectura. */
export interface LibrarySyncPlan {
  /** Enlace que debe guardarse en la lectura: el localizado, el que ya tenía o null si no hay ninguno. */
  link: LibraryLink | null;
  apply(): Promise<void>;
}

/** Lectura con los datos necesarios para localizar su registro en la biblioteca. */
export type LookupReading = Pick<YearlyReading, 'title' | 'authors' | 'libraryType' | 'libraryId'>;

const KIND_LABELS: Record<YearlyReadingLibraryType, string> = {
  book: 'Libro',
  manga: 'Manga',
  fanfic: 'Fanfic',
};

/** Enlace guardado en una lectura (`libraryType` + `libraryId`), o null si no está enlazada. */
export function toLibraryLink(
  reading: Pick<YearlyReading, 'libraryType' | 'libraryId'>,
): LibraryLink | null {
  return reading.libraryType && reading.libraryId != null
    ? { type: reading.libraryType, id: reading.libraryId }
    : null;
}

function noopPlan(link: LibraryLink | null): LibrarySyncPlan {
  return { link, apply: async () => {} };
}

/** Minúsculas, sin tildes y sin ningún carácter que no sea letra o número (espacios incluidos). */
function titleKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Normaliza un texto para buscar y comparar (misma normalización que el emparejado por título). */
export function normalizeSearchText(value: string): string {
  return titleKey(value);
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

/** yyyy-MM-dd → dd/MM/yyyy. */
function formatDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Localiza el elemento de la biblioteca asociado a una lectura (primero por el enlace guardado
 * y, si no hay o ya no existe, por título y autor), abre su ficha de detalle y mantiene sus
 * fechas, estado y veces leído en sintonía con la lectura.
 */
@Injectable({ providedIn: 'root' })
export class LibraryLookupService {
  private readonly _dialog = inject(MatDialog);
  private readonly _dialogs = inject(DialogService);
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
  async openFromReading(reading: LookupReading): Promise<void> {
    if (this._searching) return;
    this._searching = true;

    let target: LibraryTarget | null;
    try {
      target = await this._resolve(reading, toLibraryLink(reading));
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

  // ---------- Enlace manual ----------

  /** Todos los elementos de la biblioteca (libros, tomos de manga y fanfics) para el selector de enlace. */
  async loadLinkOptions(): Promise<LibraryLinkOption[]> {
    const [books, volumes, mangas, fanfics] = await Promise.all([
      this._bookSrv.getAll(),
      this._mangaVolumeSrv.getAll(),
      this._mangaSrv.getAll(),
      this._fanficSrv.getAll(),
    ]);
    const mangaTitleById = new Map(mangas.map((manga) => [manga.id, manga.title]));

    return [
      ...books.map((book) => this._toOption({ kind: 'book', item: fromBook(book) })),
      ...volumes.map((volume) =>
        this._toOption({
          kind: 'manga',
          item: fromMangaVolume(volume, mangaTitleById.get(volume.mangaId)),
        }),
      ),
      ...fanfics.map((fanfic) => this._toOption({ kind: 'fanfic', fanfic })),
    ];
  }

  /** Datos del elemento enlazado, o null si el registro ya no existe. */
  async describeLink(link: LibraryLink): Promise<LibraryLinkOption | null> {
    const target = await this._findByLink(link);
    return target ? this._toOption(target) : null;
  }

  private _toOption(target: LibraryTarget): LibraryLinkOption {
    const link = this._linkOf(target);

    if (target.kind === 'fanfic') {
      const fanfic = target.fanfic;
      return this._buildOption(link, fanfic.title, [...fanfic.authors], fanfic.coverUrl, [
        fanfic.fandoms.map((f) => f.name).join(', '),
        LANGUAGE_LABELS[fanfic.language],
        fanfic.releaseDate ? `Publicación ${formatDate(fanfic.releaseDate)}` : undefined,
      ]);
    }

    const item = target.item;
    return this._buildOption(
      link,
      item.title,
      item.authors.map((a) => a.name),
      item.coverImageUrl,
      [
        item.editorial?.name,
        LANGUAGE_LABELS[item.language],
        item.releaseDate ? `Publicación ${formatDate(item.releaseDate)}` : undefined,
      ],
    );
  }

  private _buildOption(
    link: LibraryLink,
    title: string,
    authors: string[],
    coverUrl: string | undefined,
    details: (string | undefined | null)[],
  ): LibraryLinkOption {
    return {
      link,
      title,
      authors,
      kindLabel: KIND_LABELS[link.type],
      coverUrl: coverUrl || undefined,
      details: details.filter((d): d is string => !!d),
      titleKey: titleKey(title),
      searchKey: titleKey(`${title} ${authors.join(' ')}`),
    };
  }

  // ---------- Sincronizar lectura → biblioteca ----------

  /**
   * Prepara la actualización del registro de la biblioteca asociado a una lectura. Se llama ANTES
   * de guardar la lectura:
   *
   *  - Edición sin cambios en las fechas de inicio/fin: no hace nada (ni busca ni pregunta) y
   *    conserva el enlace que ya tenía.
   *  - Sin registro asociado: aviso "¿continuar igualmente?" en una modal. Si el usuario cancela
   *    devuelve `null` y quien llama no debe guardar nada.
   *  - Con registro asociado: en una edición pregunta si se desea actualizarlo; en un alta lo
   *    actualiza sin preguntar.
   *
   * El plan devuelto lleva el `link` que debe guardarse en la lectura y un `apply()` que se
   * ejecuta una vez guardada. `apply()` no lanza errores: avisa con una notificación.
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
    const knownLink = reading.link ?? null;
    const isUpdate = previous !== null;

    if (
      previous &&
      previous.startDate === reading.startDate &&
      previous.endDate === reading.endDate
    ) {
      return noopPlan(knownLink);
    }

    let target: LibraryTarget | null;
    try {
      target = await this._resolve(reading, knownLink);
    } catch (err) {
      console.error('Error buscando la lectura en la biblioteca', err);
      const proceed = await this._dialogs.confirm({
        title: 'Biblioteca no disponible',
        message:
          'No se pudo consultar la biblioteca, así que no se actualizará su registro.\n\n' +
          '¿Deseas continuar igualmente? (Cancelar no guarda los cambios.)',
        confirmText: 'Continuar igualmente',
        confirmColor: 'tertiary',
      });
      return proceed ? noopPlan(knownLink) : null;
    }

    if (!target) {
      const proceed = await this._dialogs.confirm({
        title: 'Sin registro en la biblioteca',
        message:
          `No se ha encontrado ningún registro de la biblioteca asociado a "${reading.title}".\n\n` +
          '¿Deseas continuar igualmente? (Cancelar no guarda los cambios.)',
        confirmText: 'Continuar igualmente',
        confirmColor: 'tertiary',
      });
      return proceed ? noopPlan(null) : null;
    }

    const found = target;
    const link = this._linkOf(found);

    if (isUpdate) {
      const update = await this._dialogs.confirm({
        title: 'Actualizar la biblioteca',
        message:
          `Se ha encontrado "${this._targetTitle(found)}" en la biblioteca.\n\n` +
          '¿Deseas actualizar también su registro con las fechas y el estado de esta lectura? ' +
          '(Con "No actualizar" se guarda la lectura sin tocar la biblioteca.)',
        confirmText: 'Actualizar',
        cancelText: 'No actualizar',
        confirmColor: 'tertiary',
      });
      if (!update) return noopPlan(link);
    }

    return { link, apply: () => this._applyToLibrary(found, reading, previous) };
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

  private _linkOf(target: LibraryTarget): LibraryLink {
    return target.kind === 'fanfic'
      ? { type: 'fanfic', id: target.fanfic.id }
      : { type: target.kind, id: target.item.id };
  }

  // ---------- Localización ----------

  /** Por el enlace guardado; si no hay o el registro ya no existe, por título y autor. */
  private async _resolve(
    reading: Pick<ReadingSyncInput, 'title' | 'authors'>,
    link: LibraryLink | null,
  ): Promise<LibraryTarget | null> {
    if (link) {
      const linked = await this._findByLink(link);
      if (linked) return linked;
    }
    return this._find(reading);
  }

  private async _findByLink(link: LibraryLink): Promise<LibraryTarget | null> {
    switch (link.type) {
      case 'book': {
        const book = await this._bookSrv.getById(link.id);
        return book ? { kind: 'book', item: fromBook(book) } : null;
      }
      case 'manga': {
        const volume = await this._mangaVolumeSrv.getById(link.id);
        if (!volume) return null;
        const mangas = await this._mangaSrv.getAll();
        const manga = mangas.find((m) => m.id === volume.mangaId);
        return { kind: 'manga', item: fromMangaVolume(volume, manga?.title) };
      }
      case 'fanfic': {
        const fanfic = await this._fanficSrv.getById(link.id);
        return fanfic ? { kind: 'fanfic', fanfic } : null;
      }
    }
  }

  private async _find(
    reading: Pick<ReadingSyncInput, 'title' | 'authors'>,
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
