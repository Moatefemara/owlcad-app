/**
 * Turns MTEXT as stored (with format codes) into plain lines.
 * Handles \P (new paragraph), \S a^b; / a/b; / a#b; (stacked), \U+XXXX,
 * %%c %%d %%p, font/height/colour/width switches and braces.
 */

const SUPERSCRIPT: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
};

export function decodeSpecials(s: string): string {
  return s
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%%/g, '%')
    .replace(/%%[uUoOkK]/g, '')
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function stack(body: string): string {
  // a^b → superscript a over nothing (m^2 → m²), a/b and a#b → a/b
  const m = /^(.*?)([\^/#])(.*)$/.exec(body);
  if (!m) return body;
  const [, top, sep, bottom] = m;
  if (sep === '^') {
    const t = top.trim();
    const b = bottom.trim();
    if (!b && /^\d+$/.test(t)) return t.split('').map((d) => SUPERSCRIPT[d] ?? d).join('');
    if (!t && b) return b;
    return b ? `${t}/${b}` : t;
  }
  return `${top.trim()}/${bottom.trim()}`;
}

export function mtextToLines(value: string): string[] {
  let s = value ?? '';
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      const n = s[i + 1];
      if (n === undefined) break;
      switch (n) {
        case 'P':
        case 'X':
          out += '\n';
          i += 1;
          break;
        case '~':
          out += '\u00a0';
          i += 1;
          break;
        case '\\':
        case '{':
        case '}':
          out += n;
          i += 1;
          break;
        case 'S': {
          const end = s.indexOf(';', i + 2);
          if (end < 0) { i += 1; break; }
          out += stack(s.slice(i + 2, end));
          i = end;
          break;
        }
        case 'L': case 'l': case 'O': case 'o': case 'K': case 'k': case 'N':
          i += 1;
          break;
        case 'U':
          if (s[i + 2] === '+') {
            const hex = s.slice(i + 3, i + 7);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              i += 6;
              break;
            }
          }
          i += 1;
          break;
        case 'f': case 'F': case 'H': case 'h': case 'W': case 'w': case 'C': case 'c':
        case 'T': case 't': case 'Q': case 'q': case 'A': case 'a': case 'p':
        default: {
          // switch with an argument up to ';'
          const end = s.indexOf(';', i + 2);
          if (end < 0) { i += 1; break; }
          i = end;
          break;
        }
      }
      continue;
    }
    if (ch === '{' || ch === '}') continue;
    out += ch;
  }
  out = decodeSpecials(out);
  return out.split('\n').map((l) => l.replace(/\s+$/g, ''));
}
