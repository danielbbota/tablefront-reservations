/**
 * How a calendar date is written everywhere a person reads or picks one:
 * day/month/year. A native <input type="date"> writes it in the order of the
 * BROWSER's language (month first on a US-English browser), whatever the
 * language of the business, so date fields show this text instead.
 */
export function displayDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export const DATE_PLACEHOLDER = '– – / – – / – – – –';
