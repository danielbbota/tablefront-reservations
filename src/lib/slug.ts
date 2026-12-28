/**
 * Turns what the admin typed into a URL slug. Accented letters keep their base
 * letter (Açoteia → acoteia, Zürich → zurich, crème → creme) instead of being
 * dropped; anything else that is not a-z or 0-9 becomes a single hyphen.
 */
export function toSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/gi, 'ae')
    .replace(/œ/gi, 'oe')
    .replace(/ø/gi, 'o')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}
