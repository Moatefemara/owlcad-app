/**
 * JCAD Mobile: recovery of Arabic text stored in legacy AutoCAD encodings.
 *
 * Two distinct things produce "Arabic that shows up as Latin letters":
 *
 * 1. cp1256 bytes read as Latin-1. The string carries characters in
 *    0x80-0xFF and decodes to Arabic only through the Windows-1256 table.
 *
 * 2. The Arabic keyboard layout. Text typed with the Windows Arabic (101)
 *    layout into a drawing whose style has no Unicode mapping is stored as the
 *    Latin keys that produced it, and the SHX font on the other side was what
 *    turned those keys into Arabic glyphs. On screen that reads as gibberish
 *    like "hgpshfhJ", which is "الحسابات" key for key (h=ا, g=ل, p=ح, s=س,
 *    f=ب, j=ت). No byte-level decoding can fix that; the keys have to be mapped
 *    back through the same layout.
 *
 * Both are reversible, and both are gated so ordinary English labels are left
 * alone: the keyboard path only fires when the text style points at an Arabic
 * font, or when the string carries the unmistakable "ال" key pair ("hg") that
 * English text practically never produces.
 *
 * © 2026 OWLEMAR · Mohamed Atef Emara. All Rights Reserved.
 */

const ARABIC_RANGE = /[\u0600-\u06FF]/;
const LATIN1_HIGH = /[\u0080-\u00FF]/;

/** Windows Arabic (101) layout: Latin key -> Arabic letter. */
const KEY_TO_ARABIC: Record<string, string> = {
  q: 'ض',
  w: 'ص',
  e: 'ث',
  r: 'ق',
  t: 'ف',
  y: 'غ',
  u: 'ع',
  i: 'ه',
  o: 'خ',
  p: 'ح',
  '[': 'ج',
  ']': 'د',
  a: 'ش',
  s: 'س',
  d: 'ي',
  f: 'ب',
  g: 'ل',
  h: 'ا',
  j: 'ت',
  k: 'ن',
  l: 'م',
  ';': 'ك',
  "'": 'ط',
  z: 'ئ',
  x: 'ء',
  c: 'ؤ',
  v: 'ر',
  b: 'لا',
  n: 'ى',
  m: 'ة',
  ',': 'و',
  '.': 'ز',
  '/': 'ظ',
  // the key left of 1 is ذ on the Arabic (101) layout; Shift on it is the shadda
  '`': 'ذ',
};

/**
 * Shifted keys whose Arabic value is a distinct letter rather than a diacritic.
 * Every other capital falls back to its unshifted letter, which is what a
 * capitalised word typed in this layout actually means.
 */
const SHIFTED_KEY_TO_ARABIC: Record<string, string> = {
  H: 'أ',
  Y: 'إ',
  G: 'لأ',
  T: 'لإ',
  N: 'آ',
  B: 'لآ',
};

/**
 * Shift + punctuation keys. The Arabic SHX fonts used on Egyptian drawings
 * (sosa, xarb, arab-5...) draw the shifted punctuation key as the same letter
 * as its unshifted key, the way they draw capitals: in Plot 274 "th:S" is
 * "فاكس" (':' = ك), "hgo>kI" is "الخزنه" ('>' = ز), "Hgkv{S" is "النرجس"
 * ('{' = ج). Without these the letter stays as a bare symbol mid-word.
 */
const SHIFTED_PUNCT_TO_ARABIC: Record<string, string> = {
  ':': 'ك',
  '"': 'ط',
  '{': 'ج',
  '}': 'د',
  '<': 'و',
  '>': 'ز',
  '?': 'ظ',
  '~': 'ّ',
};

/**
 * Capitals that these fonts draw as a different letter from their lowercase
 * key. Plot 274: "X,tdS" is "أوفيس" and the title's "Xlhl" is "أمام", while
 * lowercase 'x' stays the bare hamza of the keyboard layout.
 */
