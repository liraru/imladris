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
  viewChild,
} from '@angular/core';
import { formatDate, formatNumber } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AuthService } from '../../../../services/auth.service';
import { ReadingProgressService } from '../../../../services/reading-progress.service';
import { toDateString } from '../../utils/date.utils';
import {
  MonthReadingsModal,
  MonthReadingsModalData,
} from '../month-readings-modal/month-readings-modal';

interface MonthBar {
  /** yyyy-MM */
  key: string;
  /** Abreviatura del mes (Ene, Feb…). */
  label: string;
  /** Mes y año con la primera letra en mayúscula (p. ej. "Noviembre 2026"). */
  title: string;
  /** Primera línea: páginas leídas; segunda: mes y año. */
  tooltip: string;
  pages: number;
  /** Altura de la barra, 0-100 (relativa al mes con más páginas). */
  heightPct: number;
  /** true para el mes en curso (todavía incompleto). */
  isCurrent: boolean;
}

/** Meses mostrados: los 11 meses completos anteriores + el mes actual. */
const MONTHS_SHOWN = 12;

/** Altura mínima (en %) de una barra con páginas, para que un mes con pocas páginas siga viéndose. */
const MIN_BAR_PCT = 4;

/** Ancho mínimo y máximo (px CSS) de cada columna y separación entre columnas (px CSS): los mismos que `reading-daily-chart`. */
const MIN_COL_WIDTH = 6;
const MAX_COL_WIDTH = 28;
const COL_GAP = 2;

const MONTH_LABELS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

