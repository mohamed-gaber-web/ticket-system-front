/**
 * Clean HTML pasted into the email composer (from Word, Outlook, Gmail, a web
 * page…) down to what the server's sanitizer keeps (backend
 * utils/htmlSanitizer.js — keep the two lists in step), so what the writer sees
 * is what the recipient gets. Formatting survives; scripts, classes, layout and
 * Office junk don't.
 */

const ALLOWED_TAGS = new Set([
  'A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'BR', 'P', 'DIV', 'SPAN', 'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'CODE', 'HR', 'TABLE', 'THEAD', 'TBODY',
  'TR', 'TD', 'TH', 'FONT', 'SUB', 'SUP', 'SMALL', 'BIG', 'MARK', 'INS', 'DEL',
]);
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'META', 'LINK', 'TITLE', 'XML']);

const ALLOWED_CSS = [
  'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'text-decoration', 'text-decoration-line', 'text-align', 'line-height',
  'margin-left', 'margin-right', 'padding-left', 'padding-right', 'text-indent', 'direction',
];
const SAFE_CSS_VALUE = /^[#a-z0-9\s,.%'"-]+$|^(rgba?|hsla?)\([0-9\s,.%]+\)$/i;
const SAFE_URL = /^(https?:\/\/|mailto:|tel:)/i;

/** 0 (black) … 1 (white) for a CSS colour string, or null when it can't tell. */
export const colorLightness = (value: string): number | null => {
  const v = value.trim().toLowerCase();
  let rgb: number[] | null = null;
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const fn = v.match(/^rgba?\(([^)]+)\)$/);
  if (fn) {
    const parts = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (parts.length >= 4 && parts[3] === 0) return null; // fully transparent
    rgb = parts.slice(0, 3);
  }
  if (v === 'white') rgb = [255, 255, 255];
  if (v === 'black') rgb = [0, 0, 0];
  if (!rgb || rgb.some((n) => Number.isNaN(n))) return null;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
};

/**
 * Copying from a dark screen (this app in dark mode, a dark web page) puts
 * near-white text and near-black backgrounds into the clipboard, which would be
 * unreadable on a white email. Those are left out; real colours stay.
 */
const isThemeColor = (prop: string, value: string) => {
  const l = colorLightness(value);
  if (l === null) return false;
  return (prop === 'color' && l > 0.85) || (prop === 'background-color' && (l < 0.25 || l > 0.97));
};

const cleanStyle = (style: CSSStyleDeclaration) =>
  ALLOWED_CSS.map((prop) => {
    const value = style.getPropertyValue(prop).trim();
    if ((prop === 'color' || prop === 'background-color') && isThemeColor(prop, value)) return null;
    if (!value || value.length > 120 || !SAFE_CSS_VALUE.test(value) || /expression|javascript|url|\\/i.test(value)) return null;
    return `${prop}: ${value}`;
  })
    .filter(Boolean)
    .join('; ');

const cleanNode = (node: Node, doc: Document): Node[] => {
  if (node.nodeType === Node.TEXT_NODE) return [doc.createTextNode(node.textContent ?? '')];
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (DROP_WITH_CONTENT.has(tag) || tag.includes(':')) return [];
  const children = Array.from(el.childNodes).flatMap((c) => cleanNode(c, doc));
  if (!ALLOWED_TAGS.has(tag)) return children; // unwrap, keep the text

  const out = doc.createElement(tag.toLowerCase());
  const style = cleanStyle(el.style);
  if (style) out.setAttribute('style', style);
  const dir = el.getAttribute('dir');
  if (dir && /^(ltr|rtl|auto)$/i.test(dir)) out.setAttribute('dir', dir);
  if (tag === 'A') {
    const href = el.getAttribute('href')?.trim();
    if (href && SAFE_URL.test(href)) out.setAttribute('href', href);
  }
  if (tag === 'FONT') {
    const face = el.getAttribute('face');
    const color = el.getAttribute('color');
    const size = el.getAttribute('size');
    if (face && /^[a-z0-9\s,'"-]{1,120}$/i.test(face)) out.setAttribute('face', face);
    if (color && /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i.test(color) && !isThemeColor('color', color)) out.setAttribute('color', color);
    if (size && /^[+-]?[1-7]$/.test(size)) out.setAttribute('size', size);
  }
  children.forEach((c) => out.appendChild(c));
  return [out];
};

/** Pasted HTML → safe, formatted HTML for the editor. */
export const cleanPastedHtml = (html: string): string => {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const out = document.implementation.createHTMLDocument('');
  const wrap = out.createElement('div');
  Array.from(parsed.body.childNodes).flatMap((n) => cleanNode(n, out)).forEach((n) => wrap.appendChild(n));
  return wrap.innerHTML;
};

/** Fonts offered in the toolbar — the web-safe ones every mail client renders. */
export const EMAIL_FONTS: { label: string; value: string }[] = [
  { label: 'Sans Serif', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Serif', value: '"Times New Roman", Times, serif' },
  { label: 'Calibri', value: 'Calibri, Carlito, sans-serif' },
  { label: 'Segoe UI', value: '"Segoe UI", Tahoma, sans-serif' },
  { label: 'Tahoma', value: 'Tahoma, Geneva, sans-serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Garamond', value: 'Garamond, serif' },
  { label: 'Trebuchet', value: '"Trebuchet MS", sans-serif' },
  { label: 'Fixed width', value: '"Courier New", Courier, monospace' },
];

/** execCommand('fontSize') levels, labelled like Gmail. */
export const EMAIL_FONT_SIZES: { label: string; value: string; preview: string }[] = [
  { label: 'Small', value: '2', preview: '12px' },
  { label: 'Normal', value: '3', preview: '14px' },
  { label: 'Large', value: '5', preview: '20px' },
  { label: 'Huge', value: '7', preview: '30px' },
];

/** The colour grid of the text-colour / highlight pickers. */
export const EMAIL_COLORS = [
  '#000000', '#434343', '#666666', '#999999', '#cccccc', '#efefef', '#ffffff',
  '#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8',
  '#0000ff', '#9900ff', '#ff00ff', '#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc',
  '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc', '#003a8f',
  '#d83a03', '#1c4587', '#274e13', '#7f6000', '#20124d', '#4c1130', '#0b5394',
];