const CAPITAL_EXCEPTIONS: Record<string, string> = {
  X: 'أ',
};

/**
 * Codes above 127 that the Egyptian Arabic SHX fonts (sosa and its relatives)
 * use for letters the keyboard layout has no key for, by byte. Seen in a door
 * schedule drawn with sosa: "j,wd\x9F" is "توصيف" (0x9F = ف at the end of a
 * word) and "H\x92f,HF" is "الأبواب" (0x92 = لأ). The reader hands these over
 * as the Windows-1252 character of the byte ("Ÿ", "’"), or, in a drawing whose
 * code page is Arabic, as the Windows-1256 letter of the same byte, so both
 * are turned back into the byte first.
 */
const HIGH_BYTE_TO_ARABIC: Record<number, string> = {
  // read from the glyphs of SOSA.SHX (= XARAB.SHX) and XARB.SHX themselves
  0x7f: 'ه', 0x8c: 'ه', 0x8d: 'ه',
  0x91: 'لأ', 0x92: 'لأ',
  0x96: 'ص', 0x98: 'ض', 0x9a: 'ح', 0x9c: 'ف', 0x9d: 'خ', 0x9e: 'ق', 0x9f: 'ف',
  0xa4: 'لآ', 0xa5: 'لآ', 0xa7: 'ى',
  0xb0: 'ج', 0xb1: 'ح', 0xb2: 'خ',
  0xca: 'ك', 0xe2: 'م', 0xe5: 'ي', 0xeb: 'ئ', 0xee: 'ء',
  0xe8: 'Ø', 0xed: 'Ø', 0xf1: '±', 0xf6: '÷',
};

/** SOSA / XARAB / XARB draw n and N as آ, and x as أ (their glyphs, not the keyboard's ى and ء) */
const SOSA_FAMILY = /\b(sosa|x_?-?arab\w*|xarb\w*|aarb)(\.shx)?\b/i;
const SOSA_LETTERS: Record<string, string> = { n: 'آ', N: 'آ', x: 'أ', X: 'أ' };

const CP1252_HIGH = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';
let cp1256Rev: Map<string, number> | null = null;
/** The byte a non-ASCII character came from, read either as Windows-1252 or as Windows-1256; -1 when it can't have come from one byte. */
export function legacyByteOf(ch: string): number {
  const c = ch.codePointAt(0) ?? 0;
  if (c < 0x80) return c;
  if (c >= 0xa0 && c <= 0xff) return c;
  const i = CP1252_HIGH.indexOf(ch);
  if (i >= 0) return 0x80 + i;
  if (!cp1256Rev) {
    cp1256Rev = new Map();
    try {
      const dec = new TextDecoder('windows-1256');
      for (let b = 0x80; b <= 0xff; b += 1) { const u = dec.decode(new Uint8Array([b])); if (u && u !== '\uFFFD') cp1256Rev.set(u, b); }
    } catch { /* engines without the table */ }
  }
  return cp1256Rev.get(ch) ?? -1;
}

/** Arabic tatweel (kashida), drawn by '_' inside a word in these fonts. */
const TATWEEL = '\u0640';

/**
 * Some of these fonts draw one letter with two keys overprinted: in Plot 274
 * "hgl\"'fO" is "المطبخ" (\"' = ط) and "Hg{}]d]M" is "الجديدة" ({} = ج), while
 * the same letters also appear as a single key elsewhere ("lk'rm", "Hgkv{S").
 * The pair is one letter, so it is collapsed before mapping.
 */
function collapseOverprintedPairs(text: string): string {
  return text.replace(/"'|'"/g, "'").replace(/\{\}|\}\{/g, '{');
}

export interface LegacyArabicResult {
  text: string;
  /** How the text was recovered. `none` means it was returned untouched. */
  method: 'none' | 'cp1256' | 'keyboard';
  /** 0-1, share of characters the keyboard map covered. */
  confidence: number;
}

