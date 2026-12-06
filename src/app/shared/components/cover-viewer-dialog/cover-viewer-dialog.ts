// src/app/shared/components/cover-viewer-dialog/cover-viewer-dialog.ts
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

export interface CoverViewerDialogData {
  coverUrl: string;
  title: string;
  subtitle?: string;
  /** true en móvil: la modal ocupa toda la pantalla. */
  fullscreen: boolean;
}

@Component({
  selector: 'app-cover-viewer-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  templateUrl: './cover-viewer-dialog.html',
  styleUrl: './cover-viewer-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.cover-viewer--fullscreen]': 'data.fullscreen',
  },
})
export class CoverViewerDialog {
  private readonly _dialogRef = inject(MatDialogRef<CoverViewerDialog>);
  protected readonly data = inject<CoverViewerDialogData>(MAT_DIALOG_DATA);

  /** true si la imagen no ha podido cargarse (URL rota). */
  protected readonly failed = signal(false);

  /**
   * Proporción real de la imagen (ancho / alto), conocida al cargarla. Con ella el CSS ajusta el
   * marco (borde, redondeado y sombra) exactamente al tamaño de la imagen, sin bandas vacías.
   */
  protected readonly ratio = signal<number | null>(null);

  protected onImageLoad(event: Event): void {
    const image = event.target as HTMLImageElement;
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      this.ratio.set(image.naturalWidth / image.naturalHeight);
    }
  }

  protected close(): void {
    this._dialogRef.close();
  }
}
