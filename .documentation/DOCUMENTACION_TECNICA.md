# Imladris — Documentación técnica

> Biblioteca personal y registro de lectura (novelas, manga y fanfics) con estética "biblioteca nocturna".
> Aplicación Angular + Supabase, desplegada en GitHub Pages como PWA instalable.

**Fuentes.** Este documento se ha elaborado a partir del repositorio sincronizado en el conocimiento del proyecto (código fuente, `package.json`, README y decisiones de producto registradas). Última revisión: 17/12/2026. Al final, en [§18](#18-puntos-no-verificados-directamente), se indica qué partes no se han podido contrastar con el código.

---

## Índice

1. [Visión general](#1-visión-general)
2. [Stack tecnológico](#2-stack-tecnológico)
3. [Estructura del repositorio](#3-estructura-del-repositorio)
4. [Configuración, build y despliegue](#4-configuración-build-y-despliegue)
5. [Arranque de la aplicación](#5-arranque-de-la-aplicación)
6. [Rutas y navegación](#6-rutas-y-navegación)
7. [Autenticación y control de acceso](#7-autenticación-y-control-de-acceso)
8. [Modelo de datos](#8-modelo-de-datos)
9. [Capa de servicios](#9-capa-de-servicios)
10. [Constantes y enumeraciones](#10-constantes-y-enumeraciones)
11. [Páginas y funcionalidades](#11-páginas-y-funcionalidades)
12. [Flujos transversales](#12-flujos-transversales)
13. [Componentes, directivas, pipes y utilidades compartidas](#13-componentes-directivas-pipes-y-utilidades-compartidas)
14. [Estilos y diseño](#14-estilos-y-diseño)
15. [PWA](#15-pwa)
16. [Persistencia en el navegador](#16-persistencia-en-el-navegador)
17. [Convenciones de código y decisiones de producto](#17-convenciones-de-código-y-decisiones-de-producto)
18. [Puntos no verificados directamente](#18-puntos-no-verificados-directamente)

---

## 1. Visión general

Imladris es una herramienta personal de **un solo usuario (administrador)** con **lectura pública** para invitados. Permite:

- Catalogar **novelas** y **tomos de manga** (autores, editoriales, series, géneros, estado de lectura, fechas, portadas, favoritos, veces leído).
- Catalogar **fanfics** (fandoms, ships, rating, palabras, capítulos, páginas estimadas…).
- Registrar **lecturas anuales** y su **avance** (página/porcentaje por día), con barra de progreso, gráfico diario, mapa de calor, estadísticas, gráfico mensual (con el detalle de libros de cada mes), cronología de lecturas y gráfico de páginas por lectura.
- Mantener un **plan de lectura** (cola) ordenable por arrastre y alimentable desde la biblioteca.
- **Enlazar** cada lectura con su registro de la biblioteca y mantener sincronizadas fechas, estado y veces leído.
- Calcular páginas estimadas y página actual a partir de la posición del **Kindle**.
- **Gestionar los datos maestros** (autores, editoriales, series, mangas, fandoms, ships), descargar un **backup JSON** e **instalar la app** (PWA).

### Roles

| Rol | Cómo se obtiene | Permisos |
|---|---|---|
| Invitado | Sin sesión | Solo lectura. No ve botones ni menús de escritura, ni las pestañas "Plan de lectura" y "Gestión". |
| Administrador | Sesión de Supabase Auth (`signInWithPassword`) | Lectura y escritura (altas, ediciones, borrados, avances, enlaces, descarga de imagen anual, gestión, backup). |

---

## 2. Stack tecnológico

| Capa | Tecnología |
|---|---|
| Framework | Angular ^22.1 (standalone, signals, zoneless) |
| UI | Angular Material ^22.1 (M3, tema oscuro) + Angular CDK (drag-drop, layout) |
| Lenguaje | TypeScript ~6.0 |
| Estilos | CSS por componente + SCSS global en `src/styles` |
| Backend | Supabase (Postgres + PostgREST + GoTrue Auth) con `@supabase/supabase-js` ^2.112 |
| Reactividad | Signals + `toSignal`; RxJS ~7.8 solo donde es necesario |
| Exportación a imagen | `html2canvas-pro` ^2.6 (carga diferida con `import()`; sustituye a `html2canvas` por no soportar `color()`/`color-mix()`) |
| PWA | `@angular/service-worker` |
| Tests | Vitest ^4 + jsdom (`ng test`) |
| Formato | Prettier ^3.8 |
| Gestor de paquetes | npm 11.19 |
| CI/CD | GitHub Actions → GitHub Pages |

Diseño visual: paleta oro/vino, tipografías Fraunces (serif cursiva, títulos) e Inter (sans). Rejilla propia de 12 columnas con breakpoints `sm 576`, `md 768`, `lg 1024`, `xl 1280` px.

---

## 3. Estructura del repositorio

```
.
├── angular.json · package.json · tsconfig*.json
├── ngsw-config.json                      # Service worker
├── scripts/supabase-ping.mjs             # Ping keep-alive a Supabase
├── .github/workflows/                    # Despliegue a Pages + ping periódico
├── db_scripts/                           # Scripts SQL numerados (00_, 01_, …)
├── public/                               # Iconos, manifest, logo…
└── src/
    ├── main.ts · index.html
    ├── environments/                     # environment.ts (prod) / environment.dev.ts
    ├── styles/
    │   ├── material-theme.scss           # Tema Material M3
    │   ├── styles.scss                   # Estilos globales
    │   ├── _grid.scss                    # Rejilla de 12 columnas
    │   ├── _library-card.scss            # Tarjetas, tablas y preview de portada (compartido)
    │   └── _home-shared.scss             # Paneles y cabeceras compartidos de Home
    └── app/
        ├── app.ts / app.html / app.css   # Shell: toolbar + navegación
        ├── app.config.ts · app.routes.ts
        ├── services/                     # Acceso a datos y servicios transversales
        ├── pages/
        │   ├── home/            (components/: reading-activity, home-stats, pages-by-month,
        │   │                     month-readings-modal, reading-now, last-readings,
        │   │                     last-additions, reading-timeline · models · utils)
        │   ├── calculator/
        │   ├── library/         (components/: library-search, library-data-display,
        │   │                     library-form-modal, library-detail-modal, library-delete-dialog,
        │   │                     fanfic-section/search/data-display/form-modal/detail-modal)
        │   ├── yearly-readings/ (components/: form-modal, detail-modal, progress-history-modal,
        │   │                     library-link-picker-modal, yearly-readings-search,
        │   │                     reading-pages-chart)
        │   ├── reading-plan/    (components/: form-modal, send-to-yearly-reading-modal)
        │   └── management/      (components/: master-data-table + un componente y un modal por maestro)
        └── shared/
            ├── adapters/        # AppDateAdapter, SpanishPaginatorIntl
            ├── components/      # login-dialog, confirm-dialog, cover-viewer-dialog,
            │                    # reading-progress-bar, reading-daily-chart,
            │                    # reading-heatmap, reading-progress-form-modal
            ├── constants/ · models/ · directives/ · guards/ · pipes/ · utils/ · validators/
```

Alias TypeScript: `@shared/constants` → `src/app/shared/constants/index.ts` y `@shared/models` → `src/app/shared/models/index.ts`.
El barrel de constantes reexporta `routes`, `languages`, `countries`, `reading-status`, `categories`, `date-formats`, `rating` y **debe mantenerse al añadir ficheros de constantes**.

---

## 4. Configuración, build y despliegue

Scripts de `package.json`:

| Script | Acción |
|---|---|
| `npm start` | `ng serve` (desarrollo) |
| `npm run build` | `ng build` (producción) |
| `npm run watch` | Build en modo watch (configuración development) |
| `npm test` | `ng test` (Vitest) |
| `npm run supabase:ping` | `node scripts/supabase-ping.mjs` (evita la pausa del proyecto Supabase por inactividad) |

- **Entornos:** `src/environments/environment.ts` (producción) y `environment.dev.ts` (desarrollo) con la URL y la clave pública (anon) de Supabase.
- **Despliegue:** GitHub Actions construye y publica en GitHub Pages (`actions/upload-pages-artifact` + `actions/deploy-pages`). Un segundo workflow ejecuta periódicamente el script de ping.
- **Orden recomendado al activar la seguridad:** crear el usuario admin → desplegar el frontend con login → ejecutar el SQL de RLS (con `pg_dump` previo).

---

## 5. Arranque de la aplicación

`app.config.ts` registra:

- `provideZonelessChangeDetection()` y `provideBrowserGlobalErrorListeners()`.
- Localización `es-ES` (`MAT_DATE_LOCALE`, `LOCALE_ID`).
- `AppDateAdapter` (extiende `NativeDateAdapter` y fuerza el parseo manual `dd/MM/yyyy`) + `APP_DATE_FORMATS`. No se usa `provideNativeDateAdapter()`.
- `SpanishPaginatorIntl` para el paginador de Material.
- `provideRouter(routes, withComponentInputBinding())`.
- `provideServiceWorker('ngsw-worker.js')` (desactivado en desarrollo, registro `registerWhenStable:30000`).
- `provideAppInitializer` que instancia `PwaInstallService` y `PwaUpdateService` al arrancar (el evento `beforeinstallprompt` se emite una sola vez y muy pronto).

**Shell (`App`)**: toolbar con marca "Imladris" + icono (enlace a Home), pestañas (`mat-tab-nav-bar`), botón de sesión (candado) y menú hamburguesa por debajo de 768 px (en móvil el botón de sesión va **dentro** del menú). El menú móvil se cierra al cambiar de URL. La barra es *sticky*. Al cerrar sesión estando en `/management` o `/reading-plan` se redirige a `/library`.

---

## 6. Rutas y navegación

Definidas en `app.routes.ts` (todas con `loadComponent`) y `routes.constant.ts`.

| Ruta | Componente | Guard | Visible en menú |
|---|---|---|---|
| `''` | `Home` | — | No (se accede por la marca) |
| `calculator` | `PagesCalculatorComponent` | — | Sí ("Calculadora") |
| `library` | `Library` | — | Sí ("Biblioteca") |
| `yearly-readings` | `YearlyReadings` | — | Sí ("Lecturas Anuales") |
| `reading-plan` | `ReadingPlan` | `adminGuard` | Solo admin ("Plan de lectura") |
| `management` | `Management` | `adminGuard` | Solo admin ("Gestión") |
| `**` | redirect a `''` | — | — |

El menú se construye con `APP_ROUTES`, excluyendo `HOME` y, sin sesión, `MANAGEMENT` y `READING_PLAN` (`ADMIN_ONLY_ROUTE_KEYS`).

---

## 7. Autenticación y control de acceso

### Frontend

- **`SupabaseService`**: único punto de creación del cliente (`persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false`).
- **`AuthService`**: `_session` (signal), `isAdmin = computed(() => session !== null)`, `initialized` y `ready: Promise<void>`; `signIn(email, password)`, `signOut()`; escucha `onAuthStateChange`. Modelo de un solo usuario: **cualquier sesión activa implica permisos de escritura**.
- **`adminGuard`**: espera `authService.ready`; si no hay sesión redirige a `/library`.
- **`LoginDialog`**: formulario reactivo (email + contraseña); error genérico "Usuario o contraseña incorrectos."
- Todos los botones, menús y modales de escritura se envuelven en `@if (authService.isAdmin())` y los métodos de escritura devuelven pronto si no hay sesión. Ninguna ficha de detalle permite entrar en edición sin sesión.

### Backend (la capa de seguridad real)

El bundle de Angular es público en GitHub Pages, por lo que **los guards de Angular no son seguridad**. La protección está en **RLS de Postgres** validando el JWT de Auth: cuatro políticas por tabla — `public_select`, `admin_insert`, `admin_update`, `admin_delete`.

### Reglas de visibilidad para invitados

- Las **páginas leídas de hoy cuentan como 0** para invitados (heatmap, gráfico "Páginas por día", gráfico mensual y su modal de libros del mes, "En cifras", histórico de avances, porcentaje de las lecturas en curso). Los registros de avance de hoy se omiten del histórico.
- Los tooltips de páginas por día se muestran también a invitados (con la regla anterior).
- "Leídas hoy" (En cifras y tarjeta Leyendo) solo se muestra al admin.

---

## 8. Modelo de datos

Supabase proyecto `dhbcklnbmiqympwbuohv`, región `eu-west-1`. Las columnas se derivan de `shared/models/supabase.types.ts` (tipos de fila) y de los servicios; los tipos SQL del diagrama son **orientativos** (inferidos de los tipos TypeScript).

### 8.1 Esquema visual (diagrama entidad-relación)

```mermaid
erDiagram
    AUTHORS {
        int id PK
        text name
        enum country
        text notes
    }
    EDITORIALS {
        int id PK
        text name
        enum country
        text website
        text logo
    }
    BOOK_SERIES {
        int id PK
        text title
        int editorial_id FK
    }
    BOOKS {
        int id PK
        text title
        enum reading_status
        text release_date
        text cover_image_url
        text adquisition_date
        text start_date
        text finish_date
        text notes
        enum language
        int editorial_id FK
        int serie_id FK "nullable"
        int serie_volume "nullable"
        bool favorite
        int times_read
    }
    BOOK_AUTHORS {
        int book_id FK
        int author_id FK
    }
    BOOK_GENRES {
        int book_id FK
        enum genre
    }
    MANGAS {
        int id PK
        text title
        enum demographic
    }
    MANGA_AUTHORS {
        int manga_id FK
        int author_id FK
    }
    MANGA_GENRES {
        int manga_id FK
        enum genre
    }
    MANGA_VOLUMES {
        int id PK
        text title
        int manga_id FK
        int volume_number "nullable"
        enum reading_status
        text release_date
        text cover_image_url
        text adquisition_date
        text start_date
        text finish_date
        text notes
        enum language
        int editorial_id FK
        bool favorite
        int times_read
    }
    MANGA_VOLUME_AUTHORS {
        int manga_volume_id FK
        int author_id FK
    }
    FANDOMS {
        int id PK
        text name
        text origin
    }
    SHIPS {
        int id PK
        int fandom_id FK
        text_array characters
    }
    FANFICS {
        int id PK
        text title
        text_array authors
        enum rating
        int words
        int chapters
        int pages "nullable"
        enum reading_status
        text release_date
        text adquisition_date
        text start_date
        text finish_date
        text_array trigger_warnings
        enum language
        text_array tags
        text summary
        text file_url
        text original_url
        text cover_url
        text notes
        bool favorite
        int times_read
    }
    FANFIC_FANDOMS {
        int fanfic_id FK
        int fandom_id FK
    }
    FANFIC_SHIPS {
        int fanfic_id FK
        int ship_id FK
    }
    YEARLY_READINGS {
        int id PK
        smallint year
        text title
        text_array authors
        int pages
        date start_date
        date end_date "nullable = leyendo"
        text cover_url
        enum library_type "book|manga|fanfic, nullable"
        int library_id "nullable"
        int total_position "nullable (posición Kindle total)"
    }
    READING_PROGRESS {
        int id PK
        int reading_id FK
        date record_date
        int page
        numeric percentage
        int pages_advanced
    }
    READING_PLAN {
        int id PK
        text title
        text_array authors
        int pages
        text cover_url
        int order
    }

    EDITORIALS ||--o{ BOOK_SERIES : "tiene"
    EDITORIALS ||--o{ BOOKS : "publica"
    EDITORIALS ||--o{ MANGA_VOLUMES : "publica"
    BOOK_SERIES |o--o{ BOOKS : "agrupa"
    MANGAS ||--o{ MANGA_VOLUMES : "se compone de"

    BOOKS ||--o{ BOOK_AUTHORS : ""
    AUTHORS ||--o{ BOOK_AUTHORS : ""
    BOOKS ||--o{ BOOK_GENRES : ""
    MANGAS ||--o{ MANGA_AUTHORS : ""
    AUTHORS ||--o{ MANGA_AUTHORS : ""
    MANGAS ||--o{ MANGA_GENRES : ""
    MANGA_VOLUMES ||--o{ MANGA_VOLUME_AUTHORS : ""
    AUTHORS ||--o{ MANGA_VOLUME_AUTHORS : ""

    FANDOMS ||--o{ SHIPS : "contiene"
    FANFICS ||--o{ FANFIC_FANDOMS : ""
    FANDOMS ||--o{ FANFIC_FANDOMS : ""
    FANFICS ||--o{ FANFIC_SHIPS : ""
    SHIPS ||--o{ FANFIC_SHIPS : ""

    YEARLY_READINGS ||--o{ READING_PROGRESS : "registra avances"
    YEARLY_READINGS }o..o| BOOKS : "enlace lógico (library_type=book)"
    YEARLY_READINGS }o..o| MANGA_VOLUMES : "enlace lógico (library_type=manga)"
    YEARLY_READINGS }o..o| FANFICS : "enlace lógico (library_type=fanfic)"
```

**Lectura del diagrama**

- Línea continua = clave foránea real.
- Línea discontinua (`..`) = **enlace lógico polimórfico**: `yearly_readings.library_type` + `library_id` apuntan a `books`, `manga_volumes` o `fanfics` según el tipo, **sin FK en base de datos** (una columna no puede apuntar a tres tablas). Ambas columnas se informan siempre juntas (restricción de la tabla).
- `reading_plan` no tiene relaciones: es una cola independiente; al "enviarse" a Lecturas anuales se copia y se elimina del plan.
- `book_genres.genre` y `manga_genres.genre` guardan el valor del enum `GENRE` directamente (no hay tabla de géneros).
- Vistas (consulta/exportación, no las usa Angular): `books_view` y `manga_view`, con columnas con alias en español.

### 8.2 Relaciones y cardinalidades

| Origen | Destino | Cardinalidad | Campo |
|---|---|---|---|
| `editorials` | `book_series` | 1 : N | `book_series.editorial_id` |
| `editorials` | `books` | 1 : N | `books.editorial_id` |
| `editorials` | `manga_volumes` | 1 : N | `manga_volumes.editorial_id` |
| `book_series` | `books` | 1 : N (opcional) | `books.serie_id` |
| `mangas` | `manga_volumes` | 1 : N | `manga_volumes.manga_id` |
| `books` ↔ `authors` | N : M | tabla `book_authors` |
| `books` ↔ género | N : M | tabla `book_genres` (valor de enum) |
| `mangas` ↔ `authors` | N : M | tabla `manga_authors` |
| `mangas` ↔ género | N : M | tabla `manga_genres` |
| `manga_volumes` ↔ `authors` | N : M | tabla `manga_volume_authors` |
| `fandoms` | `ships` | 1 : N | `ships.fandom_id` |
| `fanfics` ↔ `fandoms` | N : M | tabla `fanfic_fandoms` |
| `fanfics` ↔ `ships` | N : M | tabla `fanfic_ships` |
| `yearly_readings` | `reading_progress` | 1 : N | `reading_progress.reading_id` |
| `yearly_readings` | `books`/`manga_volumes`/`fanfics` | N : 0..1 (lógico) | `library_type` + `library_id` |

**Borrado en cascada documentado:** al borrar un `book` se eliminan sus `book_authors` y `book_genres`; al borrar un `manga` se eliminan `manga_authors`, `manga_genres` y `manga_volumes`. Para el resto de claves foráneas no se ha verificado el `ON DELETE` (ver §18); la UI impide borrar maestros en uso (§9, §11.6).

### 8.3 Tablas

**Catálogo (maestros):** `authors`, `editorials`, `book_series` (series de novelas), `mangas` (la obra; los tomos cuelgan de ella), `fandoms`, `ships` (`characters` es un array de texto con los personajes de la pareja).

**Contenido:** `books`, `manga_volumes`, `fanfics`. Todas llevan `favorite` (bool) y `times_read` (int). En `books` y `manga_volumes` las columnas de fecha son de tipo **`text`** con formato `yyyy-mm-dd`, no `date`.

**Tablas puente:** `book_authors`, `book_genres`, `manga_authors`, `manga_genres`, `manga_volume_authors`, `fanfic_fandoms`, `fanfic_ships`.

**Lecturas:**

| Tabla | Notas |
|---|---|
| `yearly_readings` | `pages` = total de páginas de la lectura. `end_date` nullable: sin fecha de fin = "leyendo". `library_type`/`library_id` nullable = enlace con la biblioteca. `total_position` nullable (entero) = posición total del Kindle **propia de cada lectura**, usada por la calculadora de la modal de avance. |
| `reading_progress` | Un registro por avance (`page`, `percentage`, `pages_advanced`). RLS igual que `yearly_readings`. |
| `reading_plan` | Cola ordenable por el campo `order`. Mismos campos de obra que `yearly_readings` sin fechas ni enlace. |

### 8.4 Interfaces de dominio (`shared/models`)

```ts
Volume            { id, title, authors: Author[], readingStatus, releaseDate?, coverImageUrl?,
                    adquisitionDate?, startDate?, finishDate?, notes?, language, editorial,
                    favorite, timesRead }
Book extends Volume       { serie?: BookSerie, serieVolume?, genres: GENRE[] }
BookSerie         { id, title, editorial }
Manga             { id, title, authors, demographic, genres }
MangaVolume extends Volume { mangaId, volumeNumber? }
Fanfic            { id, title, authors: string[], fandoms: Fandom[], ships: Ship[], rating, words,
                    chapters, pages?, readingStatus, releaseDate?, adquisitionDate?, startDate?,
                    finishDate?, triggerWarnings?, language, tags?, summary?, fileUrl?, originalUrl?,
                    coverUrl?, notes?, favorite, timesRead }
Fandom            { id, name, origin }
Ship              { id, characters: string[], fandom }
YearlyReading     { id, year, title, authors: string[], pages, startDate, endDate (nullable),
                    coverUrl, libraryType: 'book'|'manga'|'fanfic'|null, libraryId: number|null,
                    totalPosition: number|null }
ReadingProgress   { id, readingId, recordDate, page, percentage, pagesAdvanced }
ReadingPlanItem   { id, title, authors: string[], pages, coverUrl, order }
Author / Editorial / CodeLabel / MenuRoute
```

Las fechas de dominio son cadenas `yyyy-mm-dd`. Los tipos de fila crudos están en `supabase.types.ts` (`BookRow`, `MangaVolumeRow`, `YearlyReadingRow`, `ReadingProgressRow`, `ReadingPlanRow`, `FanficRow`, `FandomRow`, `ShipRow`, `AuthorRow`, `EditorialRow`, `BookSerieRow`, `MangaRow`).

### 8.5 Modelos específicos de feature

- **`LibraryItem`** (`pages/library/models`): vista unificada de libro/tomo (`fromBook`, `fromMangaVolume`). Para manga, `serieId`/`serieTitle` son el id y el nombre del manga; el título del tomo se compone como `"<título> vol.<n>"` o `"<título> - <notas>"` si no hay número.
- **`HomeItem`** (`pages/home/models`): versión mínima para "Últimas incorporaciones" (`HOME_ITEM_TYPE.BOOK | MANGA`).
- **`HeatmapSummary`** (`pages/home/models`): resumen anual bajo el mapa de calor.
- **`LibraryFilters` / `FanficFilters`** con sus `DEFAULT_*`.
- **`MasterColumn<T>`** (`pages/management/models`): `{ key, header, value: (item) => string }`.
- **`MonthReading`** (`services/month-readings.service.ts`): lectura con avances en un mes (`readingId`, `title`, `authors`, `coverUrl`, `totalPages`, `pagesRead`, `activeDays`, `averagePerDay`, `finishedInMonth`).

---

## 9. Capa de servicios

Todos son `@Injectable({ providedIn: 'root' })`, usan `async/await`, lanzan el `error` de Supabase y mapean fila → dominio con `toXxx()` / `toRow()`.

| Servicio | Tabla(s) | Responsabilidad |
|---|---|---|
| `SupabaseService` | — | Cliente único |
| `AuthService` | Auth | Sesión admin (signals) |
| `AuthorService` | `authors` | CRUD; `getUsedIds()` (en `book_authors`, `manga_authors`, `manga_volume_authors`); `getUsageCounts()` |
| `EditorialService` | `editorials` | CRUD; `getUsedIds()`/`getUsageCounts()` (`books`, `manga_volumes`, `book_series`) |
| `BookSerieService` | `book_series` | CRUD (con `editorial:editorials(*)`); usos vía `books.serie_id` |
| `MangaService` | `mangas` | CRUD; sincroniza `manga_authors` y `manga_genres`; usos vía `manga_volumes.manga_id` |
| `BookService` | `books` (+ puentes) | `getAll`, `getById`, `create`, `update`, `remove`; `syncAuthors`/`syncGenres` |
| `MangaVolumeService` | `manga_volumes` (+ `manga_volume_authors`) | Mismo patrón; `getByManga` |
| `FandomService` | `fandoms` | CRUD; usos (`fanfic_fandoms` + `ships`) |
| `ShipService` | `ships` | CRUD con fandom embebido; `getByFandom`; usos vía `fanfic_ships` |
| `FanficService` | `fanfics` (+ `fanfic_fandoms`, `fanfic_ships`) | CRUD; `_syncFandoms`/`_syncShips` |
| `YearlyReadingService` | `yearly_readings` | `getAll`, `getByYear`, **`getByYearIncludingOngoing(year)`**, `getRecent`, `getInProgress`, `getById`, CRUD (incluye `libraryType`/`libraryId`/`totalPosition`) |
| `ReadingProgressService` | `reading_progress` | `getByReadingId`, `getLatestPercentages(ids, { excludeToday })`, **`getPagesAdvancedInYearByReading(ids, year, { excludeToday })`**, `getPagesByDay(from)`, `create`, `update`, `remove`; señal `progressChanged` |
| `MonthReadingsService` | `reading_progress`, `yearly_readings` | `getMonthReadings(monthKey, { includeToday })`: libros con avances en un mes (ver §11.1) |
| `ReadingPlanService` | `reading_plan` | CRUD + `reorder(updates)` |
| `LibraryLookupService` | libros, tomos, mangas, fanfics | Localiza el registro de biblioteca de una lectura, abre su ficha, enlace manual y sincronización (ver §12.1) |
| `LibraryToReadingService` | `reading_plan`, `yearly_readings` | Envía elementos de la biblioteca al plan de lectura o a Lecturas anuales (ver §12.5) |
| `DialogService` | — | `confirm()` y `alert()` con modal propia (`ConfirmDialog`) en lugar de los nativos del navegador (ver §12.6) |
| `CoverViewerService` | — | Abre el visor de portada ("Ver portada") (ver §12.6) |
| `BackupService` | 19 tablas | Volcado a JSON y descarga (ver §12.4) |
| `PwaInstallService` | — | Captura `beforeinstallprompt`; `canInstall`, `install()` |
| `PwaUpdateService` | — | Aviso de nueva versión y `checkForUpdate` al volver a la pestaña |

### Patrones recurrentes

- **Selects con relaciones embebidas**, p. ej. en libros: `*, editorial:editorials(*), serie:book_series(*, editorial:editorials(*)), book_authors(author:authors(*)), book_genres(genre)`.
- **N:M**: en cada alta/edición se hace *delete-and-reinsert* de la tabla puente; en `update` solo se sincroniza si el campo viene definido.
- **`toDateString(date)`** (`BookService`, `MangaVolumeService`, `FanficService`) construye `yyyy-MM-dd` con año/mes/día **locales**, no con `toISOString()` (evita el desfase UTC). En los `Input`, `finishDate: null` vacía la fecha y `undefined` la deja como está.
- **Bloqueo de borrado de maestros**: `getUsedIds()` devuelve los ids en uso; la UI deshabilita "Eliminar" y vuelve a comprobarlo antes de borrar.
- **Filtrado en cliente**: ~300 registros por tipo se cargan una vez en un `signal` y `computed()` filtra/ordena sin más viajes a Supabase.

### `YearlyReadingService`: orden y arrastre de lecturas en curso

- Orden base (`getAll`, `getByYear`, `getByYearIncludingOngoing`): `end_date` ascendente con los **nulos al final**, y después `id` ascendente. `getRecent` usa el inverso (más reciente primero) y `getInProgress` ordena por `id` descendente.
- **`getByYearIncludingOngoing(year)`** devuelve las lecturas del propio año **más** las de años anteriores que todavía no tienen fecha de fin (se "arrastran" mientras siguen en curso). La condición es `year = Y OR (end_date IS NULL AND year < Y)` y solo se aplica si `Y` ≤ año actual; para años futuros devuelve solo los del propio año.

### `ReadingProgressService` en detalle

- `create/update` reciben `totalPages` y un input con **solo uno** de `page` o `percentage`; el otro se calcula (`percentage = round(page/total·10000)/100`; `page = round(percentage/100·total)`).
- Tras cada alta/edición/borrado se ejecuta `_recalculateChain(readingId)`: recorre los avances ordenados por `record_date`, `id` y recalcula `pages_advanced = page − páginaAnterior`, actualizando solo las filas que cambian.
- `progressChanged` (signal numérico) se incrementa tras cada cambio; heatmap, "En cifras" y el gráfico mensual lo observan para recargarse.
- `getLatestPercentages` hace una sola consulta y se queda con el último valor por lectura en cliente. Con `excludeToday` descarta los avances de hoy (y posteriores): es lo que usan los invitados.
- `getPagesAdvancedInYearByReading` suma los `pages_advanced` de cada lectura con `record_date` dentro de un año natural, en una única consulta (también con `excludeToday`).

---

## 10. Constantes y enumeraciones

| Enum | Valores |
|---|---|
| `READING_STATUS` | `not_started` (No empezado), `reading` (Leyendo), `finished` (Finalizado), `abandoned` (Abandonado) |
| `LANGUAGE` | `ES` (Español), `EN` (Inglés), `GL` (Gallego), `JP` (Japonés) |
| `COUNTRY` | `ES`, `GB`, `US`, `JP`, `FR`, `DE`, `CN`, `KR`, `RU` |
| `DEMOGRAPHIC` | `shonen`, `shojo`, `seinen`, `josei`, `kodomo` |
| `GENRE` | acción, autobiografía, aventura, boys love, comedia, danmei, drama, fantasía, terror, misterio, psicológico, romance, ciencia ficción, recuentos de la vida, deportes, sobrenatural, suspense, isekai, mecha, histórico, ecchi, harem, yaoi, yuri |
| `RATING` | `NR` Sin clasificar, `G` Audiencia general, `T` Adolescentes y adultos, `M` Maduro, `E` Explícito (con códigos cortos y color por nivel) |
| `MODE` / `TYPE` / `LIBRARY_TAB` | Galería/Tabla · Novelas/Manga · Novelas/Manga/Fanfic |
| `SORT_FIELD` | título, autor, serie/manga, número de volumen, fecha de finalización, de adquisición, de publicación, notas |
| `FORM_MODE` | `ALTA`, `EDICION` (el antiguo `DETALLE` ya no existe) |

Orden por defecto en novelas y manga: autor → serie/manga → volumen → título → notas. Tamaño de página de las tablas de Biblioteca: **30**; de las de Gestión: **25**.

---

## 11. Páginas y funcionalidades

### 11.1 Home (`/`)

Dividida en componentes: `ReadingActivity`, `HomeStats`, `PagesByMonth` (con `MonthReadingsModal`), `ReadingNow`, `LastReadings`, `LastAdditions` y `ReadingTimeline`. `Home` carga en paralelo lecturas + libros + tomos y calcula porcentajes y páginas de hoy de las lecturas en curso.

Orden de contenido:

1. **Cabecera**: logo + "Biblioteca nocturna".
2. **Resumen** (`home__overview`): `ReadingActivity` (mapa de calor + resumen), `HomeStats` ("En cifras") y, fuera del modo ancho, `PagesByMonth`.
3. **Leyendo** (`ReadingNow`): carrusel desplazable si hay varias lecturas simultáneas (ocupa lo mismo con una o varias; flechas e indicador "n / total"). Cada tarjeta: portada con fondo difuminado, % y páginas leídas/totales, Empezado, Fin estimado, Días leyendo, Media diaria, Leído hoy (solo admin) y el gráfico "Páginas por día". Menú ⋮ de la portada: *Añadir avance* y *Historial de avances* (solo admin), *Ver en biblioteca* y *Ver portada* (visor, §12.6).
4. **Últimas lecturas**: finalizadas más recientes, con fecha de fin (sin barra ni registrar avance).
5. **Últimas incorporaciones** (`LastAdditions`): libros y tomos por fecha de adquisición, con badge "Leído" si el título normalizado coincide con una lectura finalizada.
6. **Cronología de lecturas** (`ReadingTimeline`): a todo el ancho, bajo las secciones anteriores (ver más abajo).

Breakpoints y tamaños:

- Móvil < 768 px (`BreakpointObserver` a 767 px): 4 entradas por sección.
- Tablet (768–1099 px): `PagesByMonth` en segunda fila junto a "En cifras" (título dentro de la card); Últimas lecturas 5, Últimas incorporaciones 7.
- Ancho (≥ 1100 px): dos columnas (`home__main` + `home__aside`); `PagesByMonth` encabeza la columna lateral con el título **fuera** de la card; Últimas incorporaciones 5 para que los bordes inferiores de ambas columnas coincidan.

**Mapa de calor** (`ReadingHeatmap`): rango = hoy hasta el mismo día del año anterior + 1 (en móvil, 4 meses + 1 día); semanas de lunes a domingo; celdas de tamaño fijo 12×12 px; etiqueta del primer mes oculta si le quedan menos de 15 días; tooltip con páginas (1.ª línea) y fecha (2.ª). Resumen bajo el mapa: días con lectura, racha más larga, mes con más páginas, media por día de lectura y páginas este mes (siempre cifras anuales, también en móvil).

**"En cifras"** (`HomeStats`): Leídos en {año}, Páginas último año, Leídas hoy (admin), Racha actual, Día con más páginas, En la biblioteca (libros / tomos), Autor más leído. En móvil es un panel desplegable: sin desplegar muestra Páginas último año, Páginas este mes, Leídas hoy (admin) y Racha actual; el resto (incluidas las cifras del resumen del mapa) al desplegar.

**Páginas por mes** (`PagesByMonth`): barras de los 11 últimos meses completos + el actual, con tooltip por columna, ancho de columna calculado en píxeles de dispositivo enteros (mismo algoritmo que `ReadingDailyChart`, 6–28 px, separación 2 px) y mes actual destacado. Recarga con `progressChanged` y al cambiar de sesión.

- **Clic en una barra** (o Enter/Espacio con el foco): abre `MonthReadingsModal` (760 px, máx. 95 vw) con los libros leídos ese mes. Un mes sin páginas no es clicable.
- La modal muestra el resumen "n libros · n págs. leídas" y una galería de portadas; cada tarjeta indica las páginas totales del libro, las leídas ese mes, la media por día (redondeada) y si terminó en ese mes.
- **`MonthReadingsService.getMonthReadings(monthKey, { includeToday })`**: lee los `reading_progress` del mes y suma `pages_advanced` por lectura (los invitados ignoran hoy y los días posteriores); descarta las lecturas sin páginas ese mes y consulta sus datos en `yearly_readings`. Los **días activos** son los comprendidos entre el inicio efectivo de la lectura (o el primer avance, si es anterior) recortado al día 1 del mes y su fin efectivo (fecha de fin o último avance, o el último día contable si sigue en curso) recortado al último día contable (fin de mes sin pasar de hoy; ayer para invitados). La media es `páginas leídas / días activos`. Orden: más a menos páginas leídas y, a igualdad, por título.

**Cronología de lecturas** (`ReadingTimeline`): diagrama de barras horizontales con una barra por cada lectura con fecha de inicio (finalizadas y en curso), alimentado por todas las lecturas anuales (`allReadings`). Cabecera de la sección con enlace "Ver lecturas anuales".

- **Rango y escala**: de la fecha de inicio más antigua hasta hoy. La columna de cada día mide entre 24 y 40 px (`dayWidth`) y se ajusta al ancho disponible; si no cabe, la gráfica tiene scroll horizontal. Cabecera con meses (la etiqueta se queda pegada al borde izquierdo mientras el mes está a la vista; el año se indica en el primer mes y en cada enero) y días (día de la semana + número, hoy resaltado). Líneas finas por día, línea de cambio de mes y línea dorada de hoy.
- **Barras**: una fecha de fin futura se recorta a hoy. Las lecturas **sin fecha de fin** llegan hasta hoy y se dibujan como "en curso": terminan en punta de flecha y llevan un punto pulsante (`prefers-reduced-motion` desactiva la animación). Cada barra tiene perfil dorado y brillo interior.
- **Color**: se calcula a partir de la portada (`extractCoverColor`: reduce la imagen a 32×48 px en un canvas, agrupa los píxeles en 24 cubos de tono ponderados por saturación y luminosidad media y toma el más "vivo"; saturación y luminosidad se acotan y el color del texto se elige por contraste). Una promesa por URL (cache). Sin portada, o si falla (CORS, timeout de 8 s), se usa `fallbackCoverColor`: color estable derivado de un hash del título.
- **Texto**: si la barra es suficientemente ancha (`ancho ≥ min(texto estimado, 240 px) + 36 px`) el título y el autor van **dentro**, pegados al borde izquierdo de la zona visible (`position: sticky`), con la portada difuminada en el espacio sobrante a la derecha (entre 70 y 224 px). Si no cabe, la barra es "corta": la portada llena toda la barra y el título/autor van **fuera**, a la derecha (`after`) o a la izquierda (`before`) de la barra.
- **Reparto en filas (`layout`, `packTimeline`)**: las barras se colocan por orden de inicio (y por `id` si empatan). Para cada una se busca la **primera fila en la que quepa** alguna de sus colocaciones posibles; cada fila guarda todos los tramos horizontales ya ocupados (barra + etiqueta externa) con una separación mínima de 8 px. Se calculan dos repartos y se usa el que necesite menos filas (a igualdad, el clásico): el **clásico** prefiere la etiqueta a la derecha siempre que cabe y el **compacto** prefiere la colocación que menos se extiende hacia la derecha (etiqueta a la izquierda), de modo que el lado derecho de la fila queda libre para las barras siguientes y las etiquetas se alternan entre ambos lados. Un lado solo es válido si la etiqueta cabe dentro de la gráfica; si no cabe por ninguno se usa la derecha y la etiqueta se recorta por el borde. Las barras que se solapan en el tiempo nunca comparten fila. Alto de barra 44 px, separación entre filas 8 px y margen superior/inferior 12 px.
- **Interacción**: con ratón, al pasar por una barra aparece una tarjeta de 360 px (portada, título, autor, inicio, fin o "En curso", duración y media de págs./día si la lectura está finalizada) que sigue al puntero; en táctil no se muestra. Clic en una barra → `ReadingDetailModal` (el admin puede pasar de ahí al formulario de edición; si cambia el enlace con la biblioteca o se edita, la home recarga las lecturas). El scroll se puede arrastrar con el ratón (umbral de 4 px; el clic posterior al arrastre no abre el detalle) y la gráfica se coloca al final (hoy) cada vez que cambian las lecturas.
- **Barra de desplazamiento propia** (estilo Android): la nativa se oculta y un pulgar propio (mínimo 28 px) aparece al deslizar y se desvanece 700 ms después de parar; se escribe directamente en el DOM para no disparar la detección de cambios.

### 11.2 Calculadora (`/calculator`)

`PagesCalculatorComponent` + `CalculatorConfirmDialog`. Usa `.container` y la rejilla (`col-12 col-lg-4` / `col-lg-8`).

- **Bloque I – Páginas totales:** `Math.ceil(palabras / 300 + capítulos × 0.6)`. Un diálogo pregunta si guardar el valor como "páginas totales" para el bloque II.
- **Bloque II – Página actual:** `Math.round(posiciónActual / (posiciónTotal / páginasTotales))`. Posición total y páginas totales se recuerdan entre visitas y son editables.
- **Historial** de cálculos (con confirmación para vaciarlo) y botón de reiniciar los valores guardados.
- Estado en `localStorage` (`folio:kindle-data`).

### 11.3 Biblioteca (`/library`)

Pestañas **Novelas · Manga · Fanfic** (persistidas). Cabecera con el botón "Añadir" (solo admin) que abre el formulario del tipo activo.

**Novelas y manga** (`Library`, `LibrarySearch`, `LibraryDataDisplay`):

- Datos de `books` o `manga_volumes`; filtrado y orden en un `computed`.
- **Filtros** (panel desplegable con contador de filtros activos y de registros): vista (galería/tabla), check **Solo favoritos**, título, autor, serie/manga, editorial, estado de lectura, año de finalización, año de adquisición y orden multicriterio + dirección. Se persisten en `localStorage` (`imladris:library-filters`) con validación defensiva.
- **Orden multicriterio**: `mat-select multiple` reordena por posición de opción, no por orden de clic; se usa un signal `manualSortOrder` actualizado vía `onSelectionChange` con `isUserInput`.
- **Galería**: 2 columnas en móvil, 3 (≥ 576), 4 (≥ 768) y 6 (≥ 1024). Tarjeta con portada, título, autor, estado/fecha de fin y estrella de favorito (zona de texto, primera línea, a la derecha). El clic abre la **ficha de detalle**.
- **Tabla** (`mat-table`, estilo idéntico en novelas y manga): paginada en cliente a 30 con cabecera *sticky*; el paginador solo aparece si hay más de una página. Columnas — novelas: portada, favorito, título, autores, editorial, serie/vol., estado, lecturas, acciones; manga añade géneros y "Tomo nº" muestra solo el número. Portada ampliada al pasar el ratón (`CoverPreviewDirective`).
- **Menú contextual (solo admin)**, en galería y tabla: *Ver portada* (solo si el elemento tiene portada; abre el visor, §12.6) · Editar · Marcar/Quitar favorito · Marcar como leído/finalizado (solo si no está finalizado) · **Enviar a plan de lectura** · **Enviar a lecturas anuales** (ambas, §12.5) · *(divisor)* Eliminar (`LibraryDeleteDialog`).
- **Ficha** (`LibraryDetailModal`): solo lectura, muestra **todos** los campos de la edición salvo la URL de portada; botón "Editar" solo con sesión.
- **Formulario** (`LibraryFormModal`, 760 px, `disableClose`): autores como chips con autocompletado, editorial, idioma, serie + volumen (novelas) o manga + nº de tomo (manga), géneros (novelas), estado, veces leído, cuatro fechas, URL de portada y notas. Permite crear sobre la marcha autor/editorial/serie/manga. Pregunta "¿Deseas irte sin guardar?" si hay cambios.
- **Marcar como leído**: estado `finished` y `finishDate = hoy`.

**Fanfic** (`FanficSection`, `FanficSearch`, `FanficDataDisplay`, `FanficFormModal`, `FanficDetailModal`): misma arquitectura (incluido el menú contextual con *Ver portada* y los envíos al plan y a Lecturas anuales).

- Orden por defecto: fandom → título. Filtros: texto, fandom, rating, estado de lectura, solo favoritos, vista y orden.
- Galería: badge de **rating** coloreado (esquina superior izquierda), fandom como etiqueta sobre el título, ship destacado bajo él, páginas con icono y separador de miles, estrella de favorito junto a la etiqueta de fandom.
- Formulario: título, autores (separados por comas), fandoms (chips + alta rápida), ships (solo los de los fandoms elegidos + alta rápida; se exige al menos un fandom y un ship), rating, palabras, capítulos, **páginas calculadas automáticamente** (`ceil(palabras/300 + capítulos·0.6)`, control deshabilitado pero guardado con `getRawValue()`), estado, veces leído, idioma, trigger warnings, tags, resumen, URL del archivo, URL original, URL de portada, fechas y notas.
- Ficha: añade enlaces "Enlace original" y "Archivo descargado" cuando existen.
- La validez del formulario se expone como signal (`toSignal(form.statusChanges)`) para que `canSubmit` se recalcule.

### 11.4 Lecturas anuales (`/yearly-readings`)

- Selector de año (`YearlyReadingsSearch`): los años de las lecturas existentes más, por cada lectura **en curso** (sin fecha de fin), todos los años posteriores al suyo hasta el actual, porque se arrastra a ellos. Cabecera: *Descargar imagen del año* y *Añadir lectura* (solo admin) y un **botón de orden** (tooltip con el orden actual) que invierte el sentido.
- **Lecturas del año visible** (`getByYearIncludingOngoing`): las del propio año más las de años anteriores que siguen en curso. Orden base `asc`: fecha de fin → id, con las que no tienen fecha al final; `desc` es su inverso exacto (primero las en curso y después las finalizadas, de la más reciente a la más antigua).
- **Resumen "n lecturas · n páginas"**: las lecturas finalizadas suman sus páginas totales; las que siguen en curso (también las arrastradas) suman **solo las páginas de sus registros de avance** (`reading_progress`) dentro del año visible, no sus páginas totales. Los invitados no cuentan los avances de hoy.
- **Gráfico de páginas por lectura** (`ReadingPagesChart`) sobre la galería (no sale en la imagen descargable): ver más abajo.
- "Estantería" de portadas. Las lecturas en curso muestran badge **Leyendo** y `ReadingProgressBar` bajo la portada; las finalizadas, su fecha de fin con el mes abreviado a 3 letras (sin barra).
- **Clic en la tarjeta** → `ReadingDetailModal` (páginas, inicio, fin, **Biblioteca** enlazada, media por día, máximo en un día con su fecha y gráfico "Páginas por día"). Admin: botón "Editar" y botón para enlazar/cambiar/quitar el enlace.
- **Menú ⋮**: Ver detalle · Ver en biblioteca · Ver portada (si hay portada) · *(admin)* Editar · *(admin, solo en curso)* Registrar avance · Histórico de avances · *(admin, tras divisor)* Eliminar (con confirmación, `DialogService`).
- **`ReadingProgressHistoryModal`**: tabla Fecha / Página / % / Avance; orden por fecha descendente si está en curso, ascendente si finalizada (invertible). Registrar, editar y eliminar solo para admin y solo si la lectura no está finalizada. Para invitados se omiten los registros de hoy.
- **`ReadingProgressFormModal`** (en `shared`, 480 px): fecha (limitada al rango inicio–fin de la lectura), página y porcentaje con cálculo bidireccional en caliente (el campo no escrito se deduce), check **Marcar como completado** (página = total, 100 %, campos deshabilitados; al guardar fija la fecha de fin de la lectura) y panel desplegable de **calculadora Kindle** (botón con tooltip "Mostrar/ocultar calculadora"; al aplicar la página calculada el panel se oculta). La **posición total es propia de cada lectura** (`yearly_readings.total_position`): varios libros en curso por posición no se pisan. El control "Total" nace **bloqueado** si la lectura ya tiene total (si no lo tiene, nace desbloqueado); el botón lápiz lo desbloquea y el de guardar lo persiste con `YearlyReadingService.update` (no llama si el valor no ha cambiado; vacío borra el total). Los controles de la calculadora están fuera del `FormGroup`, así que no afectan a "¿Deseas irte sin guardar?". La fórmula es la de la calculadora de Folio con las páginas totales de la propia lectura.
- **`YearlyReadingsFormModal`**: título, autores (comas), páginas, fechas (validador de rango), URL de portada y autocompletado "Buscar en la biblioteca" (libros, tomos y fanfics; solo los fanfics aportan páginas) que además establece el enlace. Cada resultado indica con un icono si el elemento ya se ha **leído** (`isRead`: finalizado o leído al menos una vez) sin alterar la alineación, y se ordenan por serie → nº de volumen → título (sin serie, por título; `compareLibrarySuggestions`). Antes de guardar se ejecuta la sincronización con la biblioteca (§12.1).
- **Descarga de imagen del año (admin)** — ver §12.3.

**Gráfico de páginas por lectura** (`ReadingPagesChart`): barras con las páginas de cada lectura **completa** (con fecha de fin) del año, en el orden de la galería.

- Cada barra toma su color de la portada (el mismo cálculo que la cronología de la home) y muestra la misma tarjeta que las barras de esa cronología: al pasar el ratón en escritorio y al tocar la barra en móvil (la tarjeta se cierra al tocar fuera o al hacer scroll).
- **Eje** con números redondos escritos sobre cada raya (sin columna propia). Si una lectura destaca muchísimo sobre la segunda, el eje se corta un poco por encima de esta y la barra gigante se dibuja truncada con su cifra siempre visible. Línea de **media** de páginas por lectura.
- Con columnas suficientemente anchas, la portada va como **miniatura** en la punta de la barra; si no caben, como portada difuminada dentro de la barra. Marcas de **mes** bajo la base según la fecha de fin.
- Ocupa el 100 % del ancho del contenedor y sin márgenes laterales: su primera barra queda alineada con el borde izquierdo de la primera portada de la galería y la última con el borde derecho de la última columna.

### 11.5 Plan de lectura (`/reading-plan`, solo admin)

- Lista sin paginación ordenada por `order`, con **arrastrar y soltar** (CDK `CdkDropList`/`CdkDrag`/`CdkDragHandle`). Al soltar se reordena en local y se persiste solo el **tramo afectado** (`reorder`).
- Contador "n lecturas en cola". Miniatura de portada que se amplía al pasar el ratón (solo escritorio).
- **Acciones**: un único botón de menú ⋮ en la última columna, en escritorio y en móvil, con *Ver en biblioteca* · *Enviar a Lecturas anuales* · *Editar* · *(divisor)* *Eliminar*. En móvil se ocultan además portada, autores y columna de páginas (las páginas pasan bajo el título).
- **Ver en biblioteca** busca el elemento por título y autor (§12.1) y abre su ficha; si no lo encuentra muestra el mismo aviso que desde Lecturas anuales.
- **`ReadingPlanFormModal`**: como el de lecturas anuales sin fechas ni `order`; el `order` del alta es el último de la cola; autocompletado desde la biblioteca con el mismo indicador de leído/no leído y el mismo orden (serie → volumen → título) que `YearlyReadingsFormModal`.
- **`SendToYearlyReadingModal`**: fecha de inicio (hoy por defecto) y de fin (vacía, con validador de rango). Ejecuta la sincronización con la biblioteca (§12.1), crea la lectura (`year` = año de inicio, copia título/autores/páginas/portada y el enlace localizado) y **elimina el ítem del plan**. Si el usuario cancela una confirmación, no se envía nada.
- Desde la biblioteca también se puede **añadir** elementos al plan (§12.5), con confirmación si ya estaban.

### 11.6 Gestión (`/management`, solo admin)

- `mat-sidenav-container`: menú lateral colapsable en escritorio y superpuesto (*over*) en móvil, con una entrada por maestro: **Autores, Editoriales, Series, Mangas, Fandoms, Ships**.
- Entradas adicionales: **Descargar backup** (§12.4) y **Instalar aplicación** (solo cuando el navegador la ofrece, `canInstall()`).
- Cada maestro usa la tabla genérica **`MasterDataTable<T>`**: columnas por `MasterColumn`, filtro en caliente por cualquier columna, paginación en cliente de **25**, botones editar/borrar sin borde y columna **"Registros"** con el nº de usos (libros + tomos, etc.).
- Un maestro **en uso no se puede eliminar** (botón deshabilitado con tooltip); se revalida antes de borrar.
- Cada maestro tiene su modal de alta/edición (`AuthorFormModal`, `BookSerieFormModal`, `MangaFormModal`, `ShipFormModal`…) con confirmación de descarte.

---

## 12. Flujos transversales

### 12.1 Enlace y sincronización lectura ↔ biblioteca (`LibraryLookupService`)

**Localización de un registro**

1. Si la lectura tiene enlace (`library_type` + `library_id`), se busca por id.
2. Si no hay enlace o el registro ya no existe, se busca por **título y autor** normalizados: minúsculas, sin tildes y sin signos; los autores se comparan sin importar el orden de las palabras ("King, Stephen" = "Stephen King"). Los tomos de manga pueden aparecer como "Título Vol. N" o "Título notas".

**Ver en biblioteca** (menús de Leyendo, de Lecturas anuales y del Plan de lectura): abre la ficha del elemento encontrado (con "Editar" solo para admin); si no hay coincidencia muestra el aviso "No se encontraron coincidencias en la biblioteca." Evita búsquedas simultáneas.

**Enlace manual** (`LibraryLinkPickerModal`): buscador sobre todos los libros, tomos y fanfics (máx. 50 resultados; arranca con el título de la lectura y prioriza coincidencias exactas; muestra editorial/idioma/publicación para distinguir ediciones); permite también "Quitar enlace".

**Sincronización al guardar** (`prepareLibrarySync`, antes de guardar la lectura; devuelve el enlace a guardar y un `apply()` posterior):

| Situación | Comportamiento |
|---|---|
| Edición sin cambios en inicio/fin | No hace nada y conserva el enlace |
| Sin registro asociado | Alerta "¿continuar igualmente?"; si cancela, no se guarda nada |
| Con registro, **alta** | Actualiza la biblioteca sin preguntar |
| Con registro, **edición** | Pregunta si actualizar la biblioteca |
| Error de consulta | Alerta de continuar igualmente |

Reglas de actualización: inicio y fin se copian literalmente; **con fecha de fin** → estado `finished` y `times_read` +1 (solo si antes no tenía fecha de fin, para no contar dos veces); **sin fecha de fin** → estado `reading`. `apply()` no lanza errores: avisa con una notificación. Aplica al alta/edición en Lecturas anuales, al enviar desde el Plan, al enviar desde la biblioteca a Lecturas anuales (§12.5) y al marcar como completado desde la modal de avance.

### 12.2 Registro de avance

`ReadingProgressFormModal` → `ReadingProgressService.create/update` → recálculo de `pages_advanced` de toda la cadena → incremento de `progressChanged` → Home (heatmap, cifras, gráfico mensual, tarjeta Leyendo) y Lecturas anuales se refrescan. Si se marca como completado, la lectura pasa de "Leyendo" a "Últimas lecturas".

### 12.3 Descarga de imagen del año

`html2canvas-pro` (import dinámico) sobre el área de captura: fondo `#17171f`, escala 2 (se reduce con reintentos si el lienzo es demasiado grande), ancho de ventana ≥ 1440 para renderizar siempre en modo escritorio, **7 carátulas por fila** con margen mínimo de 3 rem. La cabecera "Lecturas de AAAA · n lecturas · n páginas" solo existe en la captura (se activa un signal, se espera un tick, se captura y se oculta, porque `html2canvas` no captura `display:none`). El botón de menú de las portadas y el gráfico de páginas por lectura no aparecen en la imagen. Se descarga como `imladris-lecturas-AAAA.png`; en dispositivos táctiles se ofrece además compartir con la hoja nativa (Web Share API).

### 12.4 Backup

`BackupService` lee **19 tablas** (maestros → entidades → puentes → lecturas) paginando de 1000 en 1000 (límite de PostgREST) y genera un único JSON `{ app, version, generatedAt, tables: { <tabla>: filas[] } }`. Es un volcado de **datos**: no incluye estructura ni políticas RLS.

### 12.5 Envío de elementos de la biblioteca al plan y a Lecturas anuales (`LibraryToReadingService`)

Desde el menú contextual (solo admin) de novelas, tomos de manga y fanfics, en galería y tabla. Las páginas del elemento se toman de su ficha (solo los fanfics las tienen); si no hay, `PagesPromptModal` (420 px) las pide y cancelar aborta el envío.

- **`sendToReadingPlan`**: lee la cola actual y, si ya hay un elemento con el **mismo título normalizado** (minúsculas, sin tildes ni signos), pide confirmación ("Ya está en el plan de lectura" · *Añadir de todos modos* / *Cancelar*) **antes** de pedir las páginas. Añade el elemento al final de la cola (`order` = máximo + 1) y avisa con una notificación.
- **`sendToYearlyReadings`**: crea una lectura **en curso** (inicio = hoy, sin fecha de fin, `year` = año de inicio) enlazada al elemento. Antes ejecuta `prepareLibrarySync` (§12.1), que deja el registro de la biblioteca en estado *leyendo* con la fecha de inicio; si el usuario cancela una confirmación no se crea nada. Quien llama debe recargar la biblioteca porque el registro puede haber cambiado.

### 12.6 Diálogos propios y visor de portada

- **`DialogService`** sustituye a `confirm()` y `alert()` nativos por modales propias (`ConfirmDialog`, 420 px): `confirm(data)` devuelve `true` si se acepta y `false` si se cancela o se cierra la modal (clic fuera, Escape); `alert(data)` muestra un aviso con un solo botón (`hideCancel`). `confirmColor`: `tertiary` para acciones afirmativas y `secondary` para destructivas o de descarte.
- **`confirmDiscardChanges(dialog, form)`**: si el formulario está `dirty` pregunta "¿Deseas irte sin guardar?" (*Salir sin guardar* / *Seguir editando*) antes de cerrar una modal.
- **`CoverViewerService.open({ coverUrl, title, subtitle })`**: abre `CoverViewerDialog` con la portada ampliada; no abre nada si no hay URL. En móvil (≤ 767 px) ocupa toda la pantalla y en escritorio `maxWidth: 95vw`; el marco se ajusta al tamaño real de la imagen. Lo usa la opción **Ver portada** de los menús de Biblioteca (novelas, tomos y fanfics), de las tarjetas de Lecturas anuales y de la tarjeta Leyendo de la home.

---

## 13. Componentes, directivas, pipes y utilidades compartidas

| Elemento | Función |
|---|---|
| `LoginDialog` | Inicio de sesión (380 px) |
| `ConfirmDialog` | Modal genérica de confirmación/aviso (la usan `DialogService` y `confirmDiscardChanges`) |
| `CoverViewerDialog` | Visor de portada ampliada (lo abre `CoverViewerService`) |
| `ReadingProgressBar` | Barra de % absoluta al pie de la portada (solo lecturas en curso) |
| `ReadingDailyChart` | Gráfico "Páginas por día" desde el inicio de la lectura; columnas de ancho entero en píxeles de dispositivo, scroll horizontal arrastrable y solo se pinta una columna si cabe entera |
| `ReadingHeatmap` | Mapa de calor con título/resumen opcionales |
| `ReadingProgressFormModal` | Alta/edición de avance, con calculadora de posición Kindle (posición total propia de cada lectura) |
| `CoverPreviewDirective` | Portada ampliada al pasar el ratón |
| `ThousandsPipe` | Separador de miles en formato español (`1.234`) |
| `adminGuard` | Protege rutas de admin |
| `confirmDiscardChanges(dialog, form)` | "¿Deseas irte sin guardar?" (clic fuera, Escape, cancelar) |
| `compareLibrarySuggestions` / `isRead` | Orden (serie → volumen → título) e indicador de leído de los resultados del buscador de biblioteca de las modales de alta |
| `dateRangeValidator` | Valida inicio ≤ fin |
| `AppDateAdapter`, `SpanishPaginatorIntl` | Fechas `dd/MM/yyyy` y textos del paginador en español |

---

## 14. Estilos y diseño

- **Parcial `_library-card.scss`**: `.library-gallery`, `.library-card*` (incluye `__fandom-tag`, `__ship`, `__rating-badge`, `__menu-trigger`), tablas `library-table`, preview de portada. Las clases compartidas entre componentes hermanos **deben vivir aquí**, no en el CSS de uno de ellos (encapsulación de Angular).
- **`_home-shared.scss`**: paneles y cabeceras de Home (`@use 'home-shared';` en `styles.scss`).
- **Botón de menú de tarjeta**: `.library-card__menu-trigger` lleva `position/top/right/left` con `!important` porque Material aplica reglas con doble clase de mayor especificidad; **no quitarlos**.
- **Scrollbar global** muy fina (3 px) integrada con el fondo.
- **Cronología**: sus variables (`--tl-line`, `--tl-month-line`, `--tl-bar-fallback`, `--tl-scroll-*`) se declaran en `:host` de `reading-timeline.css`; usa `color-mix()`, razón por la que la exportación de imágenes usa `html2canvas-pro`.
- **Convenciones**: BEM con `&__`, custom properties en `:host`, `OnPush`, modales a pantalla completa en móvil, navbar *sticky*.
- **Páginas**: sin `.container` en escritorio (referencia: Lecturas anuales, ancho completo); la calculadora sí lo usa.
- Los títulos de diálogo necesitan `!important` en `styles.scss` para ganar a `.mat-mdc-dialog-title`.

---

## 15. PWA

- `index.html`: `lang="es"`, `theme-color`, `manifest.webmanifest`, `apple-touch-icon`, fuentes de Google (Roboto/Material Icons).
- `ngsw-config.json` + `provideServiceWorker` (desactivado en desarrollo).
- **`PwaInstallService`**: guarda `beforeinstallprompt` (con `preventDefault()`), detecta modo standalone y `appinstalled`; la instalación se lanza desde Gestión.
- **`PwaUpdateService`**: con `VERSION_READY` muestra un snackbar "Hay una nueva versión de Imladris disponible." con acción "Recargar"; además llama a `checkForUpdate()` al volver a la pestaña.
- Decisión de producto: PWA elegida frente a Tauri/Electron/Capacitor.

---

## 16. Persistencia en el navegador

| Clave | Contenido | Dónde |
|---|---|---|
| `imladris:library-filters` | Filtros, orden, vista y tipo de la biblioteca | `LibrarySearch` |
| `imladris:library-active-tab` | Pestaña activa de Biblioteca | `Library` |
| `folio:kindle-data` | Posición total, páginas totales e historial de la calculadora | `PagesCalculatorComponent` (la modal de avance ya no la usa: guarda la posición total de cada lectura en `yearly_readings.total_position`) |
| Sesión Supabase | Token de Auth | `supabase-js` |

Todas las lecturas/escrituras van en `try/catch` con degradación silenciosa.

---

## 17. Convenciones de código y decisiones de producto

### Angular

- Componentes **standalone** (sin declararlo, es el valor por defecto) y **OnPush**.
- `signal()`, `computed()`, `toSignal()`, `effect()`; `input()`/`input.required()` y `output()`.
- Formularios reactivos; los campos de autocompletado usan `FormControl` **fuera del `FormGroup` principal**.
- Rutas lazy con `loadComponent`; inyección con `inject()`; privados con prefijo `_`.
- **`form.invalid`/`form.valid` no son signals**: dentro de un `computed()` no registran dependencia; usar `toSignal(form.statusChanges, { initialValue: form.status })`.
- Todo botón guardar incluye `form.invalid` en `[disabled]` además de `saving()`/`loading()`.
- Modal con cambios sin guardar → `confirmDiscardChanges`.
- Confirmaciones y avisos → `DialogService` (modal propia), no `confirm()`/`alert()` nativos.
- `mat-menu`: los `(click)` de `mat-menu-item` **no** llevan `stopPropagation()`; solo el botón disparador.
- Fichas de detalle de solo lectura; "Editar" devuelve `{ edit: true }` y el llamante abre el formulario.

### Datos

- Servicios con `toXxx()`/`toRow()`; N:M por sync; fechas `yyyy-mm-dd` con getters locales; filtrado en cliente.
- Idempotencia de seeds SQL: tras `INSERT … WHERE NOT EXISTS`, un `UPDATE … WHERE campo IS NULL`.
- La seguridad vive en RLS, no en guards.

### Reglas de producto relevantes

- `end_date` opcional: sin fecha = en curso. Orden de Lecturas anuales: fecha de fin → id (sin fecha al final); en Home, inverso. Una lectura en curso aparece también en los años posteriores al suyo mientras siga en curso.
- En el resumen de páginas de Lecturas anuales, las lecturas en curso solo cuentan las páginas de sus registros de avance del año visible.
- Lecturas finalizadas: sin barra de progreso, sin "Registrar avance", histórico de solo lectura, ficha con gráfico diario.
- Solo el admin crea/edita/borra `reading_progress`.
- La posición total del Kindle se guarda por lectura (`yearly_readings.total_position`), no de forma global.
- Antes de enviar a la cola del plan un elemento que ya está en ella (mismo título normalizado) se pide confirmación.
- En móvil todas las modales ocupan pantalla completa; el botón de sesión va en el menú hamburguesa.
- Las secciones de Home que muestran un número fijo de entradas usan menos en móvil.
- Los datos nuevos en un componente no deben descolocar el resto de la maquetación.

---

## 18. Puntos no verificados directamente

No se han podido contrastar con el código indexado: contenido de `db_scripts/` (incluidas las restricciones y `ON DELETE` de las claves foráneas, la restricción de `library_type`/`library_id` y el script que crea `yearly_readings.total_position`, deducida del código del servicio y de la modal de avance), `.github/workflows/*.yml`, `ngsw-config.json`, `manifest.webmanifest`, `scripts/supabase-ping.mjs`, `styles.scss`/`material-theme.scss` completos y las columnas exactas de la tabla de fanfics tras los últimos cambios. Tampoco se ha revisado `home.html` línea a línea: la posición de la cronología al final de la página se deduce de la decisión de producto registrada. Estas partes se describen a partir de cómo las usan los componentes revisados y de las decisiones de producto registradas.

Observaciones menores del código:

1. Las confirmaciones y avisos usan `DialogService` (modal propia) por decisión de producto, pero no se ha vuelto a comprobar línea a línea que en Plan de lectura y Gestión no quede ningún `confirm()`/`alert()` nativo.
2. `countries/` (Gestión) es un componente vacío sin uso aparente.
3. `adminGuard` protege `/management` y `/reading-plan` aunque su comentario solo menciona el primero.
4. El nombre `library.consants.ts` conserva una errata intencionada según las convenciones, pero el fichero consultado es `library.constants.ts`; conviene confirmar el nombre real.
5. En `angular.json` la configuración `production` reemplaza `environment.ts` por sí mismo (sin efecto).
6. Tras el enlace automático por título/autor pueden asignarse ediciones equivocadas de una misma obra; por eso existe el enlace manual.
7. Existen dos modales de confirmación: `ConfirmDialog` (compartida, usada por `DialogService`) y `CalculatorConfirmDialog` (propia de la calculadora).
