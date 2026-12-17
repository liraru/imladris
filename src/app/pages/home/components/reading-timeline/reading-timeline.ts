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
import { DOCUMENT, formatDate, formatNumber } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ROUTES } from '@shared/constants';
import { YearlyReading } from '@shared/models';
import { AuthService } from '../../../../services/auth.service';
import { YearlyReadingService } from '../../../../services/yearly-reading.service';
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
const BAR_HEIGHT = 44;
const LANE_GAP = 8;
const BODY_PADDING = 12;

/** Separación horizontal mínima (px) entre dos elementos de la misma fila. */
const LANE_X_GAP = 8;

/** Texto dentro de la barra: ancho máximo estimado que se intenta mostrar y márgenes (px). */
const MAX_INSIDE_TEXT = 240;
const INSIDE_PADDING = 36;

/** Etiqueta fuera de la barra (barras cortas): ancho máximo y separación con la barra (px). */
const MAX_OUTSIDE_LABEL = 260;
const LABEL_GAP = 8;

/** Franja de portada difuminada al final de la barra: ancho mínimo para mostrarla y máximo (px). */
const MIN_ART_WIDTH = 70;
const MAX_ART_WIDTH = 224;

/** Tarjeta del hover: ancho (px), margen con el borde de la pantalla, separación con la barra y alto estimado. */
const TIP_WIDTH = 360;
const TIP_MARGIN = 8;
const TIP_GAP = 8;
const TIP_EST_HEIGHT = 280;

/** Desplazamiento (px) a partir del cual un clic sostenido con el ratón pasa a ser arrastre. */
const DRAG_THRESHOLD_PX = 4;

/**
 * Barra de desplazamiento propia, estilo Android: aparece al deslizar y, cuando se deja de mover,
 * espera `SCROLLBAR_HOLD_MS` antes de empezar a desvanecerse (el fundido lo hace el CSS).
 * `MIN_THUMB_WIDTH` es el ancho mínimo (px) del pulgar cuando la gráfica es muy larga.
 */
const SCROLLBAR_HOLD_MS = 700;
const MIN_THUMB_WIDTH = 28;
const THUMB_VISIBLE_CLASS = 'timeline__scrollbar-thumb--visible';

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

/** Ancho aproximado (px) que ocupa el título y el autor de una barra con la tipografía de la gráfica. */
function estimateTextWidth(bar: TimelineBar): number {
  return Math.max(bar.title.length * 7.2, bar.authors.length * 5.8);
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
  /** true si la lectura no tiene fecha de fin: la barra llega hasta hoy. */
  ongoing: boolean;
  /** Textos para la tarjeta del hover. */
  startText: string;
  endText: string;
  daysText: string;
  /** Media de páginas por día (solo lecturas finalizadas con páginas conocidas); null si no se sabe. */
  avgText: string | null;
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
  totalDays: number;
  todayIdx: number;
  months: TimelineMonth[];
  days: TimelineDay[];
}

const EMPTY_MODEL: TimelineModel = {
  bars: [],
  totalDays: 0,
  todayIdx: 0,
  months: [],
  days: [],
};

/** Dónde va el título/autor de una barra: dentro, o fuera (antes/después) si la barra es corta. */
type LabelPlacement = 'inside' | 'before' | 'after';

/**
 * Una colocación posible de una barra (con su etiqueta externa, si la lleva): el tramo horizontal
 * que ocupa el conjunto (`x0`–`x1`, en px) y dónde queda la etiqueta.
 */
interface PlacementOption {
  label: LabelPlacement;
  labelLeft: number;
  x0: number;
  x1: number;
}

/** Tramo horizontal ya ocupado dentro de una fila. */
interface LaneSpan {
  x0: number;
  x1: number;
}

/** Una barra ya colocada (en px) dentro de la zona de barras. */
interface TimelineItem {
  bar: TimelineBar;
  /** Posición y tamaño del contenedor (barra + etiqueta externa, si la hay). */
  x0: number;
  width: number;
  top: number;
  /** Posición de la barra y de la etiqueta dentro del contenedor. */
  barLeft: number;
  barWidth: number;
  label: LabelPlacement;
  labelLeft: number;
  labelWidth: number;
  /** Ancho de la portada difuminada (0 = sin portada en la barra). */
  artWidth: number;
}

interface TimelineLayout {
  items: TimelineItem[];
  lanes: number;
}

