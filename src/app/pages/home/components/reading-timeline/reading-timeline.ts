import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  LOCALE_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { formatDate } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ROUTES } from '@shared/constants';
import { YearlyReading } from '@shared/models';
import { AuthService } from '../../../../services/auth.service';
import { YearlyReadingService } from '../../../../services/yearly-reading.service';
import { CoverPreviewDirective } from '../../../../shared/directives/cover-preview.directive';
import {
  ReadingDetailModal,
  ReadingDetailModalData,
  ReadingDetailModalResult,
} from '../../../yearly-readings/components/reading-detail-modal/reading-detail-modal';
import {
  YearlyReadingsFormModal,
  YearlyReadingsFormModalData,
} from '../../../yearly-readings/components/yearly-readings-form-modal/yearly-readings-form-modal';
import { CoverColor, extractCoverColor, fallbackCoverColor } from '../../utils/cover-color.util';

/** Ancho mínimo y máximo (px) de la columna de un día. */
const MIN_DAY_WIDTH = 24;
const MAX_DAY_WIDTH = 40;

/** Alto de cada barra, separación entre filas y margen superior/inferior de la zona de barras (px). */
const BAR_HEIGHT = 56;
const LANE_GAP = 10;
const BODY_PADDING = 12;

/** Ancho de la miniatura de portada (2:3 respecto al alto de la barra). */
const COVER_WIDTH = Math.round((BAR_HEIGHT * 2) / 3);
/** Por debajo de este ancho de barra (px) solo se ve la miniatura, sin texto. */
const MIN_TEXT_BAR_WIDTH = COVER_WIDTH + 64;

/** Desplazamiento (px) a partir del cual un clic sostenido con el ratón pasa a ser arrastre. */
const DRAG_THRESHOLD_PX = 4;

const MS_PER_DAY = 86_400_000;

/** yyyy-MM-dd → nº de día absoluto (días desde 1970, sin influencia de zonas horarias). */
function dayNumber(value: string): number {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

/** Nº de día absoluto de hoy según la fecha local del usuario. */
function todayDayNumber(): number {
  const now = new Date();
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / MS_PER_DAY);
}

/** Nº de día absoluto → Date a medianoche UTC (se formatea siempre con la zona 'UTC'). */
function dayToDate(day: number): Date {
  return new Date(day * MS_PER_DAY);
}

interface TimelineBar {
  id: number;
  title: string;
  authors: string;
  coverUrl: string;
  /** Posición (en días) respecto al primer día de la gráfica. */
  startIdx: number;
  /** Duración en días, ambos extremos incluidos. */
  days: number;
  lane: number;
  /** true si la lectura no tiene fecha de fin: la barra llega hasta hoy. */
  ongoing: boolean;
  /** Texto accesible de la barra. */
  label: string;
}

interface TimelineMonth {
  label: string;
  startIdx: number;
  days: number;
}

interface TimelineDay {
  weekday: string;
  day: number;
  isToday: boolean;
}

interface TimelineModel {
  bars: TimelineBar[];
  lanes: number;
  totalDays: number;
  todayIdx: number;
  months: TimelineMonth[];
  days: TimelineDay[];
}

const EMPTY_MODEL: TimelineModel = {
  bars: [],
  lanes: 0,
  totalDays: 0,
  todayIdx: 0,
  months: [],
  days: [],
};