@Component({
  selector: 'app-pages-by-month',
  imports: [MatProgressSpinnerModule, MatTooltipModule],
  templateUrl: './pages-by-month.html',
  styleUrl: './pages-by-month.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PagesByMonth {
  private readonly _service = inject(ReadingProgressService);
  private readonly _authService = inject(AuthService);
  private readonly _dialog = inject(MatDialog);
  private readonly _locale = inject(LOCALE_ID);

  /**
   * true → el título va fuera de la card (escritorio, como "Leyendo"); false → dentro de la card
   * (tablet y móvil, como "En cifras").
   */
  readonly titleOutside = input(false);

  /** Solo es true hasta la primera carga: las recargas posteriores no vuelven a mostrar el spinner. */
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly months = signal<MonthBar[]>([]);

  protected readonly ariaLabel = 'Páginas leídas por mes en los últimos 12 meses';

  private readonly _plot = viewChild<ElementRef<HTMLElement>>('plot');

  /** Ancho disponible del gráfico (px CSS) y densidad de píxeles, medidos con ResizeObserver. */
  private readonly _containerWidth = signal(0);
  private readonly _dpr = signal(1);

  /** Contador de peticiones: descarta respuestas antiguas si llegan tarde. */
  private _requestId = 0;

  /**
   * Separación entre columnas (px CSS), ajustada a un nº entero de píxeles de dispositivo para que
   * el navegador no la redondee de forma distinta entre barras.
   */
  protected readonly gap = computed(() => {
    const dpr = this._dpr();
    return Math.max(1, Math.round(COL_GAP * dpr)) / dpr;
  });

  /**
   * Ancho (px CSS) de cada columna, calculado en píxeles de dispositivo ENTEROS (mismo algoritmo
   * que `reading-daily-chart`): todas miden `base` y el sobrante se reparte de uno en uno, de modo
   * que la separación entre barras es idéntica en todo el gráfico.
   */
  protected readonly colWidths = computed<number[]>(() => {
    const n = this.months().length;
    const width = this._containerWidth();
    const dpr = this._dpr();
    if (n === 0) return [];

    const minDev = Math.round(MIN_COL_WIDTH * dpr);
    const maxDev = Math.round(MAX_COL_WIDTH * dpr);
    const gapDev = Math.max(1, Math.round(COL_GAP * dpr));

    // Aún sin medir el contenedor: ancho mínimo.
    if (width <= 0) return Array.from({ length: n }, () => minDev / dpr);

    const available = Math.floor(width * dpr) - gapDev * (n - 1);
    let base = Math.floor(available / n);
    let extra = available - base * n;

    if (base <= minDev) {
      base = minDev;
      extra = 0;
    } else if (base >= maxDev) {
      base = maxDev;
      extra = 0;
    }

    return Array.from(
      { length: n },
      (_, i) => (base + Math.floor(((i + 1) * extra) / n) - Math.floor((i * extra) / n)) / dpr,
    );
  });

  constructor() {
    // Recarga al iniciar/cerrar sesión (los invitados no ven las páginas de hoy) y cada vez
    // que se registra/edita/borra un avance de lectura desde cualquier punto de la app.
    effect(() => {
      const isAdmin = this._authService.isAdmin();
      this._service.progressChanged();
      void this._load(isAdmin);
    });

    // Mide el gráfico (y la densidad de píxeles) al pintarse y cada vez que cambia de tamaño o de zoom.
    effect((onCleanup) => {
      const plot = this._plot()?.nativeElement;
      if (!plot) return;

      const measure = () => {
        this._dpr.set(window.devicePixelRatio || 1);
        this._containerWidth.set(plot.clientWidth);
      };
      measure();

      const observer = new ResizeObserver(measure);
      observer.observe(plot);
      onCleanup(() => observer.disconnect());
    });
  }

  /** Clic (o Enter/Espacio) en una barra: abre la galería de libros leídos ese mes. */
  protected openMonth(month: MonthBar): void {
    // Un mes sin páginas no tiene libros que mostrar.
    if (month.pages <= 0) return;

    this._dialog.open<MonthReadingsModal, MonthReadingsModalData>(MonthReadingsModal, {
      data: { monthKey: month.key, title: month.title },
      width: '760px',
      maxWidth: '95vw',
      autoFocus: false,
    });
  }

  private async _load(isAdmin: boolean): Promise<void> {
    const requestId = ++this._requestId;
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Primer día del mes más antiguo mostrado (hace 11 meses).
      const firstMonth = new Date(today.getFullYear(), today.getMonth() - (MONTHS_SHOWN - 1), 1);
      const rawPagesByDay = await this._service.getPagesByDay(toDateString(firstMonth));
      if (requestId !== this._requestId) return;

      // Los invitados no ven las páginas de hoy (cuentan como 0 hasta el día siguiente), igual que
      // en "Leyendo" y en el mapa de calor: se ignora el día de hoy antes de sumar por mes.
      const todayKey = toDateString(today);
      const pagesByMonth: Record<string, number> = {};
      for (const [date, pages] of Object.entries(rawPagesByDay)) {
        const day = date.slice(0, 10);
        if (!isAdmin && day === todayKey) continue;
        const key = day.slice(0, 7); // yyyy-MM
        pagesByMonth[key] = (pagesByMonth[key] ?? 0) + pages;
      }

      const currentKey = todayKey.slice(0, 7);
      const bars = Array.from({ length: MONTHS_SHOWN }, (_, i) => {
        const date = new Date(today.getFullYear(), today.getMonth() - (MONTHS_SHOWN - 1) + i, 1);
        const key = toDateString(date).slice(0, 7);
        return { date, key, pages: pagesByMonth[key] ?? 0 };
      });

      const max = Math.max(0, ...bars.map((bar) => bar.pages));
      this.months.set(
        bars.map(({ date, key, pages }) => {
          const title = capitalize(formatDate(date, 'MMMM y', this._locale));
          return {
            key,
            label: MONTH_LABELS[date.getMonth()],
            title,
            // El tooltip sale del mismo `pages` con el que se calcula la altura de la barra.
            tooltip: this._tooltip(title, pages),
            pages,
            heightPct: pages > 0 && max > 0 ? Math.max(MIN_BAR_PCT, (pages / max) * 100) : 0,
            isCurrent: key === currentKey,
          };
        }),
      );
      this.error.set(null);
    } catch (err) {
      if (requestId !== this._requestId) return;
      console.error(err);
      this.error.set('No se pudieron cargar las páginas por mes.');
    } finally {
      if (requestId === this._requestId) this.loading.set(false);
    }
  }

  /** Primera línea: páginas leídas; segunda: mes y año. */
  private _tooltip(monthTitle: string, pages: number): string {
    const text =
      pages > 0
        ? `${formatNumber(pages, this._locale, '1.0-0')} página${pages === 1 ? '' : 's'} leída${pages === 1 ? '' : 's'}`
        : 'Sin páginas leídas';
    return `${text}\n${monthTitle}`;
  }
}
