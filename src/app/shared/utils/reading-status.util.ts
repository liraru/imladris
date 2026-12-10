import { READING_STATUS } from '../constants/reading-status.constant';

/**
 * Un elemento de la biblioteca se considera leído si está finalizado o si ya se ha leído
 * al menos una vez (`timesRead`).
 */
export function isRead(item: { readingStatus: READING_STATUS; timesRead: number }): boolean {
  return item.readingStatus === READING_STATUS.FINISHED || item.timesRead > 0;
}
