/** Forgiving search: ignores case and umlauts, finds parts of words, skipped letters and small typos. */

/** Lower case, no accents, ä → a, ß → ss. */
export const fold = (text: string) =>
  text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");

const words = (text: string) => fold(text).split(/[^a-z0-9]+/).filter(Boolean);

/** Edit distance with swapped neighbours counting once. */
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Letters of `token` in the same order inside one word, starting with the word's first letter. */
function skips(token: string, word: string): boolean {
  if (token[0] !== word[0]) return false;
  let at = 0;
  for (const ch of token) {
    at = word.indexOf(ch, at);
    if (at < 0) return false;
    at++;
  }
  return true;
}

/** How well one search word fits a text: 0 for not at all, up to 100. */
export function fit(token: string, text: string): number {
  const folded = fold(text);
  const parts = words(text);
  if (parts.includes(token)) return 100;
  if (token.length < 2) return 0;
  if (parts.some((w) => w.startsWith(token))) return 90;
  if (token.length >= 2 && folded.includes(token)) return 70;
  const slack = token.length >= 5 ? 2 : token.length >= 4 ? 1 : 0;
  if (slack && parts.some((w) => distance(token, w.slice(0, token.length)) <= slack || distance(token, w) <= slack)) return 55;
  if (token.length >= 4 && parts.some((w) => skips(token, w))) return 35;
  return 0;
}

/**
 * Score of a search for an item described by several texts (name, keys, aliases ...), each with a weight.
 * Every search word has to fit somewhere; 0 means the item does not match.
 */
export function score(query: string, fields: [text: string, weight: number][]): number {
  const tokens = words(query);
  if (!tokens.length) return 1;
  let total = 0;
  for (const token of tokens) {
    const best = Math.max(0, ...fields.map(([text, weight]) => fit(token, text) * weight));
    if (!best) return 0;
    total += best;
  }
  return total / tokens.length;
}
