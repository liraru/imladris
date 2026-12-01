import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface PagesPromptModalData {
  /** Título del elemento que se va a enviar. */
  title: string;
  /** Destino, en minúsculas y con artículo: "el plan de lectura", "Lecturas anuales". */
  destination: string;
}

/**
 * Pide el nº de páginas de un elemento de la biblioteca que no lo tiene (libros y tomos de manga)
 * antes de enviarlo al plan de lectura o a Lecturas anuales, donde es obligatorio.
 * Se cierra con el nº de páginas, o sin resultado si el usuario cancela.
 */
@Component({
  selector: 'app-pages-prompt-modal',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  templateUrl: './pages-prompt-modal.html',
  styleUrl: './pages-prompt-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PagesPromptModal {
  private readonly _fb = inject(FormBuilder);
  private readonly _dialogRef = inject(MatDialogRef<PagesPromptModal, number>);
  protected readonly data = inject<PagesPromptModalData>(MAT_DIALOG_DATA);

  protected readonly form = this._fb.nonNullable.group({
    pages: [null as number | null, [Validators.required, Validators.min(1)]],
  });

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const pages = this.form.getRawValue().pages;
    if (pages == null) return;
    this._dialogRef.close(Math.round(pages));
  }

  protected cancel(): void {
    this._dialogRef.close();
  }
}
