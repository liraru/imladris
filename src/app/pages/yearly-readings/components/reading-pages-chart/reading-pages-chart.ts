// src/app/pages/yearly-readings/components/reading-pages-chart/reading-pages-chart.ts
import {
  ChangeDetectionStrategy,
  Component,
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

interface ChartBar {
  id: number;
  title: string;
  authors: string;
  coverUrl: string;
  pages: number;
  /** Altura de la barra (%) respecto a la lectura con más páginas. */
  heightPct: number;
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
 * la portada (mismo cálculo que la cronología de la home), lleva la portada difuminada de fondo
 * y, al pasar el ratón, muestra la misma tarjeta que las barras de esa cronología.
 *
 * Ocupa el 100 % del ancho de su contenedor y no tiene márgenes laterales: así su primera barra
 * queda alineada con el borde izquierdo de la primera portada de la galería y su última barra con
 * el borde derecho de la última columna.
 */
@Component({
  selector: 'app-reading-pages-chart',
  imports: [MatIconModule, ThousandsPipe],
  templateUrl: './reading-pages-chart.html',
  styleUrl: './reading-pages-chart.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingPagesChart {
  private readonly _locale = inject(LOCALE_ID);
  private readonly _document = inject(DOCUMENT);

  /** Lecturas del año, en el orden en que se quieren pintar. Solo se usan las que tienen fecha de fin. */
  readonly readings = input<YearlyReading[]>([]);

  private readonly _plot = viewChild<ElementRef<HTMLElement>>('plot');

  /** Ancho disponible del gráfico (px CSS) y densidad de píxeles, medidos con ResizeObserver. */
  private readonly _plotWidth = signal(0);
  private readonly _dpr = signal(1);

  /** Colores ya calculados, por URL de portada. */
  private readonly _colors = signal<Record<string, CoverColor>>({});
  private readonly _requestedColors = new Set<string>();

  /** Tarjeta que se muestra al pasar el ratón por una barra (null = oculta). */
  protected readonly tip = signal<ChartTip | null>(null);

  protected readonly bars = computed<ChartBar[]>(() => {
    const completed = this.readings().filter((reading) => !!reading.endDate);
    const maxPages = completed.reduce((max, reading) => Math.max(max, reading.pages ?? 0), 0);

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
        heightPct:
          maxPages > 0
            ? Math.max(MIN_BAR_HEIGHT_PCT, (pages / maxPages) * 100)
            : MIN_BAR_HEIGHT_PCT,
        startText,
        endText,
        daysText,
        avgText,
        label: `${reading.title}, ${authors}. ${formatNumber(pages, this._locale, '1.0-0')} páginas`,
      };
    });
  });

  protected readonly maxPages = computed(() =>
    this.bars().reduce((max, bar) => Math.max(max, bar.pages), 0),
  );

  /** Fecha de fin de la primera y de la última barra tal como se pintan (extremos de la leyenda). */
  protected readonly firstEndText = computed(() => this.bars()[0]?.endText ?? '');
  protected readonly lastEndText = computed(
    () => this.bars()[this.bars().length - 1]?.endText ?? '',
  );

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

  protected readonly items = computed<ChartItem[]>(() => {
    const colors = this._colors();
    const widths = this.colWidths();
    return this.bars().map((bar, index) => ({
      bar,
      width: widths[index] ?? null,
      // Sin portada se usa un color estable derivado del título; con portada, el suyo cuando
      // está calculado (null mientras tanto: la barra se pinta con el color neutro).
      color: bar.coverUrl ? (colors[bar.coverUrl] ?? null) : fallbackCoverColor(bar.title),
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
  }

  // ───────────── Tarjeta del hover (solo con ratón; en táctil no se muestra) ─────────────

  protected showTip(bar: ChartBar, event: MouseEvent): void {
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

  private async _loadColor(url: string, title: string): Promise<void> {
    const color = (await extractCoverColor(url)) ?? fallbackCoverColor(title);
    this._colors.update((colors) => ({ ...colors, [url]: color }));
  }
}