interface TimelineTip {
  bar: TimelineBar;
  left: number;
  top: number;
  width: number;
  above: boolean;
}

/** true si el tramo `option` cabe en la fila sin pisar (ni quedar pegado a) ningún tramo ya ocupado. */
function fitsInLane(lane: LaneSpan[], option: PlacementOption): boolean {
  return lane.every(
    (span) => option.x1 + LANE_X_GAP <= span.x0 || span.x1 + LANE_X_GAP <= option.x0,
  );
}

/**
 * Reparte las barras en filas. Se colocan por orden de inicio y, para cada una, se busca la primera
 * fila en la que quepa alguna de sus colocaciones posibles (barra + etiqueta externa).
 *
 * `compact` decide qué colocación se prefiere cuando caben varias en la misma fila:
 * - `false`: la de preferencia clásica (etiqueta a la derecha, luego a la izquierda).
 * - `true`: la que menos se extiende hacia la derecha, es decir, la etiqueta a la izquierda. Así el
 *   lado derecho de la fila queda libre para las barras siguientes (que empiezan más tarde) y se
 *   alternan etiquetas a izquierda y derecha en lugar de bloquear la fila con la primera.
 */
function packTimeline(
  bars: TimelineBar[],
  dayW: number,
  canvas: number,
  compact: boolean,
): TimelineLayout {
  // Tramos ocupados de cada fila (el orden de colocación no es monótono en x, así que no basta
  // con recordar dónde termina el último elemento de la fila).
  const lanes: LaneSpan[][] = [];
  const items: TimelineItem[] = [];

  // `bars` ya viene ordenado por fecha de inicio (y por id en caso de empate).
  for (const bar of bars) {
    const barLeft = bar.startIdx * dayW + 1;
    const barWidth = Math.max(4, bar.days * dayW - 2);
    const barRight = barLeft + barWidth;
    const textWidth = estimateTextWidth(bar);
    const insideNeeded = Math.min(textWidth, MAX_INSIDE_TEXT) + INSIDE_PADDING;

    let labelWidth = 0;
    let artWidth = 0;
    let options: PlacementOption[];

    if (barWidth >= insideNeeded) {
      // Portada difuminada solo en el espacio que sobra a la derecha del texto.
      const spare = barWidth - insideNeeded;
      artWidth = bar.coverUrl && spare >= MIN_ART_WIDTH ? Math.min(spare, MAX_ART_WIDTH) : 0;
      options = [{ label: 'inside', labelLeft: 0, x0: barLeft, x1: barRight }];
    } else {
      labelWidth = Math.min(textWidth, MAX_OUTSIDE_LABEL);
      const afterLeft = barRight + LABEL_GAP;
      const beforeLeft = barLeft - LABEL_GAP - labelWidth;

      const after: PlacementOption = {
        label: 'after',
        labelLeft: afterLeft,
        x0: barLeft,
        x1: afterLeft + labelWidth,
      };
      const before: PlacementOption = {
        label: 'before',
        labelLeft: beforeLeft,
        x0: beforeLeft,
        x1: barRight,
      };

      // Un lado solo es válido si la etiqueta cabe dentro de la gráfica. Si no cabe por ninguno,
      // se usa la derecha (la etiqueta queda recortada por el borde, como siempre).
      const fitsAfter = afterLeft + labelWidth <= canvas;
      const fitsBefore = beforeLeft >= 0;
      if (fitsAfter && fitsBefore) options = [after, before];
      else if (fitsBefore) options = [before];
      else options = [after];

      // Barra corta: la portada ocupa toda la barra.
      artWidth = bar.coverUrl ? barWidth : 0;
    }

    // Entre las colocaciones válidas de una fila se elige la preferida (ver `compact`).
    const pick = (candidates: PlacementOption[]): PlacementOption | null => {
      let best: PlacementOption | null = null;
      for (const option of candidates) {
        if (!best || (compact && option.x1 < best.x1)) best = option;
      }
      return best;
    };

    // Primera fila en la que quepa alguna de las colocaciones.
    let lane = -1;
    let chosen = pick(options) as PlacementOption;
    for (let i = 0; i < lanes.length; i++) {
      const fitting = pick(options.filter((option) => fitsInLane(lanes[i], option)));
      if (fitting) {
        lane = i;
        chosen = fitting;
        break;
      }
    }
    if (lane === -1) {
      lane = lanes.length;
      lanes.push([]);
    }
    lanes[lane].push({ x0: chosen.x0, x1: chosen.x1 });

    items.push({
      bar,
      x0: chosen.x0,
      width: chosen.x1 - chosen.x0,
      top: BODY_PADDING + lane * (BAR_HEIGHT + LANE_GAP),
      barLeft: barLeft - chosen.x0,
      barWidth,
      label: chosen.label,
      labelLeft: chosen.label === 'inside' ? 0 : chosen.labelLeft - chosen.x0,
      labelWidth,
      artWidth,
    });
  }

  return { items, lanes: lanes.length };
}

