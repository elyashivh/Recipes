// Reading and writing ingredient lines.
// "2 כוסות קמח, מנופה" <-> {qty: 2, unit: "כוסות", name: "קמח", note: "מנופה"}
// "לבצק:"              <-> {group: "לבצק"}
// Quantities are stored as numbers (so amounts can be scaled later) and shown as fractions.

const FRACTIONS = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅛": 1 / 8 };
const FRACTION_CHARS = Object.keys(FRACTIONS).join("");

// Unit words are kept exactly as written ("כוס"/"כוסות"), so Hebrew grammar stays right.
export const UNITS = [
  "כוס", "כוסות", "כף", "כפות", "כפית", "כפיות", "גרם", "גר'", "גר", "ג'", 'ק"ג', "קג", "קילו", "קילוגרם",
  'מ"ל', "מל", "ליטר", "ליטרים", "יחידה", "יחידות", "קורטוב", "חבילה", "חבילות", "שקית", "שקיות",
  "קופסה", "קופסת", "קופסאות", "צרור", "צרורות", "חופן", "חופנים", "שן", "שיני", "פרוסה", "פרוסות",
  "מקל", "מקלות", "ענף", "ענפי", "עלה", "עלי", "קוביה", "קוביות", "בקבוק", "פחית",
];
const UNIT_SET = new Set(UNITS);

const QTY_RE = new RegExp(
  `^(\\d+(?:[.,]\\d+)?\\s*[${FRACTION_CHARS}]|\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?|[${FRACTION_CHARS}])(?=\\s|$)`
);

export function parseQty(s) {
  s = s.trim().replace(",", ".");
  let m;
  if ((m = s.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*([${FRACTION_CHARS}])$`)))) return Number(m[1]) + FRACTIONS[m[2]];
  if (FRACTIONS[s] != null) return FRACTIONS[s];
  if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function formatQty(n) {
  if (n == null || !Number.isFinite(n)) return "";
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 0.01) return String(whole);
  for (const [ch, v] of Object.entries(FRACTIONS)) {
    if (Math.abs(rest - v) < 0.01) return whole ? `${whole}${ch}` : ch;
  }
  return String(Math.round(n * 100) / 100);
}

// Strip list markers people paste: "- ", "• ", "1. ", "2) ", "א. "
export function stripMarker(line) {
  return line.replace(/^\s*(?:[-•*·▪●]|\d{1,2}[.)]|[א-ת][.)])\s+/, "").trim();
}

export function parseIngredientLine(raw) {
  const line = stripMarker(raw);
  if (!line) return null;
  // A short line ending with ":" is a group heading, e.g. "לבצק:" / "למילוי:"
  if (line.endsWith(":") && line.length <= 41) return { group: line.slice(0, -1).trim() };

  let rest = line;
  const item = {};
  const q = rest.match(QTY_RE);
  if (q) {
    const qty = parseQty(q[1]);
    if (qty != null && qty > 0) {
      item.qty = qty;
      rest = rest.slice(q[0].length).trim();
    }
  }
  const firstWord = rest.split(/\s+/)[0];
  if (firstWord && UNIT_SET.has(firstWord) && rest.length > firstWord.length) {
    item.unit = firstWord;
    rest = rest.slice(firstWord.length).trim();
  }
  const comma = rest.indexOf(",");
  if (comma > 0 && comma < rest.length - 1) {
    item.name = rest.slice(0, comma).trim();
    item.note = rest.slice(comma + 1).trim();
  } else {
    item.name = rest.replace(/,$/, "").trim();
  }
  if (!item.name) {
    // e.g. "2 כוסות" with nothing after: keep the line as written
    return { name: line };
  }
  return item;
}

export function formatIngredient(i) {
  if (i.group != null) return `${i.group}:`;
  const main = [formatQty(i.qty), i.unit, i.name].filter(Boolean).join(" ");
  return i.note ? `${main}, ${i.note}` : main;
}

export function splitLines(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

export function parseIngredientText(text) {
  return splitLines(text).map(parseIngredientLine).filter(Boolean);
}

export function parseStepText(text) {
  return splitLines(text)
    .map(stripMarker)
    .filter(Boolean)
    .map((t) => ({ text: t }));
}