export function containsArabic(text: string): boolean {
  return ARABIC_RANGE.test(text);
}

/** Decodes a Latin-1 looking string as Windows-1256 bytes. */
export function decodeCp1256(text: string): string {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes[i] = code > 0xff ? 0x3f : code;
  }
  try {
    return new TextDecoder('windows-1256').decode(bytes);
  } catch {
    // Engines without the single-byte table: keep the original.
    return text;
  }
}

/**
 * Font/style names that are Arabic SHX fonts. The old test also matched
 * "ar.*shx", which is true of "standard.shx" or "architxt.shx", so plain
 * English notes in such a style were turned into Arabic letters.
 */
function arabicFontHint(fontOrStyleName?: string): boolean {
  if (!fontOrStyleName) return false;
  return /arab|عرب|xarb|(^|[^a-z])arb|sosa|suss|nask|kufi|farsi|thuluth|roqa|ruq|diwan|simplex_ar|(^|[^a-z])ar[._-]|(^|[^a-z])(ar|arb)\d*\.shx$/i.test(fontOrStyleName);
}

/**
 * Maps a string of Latin keys back to Arabic.
 * Returns the coverage ratio so callers can decide whether to trust it.
 */
export function transliterateArabicKeyboard(text: string, sosa = false): { text: string; confidence: number } {
  const chars = Array.from(collapseOverprintedPairs(text));
  const mapsToLetter = (ch: string | undefined): boolean => {
    if (!ch) return false;
    if (/[a-z]/i.test(ch)) return true;
    return Boolean(KEY_TO_ARABIC[ch] || SHIFTED_PUNCT_TO_ARABIC[ch]);
  };
  let out = '';
  let mapped = 0;
  let considered = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    // A run of '_' between two letters of the same word is tatweel stretching
    // the word ("HBvq_________D" = "الأرضـــي"); a run at a word edge is a rule
    // line under a title and stays as it is.
    if (ch === '_') {
      let j = i;
      while (j < chars.length && chars[j] === '_') j += 1;
      const inWord = mapsToLetter(chars[i - 1]) && mapsToLetter(chars[j]);
      out += (inWord ? TATWEEL : '_').repeat(j - i);
      i = j - 1;
      continue;
    }
    if (ch.charCodeAt(0) > 0x7e) {
      const b = legacyByteOf(ch);
      const hi = b >= 0 ? HIGH_BYTE_TO_ARABIC[b] : undefined;
      if (hi) { out += hi; mapped += 1; considered += 1; continue; }
      // an Arabic letter the reader already decoded from the code page stays as it is
      if (ARABIC_RANGE.test(ch)) { out += ch; mapped += 1; considered += 1; continue; }
      considered += 1;
      out += ch;
      continue;
    }
    const lower = ch.toLowerCase();
    const isLetter = /[a-z]/.test(lower);
    // Punctuation keys are letters only inside words. Next to a digit they are
    // the number's own separator: "1.00" in an Arabic-font dimension style must
    // not become "1ز00", nor "2/3" become "2ظ3".
    if (!isLetter && (/[0-9]/.test(chars[i - 1] ?? '') || /[0-9]/.test(chars[i + 1] ?? ''))) {
      out += ch;
      continue;
    }
    if (sosa && SOSA_LETTERS[ch]) {
      out += SOSA_LETTERS[ch];
      mapped += 1;
      considered += 1;
      continue;
    }
    if (CAPITAL_EXCEPTIONS[ch]) {
      out += CAPITAL_EXCEPTIONS[ch];
      mapped += 1;
      considered += 1;
      continue;
    }
    // A word-final 'u' straight after alef is the hamza of "-اء": the fonts
    // draw final ع with 'U' ("ahvU" = "شارع"), and the head of 'u' is the
    // hamza shape, which is how ":ivfhu" spells "كهرباء".
    if (ch === 'u' && (chars[i - 1] === 'h' || chars[i - 1] === 'H') && !/[a-z]/i.test(chars[i + 1] ?? '')) {
      out += 'ء';
      mapped += 1;
      considered += 1;
      continue;
    }
    // Letters map through the unshifted layout whatever their case: drawings in
    // the wild carry CAPS ("Hglsr'" is the Arabic for plan), and the Shift+letter
    // Arabic symbols would turn that into a hamza form instead.
    const shifted = isLetter ? undefined : SHIFTED_KEY_TO_ARABIC[ch] ?? SHIFTED_PUNCT_TO_ARABIC[ch];
    if (shifted) {
      out += shifted;
      mapped += 1;
      considered += 1;
      continue;
    }
    const mappedChar = KEY_TO_ARABIC[lower];
    if (mappedChar) {
      out += mappedChar;
      mapped += 1;
      considered += 1;
      continue;
    }
    if (isLetter) considered += 1;
    out += ch;
  }
  // Spaces, digits and symbols carry no layout information, so they stay out of
  // the denominator: a title row like "Hglsr' HBtrD gg],v HBvq____D" is fully
  // mapped Arabic keys plus tatweel.
  const confidence = considered === 0 ? 0 : mapped / considered;
  return { text: out, confidence };
}

