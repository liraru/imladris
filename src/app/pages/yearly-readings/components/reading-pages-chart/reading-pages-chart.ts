// src/app/pages/yearly-readings/components/reading-pages-chart/reading-pages-chart.ts
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  LOCALE_ID,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DOCUMENT, formatDate, formatNumber } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { YearlyReading } from '@shared/models';
import { ThousandsPipe } from '../../../../shared/pipes/thousands.pipe';
import {
  CoverColor,
  extractCoverColor,
  fallbackCoverColor,
} from '../../../home/utils/cover-color.util';

/** Separación (px CSS) entre barras; se ajusta a un nº entero de píxeles de dispositivo. */
const BAR_GAP = 3;

/** Altura mínima (%) de una barra, para que una lectura sin páginas siga viéndose. */
const MIN_BAR_HEIGHT_PCT = 2;

/** Tarjeta del hover: ancho (px), margen con el borde de la pantalla, separación con la barra y alto estimado. */
const TIP_WIDTH = 360;
const TIP_MARGIN = 8;
const TIP_GAP = 8;
const TIP_EST_HEIGHT = 280;

/** Nº máximo de rayas del eje vertical. */
const MAX_GRID_LINES = 4;

/**
 * Si la lectura con más páginas supera en más de este factor a la segunda, el eje se corta por
 * encima de la segunda y la barra gigante se dibuja truncada (con su cifra visible).
 */
const CAP_RATIO = 1.8;

/** Miniaturas de portada en la punta de las barras: columna mínima para mostrarlas y anchos (px CSS). */
const THUMB_MIN_COLUMN = 24;
const THUMB_MAX_WIDTH = 36;
const THUMB_SIDE_PADDING = 4;

/** Ancho mínimo (px CSS) de un grupo de mes para escribir su nombre debajo. */
const MONTH_LABEL_MIN_WIDTH = 20;

const MS_PER_DAY = 86_400_000;