@Component({
  selector: 'app-reading-timeline',
  imports: [RouterLink, MatIconModule],
  templateUrl: './reading-timeline.html',
  styleUrl: './reading-timeline.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingTimeline {
  private readonly _locale = inject(LOCALE_ID);
  private readonly _document = inject(DOCUMENT);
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
  private readonly _thumb = viewChild<ElementRef<HTMLElement>>('thumb');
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

  /** Tarjeta pequeña que se muestra al pasar el ratón por una barra (null = oculta). */
  protected readonly tip = signal<TimelineTip | null>(null);

  /** Barras, meses y días de la gráfica (sin posición: eso lo calcula `layout`). */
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

    const sorted = [...items].sort((a, b) => a.start - b.start || a.reading.id - b.reading.id);
    const bars: TimelineBar[] = sorted.map(({ reading, ongoing, start, end, realEnd }) => {
      const days = end - start + 1;
      const authors = reading.authors.join(', ') || 'Autor desconocido';
      const from = formatDate(dayToDate(start), 'dd/MM/yyyy', this._locale, 'UTC');
      const to = formatDate(dayToDate(realEnd), 'dd/MM/yyyy', this._locale, 'UTC');
      const daysText = `${days} ${days === 1 ? 'día' : 'días'}`;

      // Media de páginas por día: solo en lecturas finalizadas (se asume leído el total de páginas).
      const pages = reading.pages ?? 0;
      const avgText =
        !ongoing && pages > 0
          ? `${formatNumber(Math.round(pages / days), this._locale, '1.0-0')} págs./día`
          : null;

      return {
        id: reading.id,
        title: reading.title,
        authors,
        coverUrl: reading.coverUrl,
        startIdx: start - minDay,
        days,
        ongoing,
        startText: from,
        endText: ongoing ? 'En curso' : to,
        daysText,
        avgText,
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

  /**
   * Colocación de las barras en px. Una barra con sitio suficiente lleva el título y el autor
   * dentro; una barra corta los lleva fuera: a la derecha o a la izquierda de la barra.
   *
   * El reparto en filas reserva también el espacio de esa etiqueta externa. Se calculan dos
   * repartos (`packTimeline`): el compacto, que prefiere la etiqueta a la izquierda para dejar
   * libre el lado derecho de la fila a las barras siguientes, y el clásico, con la etiqueta a la
   * derecha siempre que cabe. Se usa el que necesite menos filas y, a igualdad, el clásico.
   */
  protected readonly layout = computed<TimelineLayout>(() => {
    const bars = this.model().bars;
    const dayW = this.dayWidth();
    const canvas = this.canvasWidth();

    const compact = packTimeline(bars, dayW, canvas, true);
    const classic = packTimeline(bars, dayW, canvas, false);
    return compact.lanes < classic.lanes ? compact : classic;
  });

  protected readonly bodyHeight = computed(() => {
    const lanes = this.layout().lanes;
    return BODY_PADDING * 2 + lanes * BAR_HEIGHT + Math.max(0, lanes - 1) * LANE_GAP;
  });

  constructor() {
    // Mide el ancho disponible y lo mantiene al día cuando cambia el tamaño de la ventana.
    effect((onCleanup) => {
      const element = this._viewport()?.nativeElement;
      if (!element) return;

      this._viewportWidth.set(element.clientWidth);
      const observer = new ResizeObserver(() => {
        this._viewportWidth.set(element.clientWidth);
        this._updateThumb();
      });
      observer.observe(element);
      onCleanup(() => observer.disconnect());
    });

    // Barra de desplazamiento propia, estilo Android: con cada scroll (ratón, rueda, trackpad,
    // táctil o teclado) se recoloca el pulgar y se hace visible; unos instantes después de parar se
    // le quita la clase y el CSS lo desvanece poco a poco. Todo se escribe directamente en el DOM
    // para no disparar la detección de cambios en cada evento.
    effect((onCleanup) => {
      const element = this._viewport()?.nativeElement;
      const thumb = this._thumb()?.nativeElement;
      if (!element || !thumb) return;

      let timer: ReturnType<typeof setTimeout> | undefined;
      const onScroll = () => {
        this._updateThumb();
        thumb.classList.add(THUMB_VISIBLE_CLASS);
        clearTimeout(timer);
        timer = setTimeout(() => thumb.classList.remove(THUMB_VISIBLE_CLASS), SCROLLBAR_HOLD_MS);
      };

      element.addEventListener('scroll', onScroll, { passive: true });
      onCleanup(() => {
        element.removeEventListener('scroll', onScroll);
        clearTimeout(timer);
        thumb.classList.remove(THUMB_VISIBLE_CLASS);
      });
    });

    // Si cambia el ancho de la gráfica, el tamaño del pulgar cambia aunque no haya scroll.
    effect(() => {
      this.canvasWidth();
      this._viewportWidth();
      untracked(() => requestAnimationFrame(() => this._updateThumb()));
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
   * Coloca el pulgar de la barra de desplazamiento propia: su ancho es proporcional a la parte
   * visible de la gráfica y su posición a `scrollLeft`. Si todo cabe sin scroll, se oculta.
   */
  private _updateThumb(): void {
    const viewport = this._viewport()?.nativeElement;
    const thumb = this._thumb()?.nativeElement;
    if (!viewport || !thumb) return;

    const track = viewport.clientWidth;
    const content = viewport.scrollWidth;
    if (content <= track + 1) {
      thumb.style.display = 'none';
      return;
    }

    const width = Math.min(track, Math.max(MIN_THUMB_WIDTH, (track * track) / content));
    const maxScroll = content - track;
    const x = (viewport.scrollLeft / maxScroll) * (track - width);

    thumb.style.display = '';
    thumb.style.width = `${width}px`;
    thumb.style.transform = `translateX(${x}px)`;
  }

  /**
   * Color de la barra. Sin portada se usa un color estable derivado del título; con portada, el
   * suyo cuando está calculado (`null` mientras tanto: la barra se pinta con el color neutro).
   */
  protected colorOf(bar: TimelineBar): CoverColor | null {
    if (!bar.coverUrl) return fallbackCoverColor(bar.title);
    return this._colors()[bar.coverUrl] ?? null;
  }

  // ───────────── Tarjeta del hover (solo con ratón; en táctil no se muestra) ─────────────

  protected showTip(bar: TimelineBar, event: MouseEvent): void {
    if (this.dragging()) return;
    if (!this._document.defaultView?.matchMedia('(hover: hover)').matches) return;

    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const viewportWidth = this._document.documentElement.clientWidth;
    const width = Math.min(TIP_WIDTH, viewportWidth - TIP_MARGIN * 2);
    const above = rect.top >= TIP_EST_HEIGHT + TIP_MARGIN * 2;

    this.tip.set({
      bar,
      width,
      above,
      left: this._tipLeft(event.clientX, width),
      top: above ? rect.top - TIP_GAP : rect.bottom + TIP_GAP,
    });
  }

  /** La tarjeta sigue al ratón en horizontal (siempre dentro de la pantalla). */
  protected moveTip(event: MouseEvent): void {
    this.tip.update((tip) =>
      tip ? { ...tip, left: this._tipLeft(event.clientX, tip.width) } : tip,
    );
  }

  protected hideTip(): void {
    this.tip.set(null);
  }

  private _tipLeft(pointerX: number, width: number): number {
    const viewportWidth = this._document.documentElement.clientWidth;
    const max = Math.max(TIP_MARGIN, viewportWidth - width - TIP_MARGIN);
    return Math.min(max, Math.max(TIP_MARGIN, pointerX - width / 2));
  }

  // ───────────── Detalle de la lectura (clic en una barra) ─────────────

  /**
   * Abre la ficha de detalle de Lecturas anuales para la lectura de la barra. "Editar" dentro de
   * la ficha (solo admin) reenvía al formulario de edición, igual que en Lecturas anuales.
   */
  protected async openDetail(bar: TimelineBar): Promise<void> {
    if (this._suppressClick) return;
    this.hideTip();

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
      this.hideTip();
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
