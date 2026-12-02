import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatIconModule } from '@angular/material/icon';

import { FandomService } from '../../../../services/fandom.service';
import { FanficService } from '../../../../services/fanfic.service';
import { AuthService } from '../../../../services/auth.service';
import { DialogService } from '../../../../services/dialog.service';
import {
  LibraryToReadingService,
  fanficSource,
} from '../../../../services/library-to-reading.service';
import { Fandom, Fanfic } from '@shared/models';
import { FORM_MODE } from '../../constants/library-form.constants';
import { DEFAULT_FANFIC_FILTERS, FanficFilters } from '../../models/fanfic-filters.model';
import { FanficDataDisplay } from '../fanfic-data-display/fanfic-data-display';
import {
  FanficDetailModal,
  FanficDetailModalData,
  FanficDetailModalResult,
} from '../fanfic-detail-modal/fanfic-detail-modal';
import {
  FanficFormModal,
  FanficFormModalData,
  FanficFormModalResult,
} from '../fanfic-form-modal/fanfic-form-modal';
import { FanficSearch } from '../fanfic-search/fanfic-search';

@Component({
  imports: [FanficDataDisplay, FanficSearch, MatIconModule, MatProgressSpinnerModule],
  selector: 'app-fanfic-section',
  styleUrl: './fanfic-section.css',
  templateUrl: './fanfic-section.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FanficSection implements OnInit {
  private readonly _fanficSrv = inject(FanficService);
  private readonly _fandomSrv = inject(FandomService);
  private readonly _libraryToReading = inject(LibraryToReadingService);
  private readonly _dialog = inject(MatDialog);
  private readonly _dialogs = inject(DialogService);
  protected readonly authService = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  private readonly fanfics = signal<Fanfic[]>([]);
  protected readonly fandoms = signal<Fandom[]>([]);
  protected readonly filters = signal<FanficFilters>(DEFAULT_FANFIC_FILTERS);

  protected readonly displayItems = computed(() => applyFilters(this.fanfics(), this.filters()));

  ngOnInit(): void {
    this._loadFandoms();
    this._loadFanfics();
  }

  protected onFiltersChange(filters: FanficFilters): void {
    this.filters.set(filters);
  }

  /** Público: se invoca desde el botón "Añadir" de la cabecera común de `library.html`. */
  public openCreate(): void {
    this._openFormModal({ mode: FORM_MODE.ALTA });
  }

  // ---------- Ver detalle (al clicar sobre la tarjeta/fila) ----------

  protected onViewDetail(item: Fanfic): void {
    const ref = this._dialog.open<
      FanficDetailModal,
      FanficDetailModalData,
      FanficDetailModalResult
    >(FanficDetailModal, { data: { item }, width: '620px', maxWidth: '95vw', autoFocus: false });

    ref.afterClosed().subscribe((result) => {
      if (result?.edit) this._openFormModal({ mode: FORM_MODE.EDICION, fanficId: item.id });
    });
  }

  // ---------- Editar (desde el menú contextual) ----------

  protected onEditItem(item: Fanfic): void {
    this._openFormModal({ mode: FORM_MODE.EDICION, fanficId: item.id });
  }

  /** Punto único de apertura del formulario (alta y edición): sin sesión no se abre nunca. */
  private _openFormModal(data: FanficFormModalData): void {
    if (!this.authService.isAdmin()) return;

    const ref = this._dialog.open<FanficFormModal, FanficFormModalData, FanficFormModalResult>(
      FanficFormModal,
      { data, width: '760px', maxWidth: '95vw', disableClose: true, autoFocus: false },
    );
    ref.afterClosed().subscribe((result) => {
      if (result?.saved) this._loadFanfics();
    });
  }

  protected async onDeleteItem(item: Fanfic): Promise<void> {
    if (!this.authService.isAdmin()) return;

    const confirmed = await this._dialogs.confirm({
      title: 'Eliminar fanfic',
      message: `¿Eliminar "${item.title}"? Esta acción no se puede deshacer.`,
      confirmText: 'Eliminar',
      confirmColor: 'secondary',
    });
    if (!confirmed) return;

    try {
      await this._fanficSrv.remove(item.id);
      await this._loadFanfics();
    } catch (err) {
      this.error.set('No se ha podido eliminar el fanfic. Inténtalo de nuevo.');
      console.error(err);
    }
  }

  /**
   * Marca/desmarca como favorito. Se actualiza solo el fanfic afectado en el signal
   * (sin recargar toda la lista), para que la vista no salte ni pierda el scroll.
   */
  protected async onToggleFavorite(item: Fanfic): Promise<void> {
    if (!this.authService.isAdmin()) return;

    const favorite = !item.favorite;
    try {
      await this._fanficSrv.update(item.id, { favorite });
      this.fanfics.update((list) => list.map((f) => (f.id === item.id ? { ...f, favorite } : f)));
    } catch (err) {
      this.error.set('No se ha podido actualizar el favorito. Inténtalo de nuevo.');
      console.error(err);
    }
  }

  protected async onMarkFinished(item: Fanfic): Promise<void> {
    if (!this.authService.isAdmin()) return;

    try {
      await this._fanficSrv.update(item.id, {
        readingStatus: 'finished' as Fanfic['readingStatus'],
        finishDate: new Date(),
      });
      await this._loadFanfics();
    } catch (err) {
      this.error.set('No se ha podido marcar como finalizado. Inténtalo de nuevo.');
      console.error(err);
    }
  }

  // ---------- Enviar a plan de lectura / lecturas anuales (desde el menú contextual) ----------

  protected async onSendToPlan(item: Fanfic): Promise<void> {
    if (!this.authService.isAdmin()) return;
    await this._libraryToReading.sendToReadingPlan(fanficSource(item));
  }

  /** Al enviar a Lecturas anuales el fanfic pasa a "leyendo", así que se recarga la lista. */
  protected async onSendToYearly(item: Fanfic): Promise<void> {
    if (!this.authService.isAdmin()) return;
    const sent = await this._libraryToReading.sendToYearlyReadings(fanficSource(item));
    if (sent) await this._loadFanfics();
  }

  private async _loadFandoms(): Promise<void> {
    try {
      this.fandoms.set(await this._fandomSrv.getAll());
    } catch (err) {
      console.error(err);
    }
  }

  private async _loadFanfics(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.fanfics.set(await this._fanficSrv.getAll());
    } catch (err) {
      this.error.set('No se pudieron cargar los fanfics. Inténtalo de nuevo.');
      console.error(err);
    } finally {
      this.loading.set(false);
    }
  }
}