/** yyyy-MM-dd → nº de día absoluto (días desde 1970, sin influencia de zonas horarias). */
function dayNumber(value: string): number {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

/** Nº de día absoluto → Date a medianoche UTC (se formatea siempre con la zona 'UTC'). */
function dayToDate(day: number): Date {
  return new Date(day * MS_PER_DAY);
}

/**
 * Paso "redondo" (1, 2 o 5 × 10ⁿ) más pequeño con el que `target` cabe en `MAX_GRID_LINES` rayas
 * o menos.
 */
function niceStep(target: number): number {
  if (target <= 0) return 1;
  const exponent = Math.floor(Math.log10(target));
  for (const e of [exponent - 1, exponent, exponent + 1]) {
    for (const multiplier of [1, 2, 5]) {
      const step = multiplier * 10 ** e;
      if (Math.ceil(target / step) <= MAX_GRID_LINES) return step;
    }
  }
  return 10 ** (exponent + 1);
}

interface ChartBar {
  id: number;
  title: string;
  authors: string;
  coverUrl: string;
  pages: number;
  /** Mes de la fecha de fin (yyyy-MM) y su nombre abreviado, para las marcas bajo el gráfico. */
  monthKey: string;
  monthLabel: string;
  /** Textos para la tarjeta del hover (los mismos que en la cronología de la home). */
  startText: string;
  endText: string;
  daysText: string;
  avgText: string | null;
  /** Texto accesible de la barra. */
  label: string;
}

interface ChartItem {
  bar: ChartBar;
  /** Ancho de la columna (px CSS); null = aún sin medir el contenedor. */
  width: number | null;
  /** Color sacado de la portada (null mientras se calcula). */
  color: CoverColor | null;
  /** Altura de la barra (%) respecto al máximo del eje. */
  heightPct: number;
  /** true si la lectura supera el máximo del eje (barra cortada). */
  truncated: boolean;
}

interface ChartAxis {
  /** Páginas que representa el borde superior del gráfico. */
  max: number;
  /** Páginas de cada raya, de abajo arriba (la última coincide con `max`). */
  values: number[];
  /** true si el eje se ha cortado por encima de la segunda lectura más larga. */
  capped: boolean;
}

interface ChartAverage {
  value: number;
  /** Posición de la línea (%) sobre el alto del gráfico. */
  pct: number;
}

interface ChartMonth {
  label: string;
  /** Ancho (px CSS) del grupo: columnas del mes + separaciones entre ellas. */
  width: number;
}

interface ChartTip {
  bar: ChartBar;
  left: number;
  top: number;
  width: number;
  above: boolean;
}

/**
 * Gráfico de barras con las páginas de cada lectura COMPLETA del año. Cada barra toma su color de
 * la portada (mismo cálculo que la cronología de la home) y muestra la misma tarjeta que las
 * barras de esa cronología: al pasar el ratón en escritorio y al tocar la barra en móvil.
 *
 * · Eje con números redondos. Si una lectura destaca muchísimo sobre el resto, el eje se corta y
 *   esa barra se dibuja truncada con su cifra encima.
 * · Línea de media de páginas por lectura.
 * · Con columnas suficientemente anchas, la portada va como miniatura en la punta de la barra; si
 *   no caben, la portada va difuminada dentro de la barra.
 * · Marcas de mes bajo la base, según la fecha de fin de cada lectura.
 *
 * Ocupa el 100 % del ancho de su contenedor y no tiene márgenes laterales: así su primera barra
 * queda alineada con el borde izquierdo de la primera portada de la galería y su última barra con
 * el borde derecho de la última columna. Por eso el eje vertical no tiene columna propia: las
 * páginas de cada raya se escriben sobre la propia raya, dentro del gráfico.
 */
@Component({
  selector: 'app-reading-pages-chart',
  imports: [MatIconModule, ThousandsPipe],
  templateUrl: './reading-pages-chart.html',
  styleUrl: './reading-pages-chart.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class ReadingPagesChart {
  private readonly _locale = inject(LOCALE_ID);
  private readonly _document = inject(DOCUMENT);
  private readonly _destroyRef = inject(DestroyRef);

  /** Lecturas del año, en el orden en que se quieren pintar. Solo se usan las que tienen fecha de fin. */
  readonly readings = input<YearlyReading[]>([]);

  private readonly _plot = viewChild<ElementRef<HTMLElement>>('plot');

  /** Ancho disponible del gráfico (px CSS) y densidad de píxeles, medidos con ResizeObserver. */
  private readonly _plotWidth = signal(0);
  private readonly _dpr = signal(1);

  /** Colores ya calculados, por URL de portada. */
  private readonly _colors = signal<Record<string, CoverColor>>({});
  private readonly _requestedColors = new Set<string>();

  /** Tarjeta que se muestra al pasar el ratón (escritorio) o al tocar una barra (móvil); null = oculta. */
  protected readonly tip = signal<ChartTip | null>(null);

  protected readonly bars = computed<ChartBar[]>(() => {
    const completed = this.readings().filter((reading) => !!reading.endDate);

    return completed.map((reading) => {
      const pages = reading.pages ?? 0;
      const authors = reading.authors.join(', ') || 'Autor desconocido';

      const end = dayNumber(reading.endDate as string);
      const hasStart = !!reading.startDate;
      const start = hasStart ? dayNumber(reading.startDate) : end;
      const days = Math.max(1, end - start + 1);

      const startText = hasStart
        ? formatDate(dayToDate(start), 'dd/MM/yyyy', this._locale, 'UTC')
        : '—';
      const endText = formatDate(dayToDate(end), 'dd/MM/yyyy', this._locale, 'UTC');
      const daysText = hasStart ? `${days} ${days === 1 ? 'día' : 'días'}` : '—';
      const avgText =
        hasStart && pages > 0
          ? `${formatNumber(Math.round(pages / days), this._locale, '1.0-0')} págs./día`
          : null;

      return {
        id: reading.id,
        title: reading.title,
        authors,
        coverUrl: reading.coverUrl,
        pages,
        monthKey: (reading.endDate as string).slice(0, 7),
        monthLabel: formatDate(dayToDate(end), 'MMM', this._locale, 'UTC')
          .replace('.', '')
          .slice(0, 3),
        startText,
        endText,
        daysText,
        avgText,
        label: `${reading.title}, ${authors}. ${formatNumber(pages, this._locale, '1.0-0')} páginas`,
      };
    });
  });

  /**
   * Eje vertical con números redondos. Si la lectura más larga supera en más de `CAP_RATIO` a la
   * segunda, el eje se corta un poco por encima de la segunda y la más larga se dibuja truncada;
   * si no, el eje llega hasta la más larga.
   */
  protected readonly axis = computed<ChartAxis>(() => {
    const pages = this.bars()
      .map((bar) => bar.pages)
      .filter((value) => value > 0)
      .sort((a, b) => b - a);
    if (pages.length === 0) return { max: 0, values: [], capped: false };

    const top = pages[0];
    const second = pages[1] ?? top;
    const capped = pages.length > 1 && top > second * CAP_RATIO;

    const target = capped ? second * 1.1 : top;
    const step = niceStep(target);
    const max = Math.max(step, Math.ceil(target / step) * step);
    const values = Array.from({ length: Math.round(max / step) }, (_, i) => (i + 1) * step);

    return { max, values, capped };
  });

  /** Media de páginas por lectura (solo con 2 o más lecturas con páginas). */
  protected readonly average = computed<ChartAverage | null>(() => {
    const withPages = this.bars().filter((bar) => bar.pages > 0);
    const axis = this.axis();
    if (withPages.length < 2 || axis.max <= 0) return null;

    const value = Math.round(withPages.reduce((sum, bar) => sum + bar.pages, 0) / withPages.length);
    return { value, pct: Math.min(100, (value / axis.max) * 100) };
  });

  protected readonly ariaLabel = computed(
    () => `Gráfico con las páginas de las ${this.bars().length} lecturas completadas del año`,
  );

  /**
   * Separación entre columnas (px CSS) ajustada a un nº entero de píxeles de dispositivo, para que
   * el navegador no la redondee de forma distinta entre barras.
   */
  protected readonly gap = computed(() => {
    const dpr = this._dpr();
    return Math.max(1, Math.round(BAR_GAP * dpr)) / dpr;
  });

  /**
   * Ancho (px CSS) de cada columna, calculado en píxeles de dispositivo ENTEROS: todas miden `base`
   * y el sobrante se reparte de uno en uno. La suma (columnas + separaciones) es exactamente el
   * ancho del contenedor, así que la última barra llega justo hasta el margen derecho.
   */
  protected readonly colWidths = computed<number[]>(() => {
    const n = this.bars().length;
    const width = this._plotWidth();
    const dpr = this._dpr();
    if (n === 0 || width <= 0) return [];

    const gapDev = Math.max(1, Math.round(BAR_GAP * dpr));
    const available = Math.floor(width * dpr) - gapDev * (n - 1);
    const raw = Math.floor(available / n);
    const base = Math.max(1, raw);
    const extra = raw >= 1 ? available - raw * n : 0;

    return Array.from(
      { length: n },
      (_, i) => (base + Math.floor(((i + 1) * extra) / n) - Math.floor((i * extra) / n)) / dpr,
    );
  });

  /**
   * Ancho (px CSS) de las miniaturas de portada en la punta de las barras; 0 = no se muestran
   * (las columnas son demasiado estrechas y la portada va difuminada dentro de la barra).
   */
  protected readonly thumbWidth = computed(() => {
    const widths = this.colWidths();
    if (widths.length === 0) return 0;

    const narrowest = Math.min(...widths);
    if (narrowest < THUMB_MIN_COLUMN) return 0;
    return Math.min(THUMB_MAX_WIDTH, Math.floor(narrowest) - THUMB_SIDE_PADDING);
  });

  protected readonly items = computed<ChartItem[]>(() => {
    const colors = this._colors();
    const widths = this.colWidths();
    const axis = this.axis();

    return this.bars().map((bar, index) => ({
      bar,
      width: widths[index] ?? null,
      // Sin portada se usa un color estable derivado del título; con portada, el suyo cuando
      // está calculado (null mientras tanto: la barra se pinta con el color neutro).
      color: bar.coverUrl ? (colors[bar.coverUrl] ?? null) : fallbackCoverColor(bar.title),
      heightPct:
        bar.pages > 0 && axis.max > 0
          ? Math.min(100, Math.max(MIN_BAR_HEIGHT_PCT, (bar.pages / axis.max) * 100))
          : MIN_BAR_HEIGHT_PCT,
      truncated: axis.max > 0 && bar.pages > axis.max,
    }));
  });

  /**
   * Marcas de mes bajo el gráfico: las lecturas consecutivas con el mismo mes de fin forman un
   * grupo cuyo ancho es el de sus columnas más las separaciones. El nombre solo se escribe si cabe.
   */
  protected readonly months = computed<ChartMonth[]>(() => {
    const items = this.items();
    if (items.length === 0 || items.some((item) => item.width === null)) return [];

    const gap = this.gap();
    const groups: { key: string; label: string; width: number }[] = [];
    for (const item of items) {
      const width = item.width ?? 0;
      const last = groups[groups.length - 1];
      if (last && last.key === item.bar.monthKey) {
        last.width += gap + width;
      } else {
        groups.push({ key: item.bar.monthKey, label: item.bar.monthLabel, width });
      }
    }

    return groups.map((group) => ({
      label: group.width >= MONTH_LABEL_MIN_WIDTH ? group.label : '',
      width: group.width,
    }));
  });

  constructor() {
    // Mide el gráfico (y la densidad de píxeles) al pintarse y cada vez que cambia de tamaño o de zoom.
    effect((onCleanup) => {
      const plot = this._plot()?.nativeElement;
      if (!plot) return;

      const view = this._document.defaultView;
      const measure = () => {
        this._plotWidth.set(plot.getBoundingClientRect().width);
        this._dpr.set(view?.devicePixelRatio || 1);
      };

      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(plot);
      onCleanup(() => observer.disconnect());
    });

    // Calcula el color de cada portada que todavía no se haya analizado.
    effect(() => {
      const bars = this.bars();
      untracked(() => {
        for (const bar of bars) {
          if (bar.coverUrl && !this._requestedColors.has(bar.coverUrl)) {
            this._requestedColors.add(bar.coverUrl);
            void this._loadColor(bar.coverUrl, bar.title);
          }
        }
      });
    });

    // En móvil la tarjeta es `fixed`: al hacer scroll (de la página o de cualquier contenedor) se
    // quedaría descolocada, así que se cierra.
    const view = this._document.defaultView;
    if (view) {
      const onScroll = () => {
        if (!this._canHover()) this.hideTip();
      };
      view.addEventListener('scroll', onScroll, { capture: true, passive: true });
      this._destroyRef.onDestroy(() =>
        view.removeEventListener('scroll', onScroll, { capture: true }),
      );
    }
  }

  // ───────────── Tarjeta de la barra ─────────────

  /** true si el dispositivo tiene un puntero con hover real (ratón); en táctil la tarjeta sale al tocar. */
  private _canHover(): boolean {
    return this._document.defaultView?.matchMedia('(hover: hover)').matches ?? false;
  }

  /** Escritorio: la tarjeta aparece al pasar el ratón por la barra. */
  protected showTip(bar: ChartBar, event: MouseEvent): void {
    if (!this._canHover()) return;
    this._placeTip(bar, event);
  }

  /**
   * Móvil: tocar una barra muestra su tarjeta; tocar la misma barra otra vez la oculta. En
   * escritorio no hace nada (ya sale con el hover).
   */
  protected toggleTip(bar: ChartBar, event: MouseEvent): void {
    if (this._canHover()) return;

    if (this.tip()?.bar.id === bar.id) {
      this.hideTip();
      return;
    }
    this._placeTip(bar, event);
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

  /** Un toque fuera de las barras cierra la tarjeta (en móvil no hay `mouseleave` fiable). */
  protected onDocumentClick(event: Event): void {
    if (!this.tip()) return;
    const target = event.target as Element | null;
    if (target?.closest('.chart__col')) return;
    this.hideTip();
  }

  private _placeTip(bar: ChartBar, event: MouseEvent): void {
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

  private _tipLeft(pointerX: number, width: number): number {
    const viewportWidth = this._document.documentElement.clientWidth;
    const max = Math.max(TIP_MARGIN, viewportWidth - width - TIP_MARGIN);
    return Math.min(max, Math.max(TIP_MARGIN, pointerX - width / 2));
  }

  private async _loadColor(url: string, title: string): Promise<void> {
    const color = (await extractCoverColor(url)) ?? fallbackCoverColor(title);
    this._colors.update((colors) => ({ ...colors, [url]: color }));
  }
}
