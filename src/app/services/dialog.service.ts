import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import {
  ConfirmDialog,
  ConfirmDialogData,
} from '../shared/components/confirm-dialog/confirm-dialog';

/** Datos de un aviso informativo (un único botón). */
export type AlertDialogData = Pick<ConfirmDialogData, 'title' | 'message'> & {
  /** Texto del botón; por defecto "Entendido". */
  confirmText?: string;
};

/**
 * Sustituye a `confirm()` y `alert()` nativos del navegador por modales propias de la app.
 * Cerrar la modal sin pulsar aceptar (clic fuera, Escape) cuenta como cancelar.
 */
@Injectable({ providedIn: 'root' })
export class DialogService {
  private readonly _dialog = inject(MatDialog);

  /** Pide confirmación al usuario. Devuelve `true` si acepta y `false` si cancela o cierra la modal. */
  async confirm(data: ConfirmDialogData): Promise<boolean> {
    const ref = this._dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      width: '420px',
      maxWidth: '95vw',
      data,
    });
    return (await firstValueFrom(ref.afterClosed())) ?? false;
  }

  /** Muestra un aviso con un único botón y espera a que el usuario lo cierre. */
  async alert(data: AlertDialogData): Promise<void> {
    const ref = this._dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      width: '420px',
      maxWidth: '95vw',
      data: { ...data, confirmText: data.confirmText ?? 'Entendido', hideCancel: true },
    });
    await firstValueFrom(ref.afterClosed());
  }
}
