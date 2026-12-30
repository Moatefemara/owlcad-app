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
  '`': 'ّ',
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
  return /arab|عرب|xarb|(^|[^a-z])arb|sosa|nask|kufi|farsi|simplex_ar|(^|[^a-z])ar[._-]/i.test(fontOrStyleName);
}

/**
 * Maps a string of Latin keys back to Arabic.
 * Returns the coverage ratio so callers can decide whether to trust it.
 */
export function transliterateArabicKeyboard(text: string): { text: string; confidence: number } {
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
    const lower = ch.toLowerCase();
    const isLetter = /[a-z]/.test(lower);
    // Punctuation keys are letters only inside words. Next to a digit they are
    // the number's own separator: "1.00" in an Arabic-font dimension style must
    // not become "1ز00", nor "2/3" become "2ظ3".
    if (!isLetter && (/[0-9]/.test(chars[i - 1] ?? '') || /[0-9]/.test(chars[i + 1] ?? ''))) {
      out += ch;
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
  options: { styleProvenArabic?: boolean } = {}
): LegacyArabicResult {
  const text = raw ?? '';
  if (!text.trim()) return { text, method: 'none', confidence: 0 };
  if (containsArabic(text)) return { text, method: 'none', confidence: 1 };

  // 1. cp1256: the bytes are Arabic, the reader kept them as Latin-1.
  if (LATIN1_HIGH.test(text)) {
    const decoded = decodeCp1256(text);
    if (containsArabic(decoded)) {
      return { text: decoded, method: 'cp1256', confidence: 1 };
    }
  }

  // 2. Arabic keyboard layout: Latin keys that were Arabic glyphs.
  const isAscii = !/[^\x20-\x7e]/.test(text);
  if (!isAscii) return { text, method: 'none', confidence: 0 };
  // Digits and symbols alone carry no Arabic: a dimension "1.20" or a phone
  // number in an Arabic style is left exactly as it is.
  if (!/[a-z]/i.test(text)) return { text, method: 'none', confidence: 0 };

  // Tags, block names and codes are Latin by design ("DOOR_NO", "A-101").
  // Recovering those would corrupt real identifiers, so they are left alone.
  const looksLikeIdentifier = /_/.test(text) && text === text.toUpperCase() && !options.styleProvenArabic;
  if (looksLikeIdentifier) return { text, method: 'none', confidence: 0 };

  const { text: mapped, confidence } = transliterateArabicKeyboard(text);
  const trusted = options.styleProvenArabic === true || arabicFontHint(styleHint) || hasArabicArticleKeys(text);
  if (trusted && confidence >= 0.8 && containsArabic(mapped)) {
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
    entry.shx = entry.shx || /\.shx$/i.test(font ?? '');
    hits.set(style, entry);
  }
  const proven = new Set<string>();
  for (const [style, h] of hits) if (h.count >= 2 || (h.count >= 1 && h.shx)) proven.add(style);
  return proven;
}