function applyFilters(items: Fanfic[], filters: FanficFilters): Fanfic[] {
  let result = items;

  if (filters.title) {
    const q = filters.title.toLowerCase();
    result = result.filter((i) => i.title.toLowerCase().includes(q));
  }
  if (filters.fandomId != null) {
    result = result.filter((i) => i.fandoms.some((f) => f.id === filters.fandomId));
  }
  if (filters.rating != null) {
    result = result.filter((i) => i.rating === filters.rating);
  }
  if (filters.readingStatus != null) {
    result = result.filter((i) => i.readingStatus === filters.readingStatus);
  }
  if (filters.onlyFavorites) {
    result = result.filter((i) => i.favorite);
  }

  const dir = filters.sortDirection === 'desc' ? -1 : 1;
  result = [...result].sort((a, b) => {
    const va = fieldValue(a, filters.sortBy);
    const vb = fieldValue(b, filters.sortBy);

    let primary = 0;
    if (va == null && vb == null) primary = 0;
    else if (va == null) primary = 1;
    else if (vb == null) primary = -1;
    else if (typeof va === 'number' && typeof vb === 'number') primary = va - vb;
    else primary = String(va).localeCompare(String(vb), 'es');

    if (primary !== 0) return primary * dir;

    // Desempate estable: alfabético por título. Con el criterio de orden por defecto
    // (fandom) esto produce el orden "fandom, título" pedido como orden base del listado.
    return a.title.localeCompare(b.title, 'es');
  });

  return result;
}

function fieldValue(item: Fanfic, field: FanficFilters['sortBy']): string | number | undefined {
  switch (field) {
    case 'title':
      return item.title;
    case 'author':
      return item.authors[0];
    case 'fandom':
      return item.fandoms.map((f) => f.name).join(', ');
    case 'ship':
      return item.ships.map((s) => s.characters.join(' / ')).join(' · ');
    case 'rating':
      return item.rating;
    case 'words':
      return item.words;
    case 'chapters':
      return item.chapters;
    case 'finishDate':
      return item.finishDate;
    case 'adquisitionDate':
      return item.adquisitionDate;
    default:
      return undefined;
  }
}
