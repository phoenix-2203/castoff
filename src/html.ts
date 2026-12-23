/** A piece of a page that is safe as it is. It only comes from the `html` tag, or from a file of our own. */
export class Html {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

export type Piece = Html | string | number | null | readonly Piece[];

const ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Fills in a template. Every value is escaped, for text and for an attribute in quotes, unless it is a piece already. */
export function html(parts: TemplateStringsArray, ...values: Piece[]): Html {
  const filled = values.map((value, i) => show(value) + parts[i + 1]!);
  return new Html(parts[0]! + filled.join(''));
}

function show(value: Piece): string {
  if (value === null) return '';
  if (value instanceof Html) return value.text;
  if (typeof value === 'string' || typeof value === 'number') return escapeText(String(value));
  return value.map(show).join('');
}

/** Also takes out control characters, and the ones that change the direction of text. */
function escapeText(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/[&<>"']/g, (character) => ENTITIES[character]!);
}

/** The address as a browser reads it. Null for anything but a plain https one. */
export function httpsUrl(text: string): string | null {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return url.protocol === 'https:' && url.username === '' && url.password === '' ? url.href : null;
}

/** Null when there is no address, or not one that may be linked. */
export function link(address: string | null, words: string): Html | null {
  const url = address === null ? null : httpsUrl(address);
  return url === null ? null : html`<a href="${url}">${words}</a>`;
}
