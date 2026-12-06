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

  protected close(): void {
    this._dialogRef.close();
  }
}