@Component({
  selector: 'app-reading-timeline',
  imports: [RouterLink, MatIconModule, CoverPreviewDirective],
  templateUrl: './reading-timeline.html',
  styleUrl: './reading-timeline.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingTimeline {
  private readonly _locale = inject(LOCALE_ID);
  private readonly _dialog = inject(MatDialog);
  private readonly _yearlyReadingSrv = inject(YearlyReadingService);
  private readonly _authService = inject(AuthService);

  protected readonly ROUTES = ROUTES;
  protected readonly BAR_HEIGHT = BAR_HEIGHT;

  /**
   * Todas las lecturas anuales. Se pintan las que tienen fecha de inicio; las que no tienen fecha
   * de fin se consideran en curso y su barra llega hasta hoy.
   */
  readonly readings = input<YearlyReading[]>([]);

  /** Se emite cuando, desde la ficha o la edición, cambia alguna lectura: Home debe recargarlas. */
  readonly readingsChanged = output<void>();

  private readonly _viewport = viewChild<ElementRef<HTMLElement>>('viewport');
  private readonly _viewportWidth = signal(0);

  /** Colores ya calculados, por URL de portada. */
  private readonly _colors = signal<Record<string, CoverColor>>({});
  private readonly _requestedColors = new Set<string>();

  /** true mientras se arrastra la gráfica con el ratón. */
  protected readonly dragging = signal(false);
  private _drag: {
    startX: number;
    startScroll: number;
    pointerId: number;
    active: boolean;
  } | null = null;

  /** true justo después de un arrastre: evita que soltar el ratón sobre una barra cuente como clic. */
  private _suppressClick = false;

  /** Barras, filas, meses y días de la gráfica. */
  protected readonly model = computed<TimelineModel>(() => {
    const today = todayDayNumber();

    const items = this.readings()
      .filter((reading) => !!reading.startDate)
      .map((reading) => ({
        reading,
        ongoing: !reading.endDate,
        start: dayNumber(reading.startDate),
        // Sin fecha de fin (en curso) la barra llega hasta hoy. Una fecha de fin futura también
        // se recorta a hoy: la gráfica nunca pasa de hoy.
        end: reading.endDate ? Math.min(dayNumber(reading.endDate), today) : today,
        realEnd: reading.endDate ? dayNumber(reading.endDate) : today,
      }))
      .filter((item) => item.start <= today && item.end >= item.start);

    if (items.length === 0) return EMPTY_MODEL;

    const minDay = Math.min(...items.map((item) => item.start));
    const totalDays = today - minDay + 1;

    // Reparto en filas: cada barra va a la primera fila cuya última lectura ya haya terminado.
    const sorted = [...items].sort((a, b) => a.start - b.start || a.reading.id - b.reading.id);
    const laneEnds: number[] = [];
    const bars: TimelineBar[] = sorted.map(({ reading, ongoing, start, end, realEnd }) => {
      let lane = laneEnds.findIndex((laneEnd) => laneEnd < start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(end);
      } else {
        laneEnds[lane] = end;
      }

      const days = end - start + 1;
      const authors = reading.authors.join(', ') || 'Autor desconocido';
      const from = formatDate(dayToDate(start), 'dd/MM/yyyy', this._locale, 'UTC');
      const to = formatDate(dayToDate(realEnd), 'dd/MM/yyyy', this._locale, 'UTC');
      const daysText = `${days} ${days === 1 ? 'día' : 'días'}`;

      return {
        id: reading.id,
        title: reading.title,
        authors,
        coverUrl: reading.coverUrl,
        startIdx: start - minDay,
        days,
        lane,
        ongoing,
        label: ongoing
          ? `${reading.title}, ${authors}. En curso desde el ${from} (${daysText}). Abrir detalle`
          : `${reading.title}, ${authors}. ${daysText} (${from} - ${to}). Abrir detalle`,
      };
    });

    // Días (cabecera) y meses.
    const days: TimelineDay[] = [];
    const months: TimelineMonth[] = [];
    for (let idx = 0; idx < totalDays; idx++) {
      const date = dayToDate(minDay + idx);
      days.push({
        weekday: formatDate(date, 'EEEEEE', this._locale, 'UTC'),
        day: date.getUTCDate(),
        isToday: idx === totalDays - 1,
      });

      const last = months[months.length - 1];
      if (idx === 0 || date.getUTCDate() === 1) {
        // El año se indica en el primer mes y en cada enero.
        const withYear = idx === 0 || date.getUTCMonth() === 0;
        months.push({
          label: formatDate(date, withYear ? 'MMMM y' : 'MMMM', this._locale, 'UTC'),
          startIdx: idx,
          days: 1,
        });
      } else if (last) {
        last.days++;
      }
    }

    return {
      bars,
      lanes: laneEnds.length,
      totalDays,
      todayIdx: totalDays - 1,
      months,
      days,
    };
  });

  /** Ancho (px) de la columna de un día: se ajusta al ancho disponible, con mínimo y máximo. */
  protected readonly dayWidth = computed(() => {
    const total = this.model().totalDays;
    if (total === 0) return MIN_DAY_WIDTH;
    const fit = this._viewportWidth() / total;
    return Math.min(MAX_DAY_WIDTH, Math.max(MIN_DAY_WIDTH, fit));
  });

  protected readonly canvasWidth = computed(() => this.model().totalDays * this.dayWidth());

  protected readonly bodyHeight = computed(() => {
    const lanes = this.model().lanes;
    return BODY_PADDING * 2 + lanes * BAR_HEIGHT + Math.max(0, lanes - 1) * LANE_GAP;
  });

  constructor() {
    // Mide el ancho disponible y lo mantiene al día cuando cambia el tamaño de la ventana.
    effect((onCleanup) => {
      const element = this._viewport()?.nativeElement;
      if (!element) return;

      this._viewportWidth.set(element.clientWidth);
      const observer = new ResizeObserver(() => this._viewportWidth.set(element.clientWidth));
      observer.observe(element);
      onCleanup(() => observer.disconnect());
    });

    // Cuando cambian las lecturas, la gráfica se coloca al final (hoy), que es lo más reciente.
    effect(() => {
      this.model();
      const element = this._viewport()?.nativeElement;
      if (!element) return;

      untracked(() => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            element.scrollLeft = element.scrollWidth;
          }),
        );
      });
    });

    // Calcula el color de cada portada que todavía no se haya analizado.
    effect(() => {
      const bars = this.model().bars;
      untracked(() => {
        for (const bar of bars) {
          if (bar.coverUrl && !this._requestedColors.has(bar.coverUrl)) {
            this._requestedColors.add(bar.coverUrl);
            void this._loadColor(bar.coverUrl, bar.title);
          }
        }
      });
    });
  }

  /**
   * Color de la barra. Sin portada se usa un color estable derivado del título; con portada, el
   * suyo cuando está calculado (`null` mientras tanto: la barra se pinta con el color neutro).
   */
  protected colorOf(bar: TimelineBar): CoverColor | null {
    if (!bar.coverUrl) return fallbackCoverColor(bar.title);
    return this._colors()[bar.coverUrl] ?? null;
  }

  protected barLeft(bar: TimelineBar): number {
    return bar.startIdx * this.dayWidth() + 1;
  }

  protected barWidth(bar: TimelineBar): number {
    return Math.max(4, bar.days * this.dayWidth() - 2);
  }

  protected barTop(bar: TimelineBar): number {
    return BODY_PADDING + bar.lane * (BAR_HEIGHT + LANE_GAP);
  }

  /** Barras estrechas: solo se muestra la miniatura. */
  protected isCompact(bar: TimelineBar): boolean {
    return this.barWidth(bar) < MIN_TEXT_BAR_WIDTH;
  }

  // ───────────── Detalle de la lectura (clic en una barra) ─────────────

  /**
   * Abre la ficha de detalle de Lecturas anuales para la lectura de la barra. "Editar" dentro de
   * la ficha (solo admin) reenvía al formulario de edición, igual que en Lecturas anuales.
   */
  protected async openDetail(bar: TimelineBar): Promise<void> {
    if (this._suppressClick) return;

    const reading = this.readings().find((r) => r.id === bar.id);
    if (!reading) return;

    let linkChanged = false;
    const ref = this._dialog.open<
      ReadingDetailModal,
      ReadingDetailModalData,
      ReadingDetailModalResult
    >(ReadingDetailModal, {
      width: '640px',
      maxWidth: '95vw',
      data: {
        reading,
        linkChanged: () => {
          linkChanged = true;
        },
      },
    });
    const result = await firstValueFrom(ref.afterClosed());

    if (result?.edit && this._authService.isAdmin()) {
      await this._openEdit(reading, linkChanged);
      return;
    }

    // Si dentro de la ficha se ha cambiado el enlace con la biblioteca, Home recarga las lecturas.
    if (linkChanged) this.readingsChanged.emit();
  }

  private async _openEdit(reading: YearlyReading, linkChanged: boolean): Promise<void> {
    let latest = reading;
    if (linkChanged) {
      // El enlace ha cambiado dentro de la ficha: se parte de la lectura ya actualizada.
      try {
        const all = await this._yearlyReadingSrv.getAll();
        latest = all.find((r) => r.id === reading.id) ?? reading;
      } catch (err) {
        console.error(err);
      }
    }

    const ref = this._dialog.open(YearlyReadingsFormModal, {
      width: '560px',
      disableClose: true,
      data: { year: latest.year, reading: latest } satisfies YearlyReadingsFormModalData,
    });
    const updated = await firstValueFrom(ref.afterClosed());
    if (updated || linkChanged) this.readingsChanged.emit();
  }

  // ───────────── Arrastre con el ratón (en táctil se usa el scroll nativo) ─────────────

  protected onPointerDown(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const element = this._viewport()?.nativeElement;
    if (!element) return;
    this._drag = {
      startX: event.clientX,
      startScroll: element.scrollLeft,
      pointerId: event.pointerId,
      active: false,
    };
  }

  protected onPointerMove(event: PointerEvent): void {
    const drag = this._drag;
    const element = this._viewport()?.nativeElement;
    if (!drag || !element) return;

    const delta = event.clientX - drag.startX;
    if (!drag.active) {
      if (Math.abs(delta) < DRAG_THRESHOLD_PX) return;
      drag.active = true;
      element.setPointerCapture(drag.pointerId);
      this.dragging.set(true);
    }
    element.scrollLeft = drag.startScroll - delta;
  }

  protected endDrag(): void {
    const drag = this._drag;
    const element = this._viewport()?.nativeElement;
    if (drag?.active) {
      if (element?.hasPointerCapture(drag.pointerId)) {
        element.releasePointerCapture(drag.pointerId);
      }
      // El clic que el navegador pueda generar al soltar tras arrastrar no debe abrir el detalle.
      this._suppressClick = true;
      setTimeout(() => (this._suppressClick = false), 0);
    }
    this._drag = null;
    this.dragging.set(false);
  }

  private async _loadColor(url: string, title: string): Promise<void> {
    const color = (await extractCoverColor(url)) ?? fallbackCoverColor(title);
    this._colors.update((colors) => ({ ...colors, [url]: color }));
  }
}
