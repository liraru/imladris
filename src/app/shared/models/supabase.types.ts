import { LANGUAGE } from '@shared/constants';
import { GENRE, DEMOGRAPHIC } from '../constants/categories.constant';
import { COUNTRY } from '../constants/countries.constant';
import { READING_STATUS } from '../constants/reading-status.constant';
import { RATING } from '../constants/rating.constant';
import { YearlyReadingLibraryType } from './yearly-reading.interface';

export interface EditorialRow {
  id: number;
  name: string;
  country: COUNTRY;
  website: string | null;
  logo: string | null;
}

export interface AuthorRow {
  id: number;
  name: string;
  country: COUNTRY;
  notes: string | null;
}

export interface BookSerieRow {
  id: number;
  title: string;
  editorial_id: number;
  editorial?: EditorialRow;
}

export interface BookRow {
  id: number;
  title: string;
  reading_status: READING_STATUS;
  release_date: string | null;
  cover_image_url: string | null;
  adquisition_date: string | null;
  start_date: string | null;
  finish_date: string | null;
  notes: string | null;
  language: LANGUAGE;
  editorial_id: number;
  serie_id: number | null;
  serie_volume: number | null;
  favorite: boolean;
  times_read: number;
  editorial?: EditorialRow;
  serie?: BookSerieRow | null;
  book_authors?: { author: AuthorRow }[];
  book_genres?: { genre: GENRE }[];
}

export interface MangaRow {
  id: number;
  title: string;
  demographic: DEMOGRAPHIC;
  manga_authors?: { author: AuthorRow }[];
  manga_genres?: { genre: GENRE }[];
}

export interface MangaVolumeRow {
  id: number;
  title: string;
  manga_id: number;
  volume_number: number | null;
  reading_status: READING_STATUS;
  release_date: string | null;
  cover_image_url: string | null;
  adquisition_date: string | null;
  start_date: string | null;
  finish_date: string | null;
  notes: string | null;
  language: LANGUAGE;
  editorial_id: number;
  favorite: boolean;
  times_read: number;
  editorial?: EditorialRow;
  manga_volume_authors?: { author: AuthorRow }[];
}

export interface YearlyReadingRow {
  id: number;
  year: number;
  title: string;
  authors: string[];
  pages: number;
  start_date: string;
  end_date: string | null;
  cover_url: string | null;
  library_type: YearlyReadingLibraryType | null;
  library_id: number | null;
  total_position: number | null;
}

export interface ReadingProgressRow {
  id: number;
  reading_id: number;
  record_date: string;
  page: number;
  percentage: number;
  pages_advanced: number;
}

export interface ReadingPlanRow {
  id: number;
  title: string;
  authors: string[];
  pages: number;
  cover_url: string | null;
  order: number;
}

export interface FandomRow {
  id: number;
  name: string;
  origin: string;
}

export interface ShipRow {
  id: number;
  fandom_id: number;
  characters: string[];
  fandom?: FandomRow;
}

export interface FanficRow {
  id: number;
  title: string;
  authors: string[];
  rating: RATING;
  words: number;
  chapters: number;
  pages: number | null;
  reading_status: READING_STATUS;
  release_date: string | null;
  adquisition_date: string | null;
  start_date: string | null;
  finish_date: string | null;
  trigger_warnings: string[] | null;
  language: LANGUAGE;
  tags: string[] | null;
  summary: string | null;
  file_url: string | null;
  original_url: string | null;
  cover_url: string | null;
  notes: string | null;
  favorite: boolean;
  times_read: number;
  fanfic_fandoms?: { fandom: FandomRow }[];
  fanfic_ships?: { ship: ShipRow }[];
}
