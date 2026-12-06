import { BreakpointObserver } from '@angular/cdk/layout';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  CoverViewerDialog,
  CoverViewerDialogData,
} from '../shared/components/cover-viewer-dialog/cover-viewer-dialog';

/** Mismo punto de corte móvil que el resto de la app (767px). */
const MOBILE_QUERY = '(max-width: 767px)';

export interface CoverViewerInput {
  /** URL de la portada. Si viene vacía no se abre nada. */
  coverUrl?: string | null;
  title: string;
  subtitle?: string;
}

/**
 * Abre el visor de portada ("Ver portada" de los menús contextuales). En móvil ocupa toda la
 * pantalla, como el resto de modales de la aplicación.
 */
@Injectable({ providedIn: 'root' })
export class CoverViewerService {
  private readonly _dialog = inject(MatDialog);
  private readonly _breakpoints = inject(BreakpointObserver);

  open(input: CoverViewerInput): void {
    const coverUrl = input.coverUrl?.trim();
    if (!coverUrl) return;

    const fullscreen = this._breakpoints.isMatched(MOBILE_QUERY);

    this._dialog.open<CoverViewerDialog, CoverViewerDialogData>(CoverViewerDialog, {
      data: {
        coverUrl,
        title: input.title,
        subtitle: input.subtitle,
        fullscreen,
      },
      autoFocus: false,
      ...(fullscreen
        ? { width: '100vw', height: '100dvh', maxWidth: '100vw', maxHeight: '100dvh' }
        : { maxWidth: '95vw' }),
    });
  }
}