/** True when the text carries the Arabic "ال" key pair, which English words almost never do. */
function hasArabicArticleKeys(text: string): boolean {
  return /(^|[\s\-_(])hg/.test(text.toLowerCase()) || (text.toLowerCase().match(/hg/g)?.length ?? 0) >= 2;
}

/**
 * Recovers Arabic text from a legacy encoded string.
 *
 * @param raw the string as the DWG/DXF reader produced it
 * @param styleHint text style name or font file, used to recognise Arabic styles
 */
export function recoverLegacyArabic(
  raw: string,
  styleHint?: string,
  options: { styleProvenArabic?: boolean; mode?: 'auto' | 'arabic' | 'latin'; backward?: boolean; rtlFont?: boolean } = {}
): LegacyArabicResult {
  const r = recoverInner(raw, styleHint, options);
  // These fonts draw the string right to left (their glyphs advance to the left),
  // and a "backwards" style mirrors it: either way whoever typed it put the
  // closing bracket first to see "(م)", so read logically the pair is swapped.
  // Both at once cancel out.
  const rtl = options.rtlFont ?? r.method === 'keyboard';
  if (r.method !== 'none' && rtl !== !!options.backward) r.text = r.text.replace(/[()]/g, (c) => (c === '(' ? ')' : '('));
  return r;
}

/** Latin key letters with a few Arabic letters in between: a legacy string whose high bytes were decoded through an Arabic code page. */
function mixedLegacy(text: string): boolean {
  const latin = (text.match(/[a-z]/gi) ?? []).length;
  const arabic = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  return latin >= 3 && arabic > 0 && latin >= arabic * 2;
}

function recoverInner(
  raw: string,
  styleHint: string | undefined,
  options: { styleProvenArabic?: boolean; mode?: 'auto' | 'arabic' | 'latin' }
): LegacyArabicResult {
  const text = raw ?? '';
  if (!text.trim() || options.mode === 'latin') return { text, method: 'none', confidence: 0 };
  const forced = options.mode === 'arabic';
  const styleArabic = forced || options.styleProvenArabic === true || arabicFontHint(styleHint);
  if (containsArabic(text) && !(styleArabic && mixedLegacy(text))) return { text, method: 'none', confidence: 1 };

  // 1. cp1256: the bytes are Arabic, the reader kept them as Latin-1.
  if (LATIN1_HIGH.test(text) && !styleArabic) {
    const decoded = decodeCp1256(text);
    if (containsArabic(decoded)) {
      return { text: decoded, method: 'cp1256', confidence: 1 };
    }
  }

  // 2. Arabic keyboard layout: Latin keys that were Arabic glyphs.
  // Characters above 127 are allowed only when each could have come from one byte.
  const fromBytes = Array.from(text).every((ch) => ch.charCodeAt(0) <= 0x7e || legacyByteOf(ch) >= 0);
  if (!fromBytes) return { text, method: 'none', confidence: 0 };
  if (!styleArabic && /[^\x20-\x7e]/.test(text)) return { text, method: 'none', confidence: 0 };
  // Digits and symbols alone carry no Arabic: a dimension "1.20" or a phone
  // number in an Arabic style is left exactly as it is.
  if (!/[a-z]/i.test(text)) return { text, method: 'none', confidence: 0 };

  // Tags, block names and codes are Latin by design ("DOOR_NO", "A-101").
  // Recovering those would corrupt real identifiers, so they are left alone.
  const looksLikeIdentifier = /_/.test(text) && text === text.toUpperCase() && !options.styleProvenArabic && !forced;
  if (looksLikeIdentifier) return { text, method: 'none', confidence: 0 };
  // Real Latin inside an Arabic style: codes and materials ("D1", "PVC", "HPL",
  // "WN3") are short all-caps words or letters with digits. Those words are kept
  // and only the rest of the string is mapped.
  if (styleArabic && /\s/.test(text.trim())) {
    const parts = text.split(/(\s+)/);
    const keep = (w: string) => /^[A-Z]{2,5}$/.test(w) || /^[A-Z]{1,3}[-.]?\d+[A-Z]?$/i.test(w) || /^[\d.,/x*+\-]+$/i.test(w);
    if (parts.some((w) => w.trim() && keep(w)) && parts.some((w) => w.trim() && !keep(w))) {
      let changed = false; let conf = 0; let n = 0;
      const out = parts.map((w) => {
        if (!w.trim() || keep(w)) return w;
        const r = recoverInner(w, styleHint, options);
        n += 1; conf += r.confidence;
        if (r.method !== 'none') { changed = true; return r.text; }
        return w;
      });
      if (changed) return { text: out.join(''), method: 'keyboard', confidence: n ? conf / n : 1 };
    }
  }

  const { text: mapped, confidence } = transliterateArabicKeyboard(text, SOSA_FAMILY.test(styleHint ?? ''));
  const trusted = styleArabic || hasArabicArticleKeys(text);
  const floor = forced ? 0.5 : 0.8;
  if (/^[A-Z]{1,5}$/.test(text) || /^[A-Z]{1,3}[-.]?\d+[A-Z]?$/i.test(text)) return { text, method: 'none', confidence };
  if (trusted && confidence >= floor && containsArabic(mapped)) {
    return { text: mapped, method: 'keyboard', confidence };
  }
  return { text, method: 'none', confidence };
}

/**
 * Styles whose own text proves they hold keyboard-encoded Arabic.
 *
 * "sosa.shx" is not recognisable by name, so its strings were only recovered
 * when they happened to start with the "ال" keys; "pwv" (حصر) in the same style
 * would stay Latin. A style is trusted once its own strings carry the article
 * keys at least twice, or once when the style uses an SHX font (TrueType fonts
 * carry real Unicode Arabic, so keyboard-encoded text in them is unusual).
 */
export function collectArabicKeyboardStyles(
  samples: Iterable<{ text: string; style: string; font?: string }>
): Set<string> {
  const hits = new Map<string, { count: number; shx: boolean }>();
  for (const { text, style, font } of samples) {
    if (!text || containsArabic(text) || /[^\x20-\x7e]/.test(text)) continue;
    if (!hasArabicArticleKeys(text)) continue;
    if (transliterateArabicKeyboard(text).confidence < 0.8) continue;
    const entry = hits.get(style) ?? { count: 0, shx: false };
    entry.count += 1;
    entry.shx = entry.shx || /\.shx$/i.test(font ?? '') || arabicFontHint(font);
    hits.set(style, entry);
  }
  const proven = new Set<string>();
  for (const [style, h] of hits) if (h.count >= 2 || (h.count >= 1 && h.shx)) proven.add(style);
  return proven;
}
