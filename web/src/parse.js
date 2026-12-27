// Turns the positioned text of an exam timetable PDF into a list of papers.
// Input: pages = [{ width, height, items: [{ str, x, y, w }] }], where (x, y) is the text's
// left baseline in PDF points (y grows upwards), as PDF.js reports it.
// Output: { title, entries, venueKey, warnings }.
// Works on grid timetables (dates down the left, sessions across the top, course codes in the
// cells) such as the University of Benin Faculty of Computing one.

const DATE_RE = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/;
const DAY_RE = /^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\.?$/i;
const SESSION_LABEL_RE = /^SESSION\s*\d+$/i;
const TIME_RE = /(\d{1,2})[.:](\d{2})\s*([AP])\s*\.?\s*M\.?/gi;
const CODE_RE = /((?:[A-Z]+_)?[A-Z]{2,4}\s?\d{3}[A-Z]?(?:\s*\/\s*(?:(?:[A-Z]+_)?[A-Z]{2,4}\s?)?\d{3}[A-Z]?)*)(?:\s*\(([^)]*)\)?)?/g;
const STANDALONE_RE = /\b[A-Z]{3,4}\b/g;
const STOPWORDS = new Set(['SESSION', 'DATE', 'MORNING', 'AFTERNOON', 'EVENING', 'NIGHT', 'TIME', 'VENUE', 'AND', 'THE', 'FOR']);
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const LINE_TOL = 3;      // points: items closer than this in y are on the same line
const JOIN_GAP = 1.5;    // points: items closer than this in x are joined without a space
const SEGMENT_GAP = 12;  // points: a larger gap starts a new segment of a line

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// Group items into lines (top to bottom), each sorted left to right.
export function groupLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l.y - it.y) <= LINE_TOL);
    if (line) line.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) l.items.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

// Join the items of one line into segments separated by wide gaps.
export function segments(lineItems) {
  const segs = [];
  for (const it of lineItems) {
    const last = segs[segs.length - 1];
    const gap = last ? it.x - (last.x + last.w) : Infinity;
    if (last && gap < SEGMENT_GAP) {
      last.str += (gap <= JOIN_GAP ? '' : ' ') + it.str;
      last.w = it.x + it.w - last.x;
    } else segs.push({ str: it.str, x: it.x, w: it.w, y: it.y });
  }
  for (const s of segs) s.str = s.str.replace(/\s+/g, ' ').trim();
  return segs.filter((s) => s.str);
}

function lineText(lineItems) {
  let out = '';
  let end = null;
  for (const it of lineItems) {
    if (end !== null) out += it.x - end <= JOIN_GAP ? '' : ' ';
    out += it.str;
    end = it.x + it.w;
  }
  return out;
}

function parseTime(h, m, ap) {
  let hh = parseInt(h, 10) % 12;
  if (ap.toUpperCase() === 'P') hh += 12;
  return hh * 60 + parseInt(m, 10);
}

// Header columns: segments that hold a time range such as "8.00A.M. – 11.00A.M.".
function findColumns(lines) {
  let best = null;
  for (const line of lines) {
    const cols = [];
    for (const seg of segments(line.items)) {
      const times = [...seg.str.matchAll(TIME_RE)];
      if (times.length >= 2) {
        cols.push({
          x: seg.x + seg.w / 2,
          start: parseTime(times[0][1], times[0][2], times[0][3]),
          end: parseTime(times[1][1], times[1][2], times[1][3]),
          label: seg.str,
        });
      }
    }
    if (cols.length >= 2 && (!best || cols.length > best.cols.length)) best = { y: line.y, cols };
  }
  if (!best) return null;
  // Session names ("MORNING SESSION") sit on the line just above the times.
  const above = lines.find((l) => l.y > best.y && l.y - best.y < 25);
  if (above) {
    for (const seg of segments(above.items)) {
      const c = best.cols.reduce((a, b) => (Math.abs(b.x - (seg.x + seg.w / 2)) < Math.abs(a.x - (seg.x + seg.w / 2)) ? b : a));
      if (/SESSION|MORNING|AFTERNOON|EVENING/i.test(seg.str)) c.name = seg.str;
    }
  }
  best.cols.sort((a, b) => a.x - b.x);
  return best;
}

function findRows(items, leftEdge) {
  const dates = items.filter((it) => DATE_RE.test(it.str.trim()) && it.x + it.w / 2 < leftEdge);
  const days = items.filter((it) => DAY_RE.test(it.str.trim()) && it.x < leftEdge);
  return dates
    .map((d) => {
      const m = d.str.trim().match(DATE_RE);
      const year = m[3].length === 2 ? 2000 + parseInt(m[3], 10) : parseInt(m[3], 10);
      const iso = `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      const day = days
        .filter((x) => x.y > d.y && x.y - d.y < 30 && Math.abs(x.x - d.x) < 60)
        .sort((a, b) => a.y - b.y)[0];
      return { date: iso, day: day ? day.str.trim() : null, y: day ? (day.y + d.y) / 2 : d.y, used: [d, day].filter(Boolean) };
    })
    .sort((a, b) => b.y - a.y);
}

// "PHY102/124" -> ["PHY102", "PHY124"]; "UNIBEN_SEN113/CYB122" -> ["UNIBEN_SEN113", "CYB122"].
export function expandCodes(group) {
  const parts = group.replace(/\s+/g, '').split('/');
  let prefix = '';
  return parts.map((p) => {
    const m = p.match(/^((?:[A-Z]+_)?[A-Z]{2,4})?(\d{3}[A-Z]?)$/);
    if (!m) return p;
    if (m[1]) prefix = m[1];
    return (m[1] || prefix) + m[2];
  });
}

export function normaliseCode(code) {
  return code.toUpperCase().replace(/\s+/g, '').replace(/^[A-Z]+_/, '');
}

function cellEntries(text) {
  const found = [];
  for (const m of text.matchAll(CODE_RE)) {
    const codes = expandCodes(m[1]);
    const venues = (m[2] || '')
      .split(/[,;]/)
      .map((v) => v.replace(/\s+/g, '').toUpperCase())
      .filter(Boolean);
    found.push({ label: m[1].replace(/\s+/g, ''), codes, venues });
  }
  if (!found.length) {
    for (const m of text.matchAll(STANDALONE_RE)) {
      if (!STOPWORDS.has(m[0])) found.push({ label: m[0], codes: [m[0]], venues: [] });
    }
  }
  return found;
}

// Venue key: lines such as "A - General Laboratory, ..." below "KEY TO VENUE ...", often in
// two columns side by side. Find the columns from where the venue codes start, then read each
// column line by line: "CODE - description" starts an entry, anything else continues it.
const VENUE_START_RE = /^([A-Z]\d?(?:\s*(?:,|&)\s*[A-Z]\d?)*)\s*[-\u2013\u2014]\s*(.*)$/;
const VENUE_CODE_RE = /^[A-Z]\d?(?:\s*(?:,|&)\s*[A-Z]\d?)*(?:\s*[-\u2013\u2014].*)?$/;
export function parseVenueKey(page) {
  const head = page.items.find((it) => /KEY\s+TO\s+VENUE/i.test(it.str));
  if (!head) return {};
  const all = groupLines(page.items.filter((it) => it.y < head.y - 1 && it.y > head.y - 250));
  const lines = [];
  let lastY = head.y;
  for (const line of all) {
    const segs = segments(line.items);
    if (lastY - line.y > 30 || (segs.length && /^(cc|signed)\b/i.test(segs[0].str))) break;
    lastY = line.y;
    lines.push(segs);
  }
  // Column starts: x positions where at least two venue codes begin.
  const starts = lines.flat().filter((s) => VENUE_CODE_RE.test(s.str) && s.str.length <= 60).map((s) => s.x).sort((a, b) => a - b);
  const columns = [];
  for (const x of starts) {
    const c = columns.find((c) => Math.abs(c.x - x) < 15);
    if (c) c.n++;
    else columns.push({ x, n: 1 });
  }
  const colXs = columns.filter((c) => c.n >= 2).map((c) => c.x);
  if (!colXs.length) return {};
  const last = new Map();
  const entries = [];
  for (const segs of lines) {
    const groups = new Map();
    for (const s of segs) {
      const cx = colXs.filter((x) => x <= s.x + 5).pop() ?? colXs[0];
      if (!groups.has(cx)) groups.set(cx, []);
      groups.get(cx).push(s.str);
    }
    for (const [cx, parts] of groups) {
      const text = parts.join(' ').replace(/\s+/g, ' ').trim();
      const m = text.match(VENUE_START_RE);
      if (m) {
        const e = { codes: m[1], desc: [m[2]] };
        entries.push(e);
        last.set(cx, e);
      } else if (last.has(cx)) last.get(cx).desc.push(text);
    }
  }
  const key = {};
  for (const e of entries) {
    const desc = e.desc.join(' ').replace(/\s+/g, ' ').replace(/\s*\.$/, '').trim();
    for (const c of e.codes.split(/\s*(?:,|&)\s*/)) key[c.replace(/\s+/g, '')] = desc;
  }
  return key;
}

export function parseTimetable(pages) {
  const entries = [];
  const warnings = [];
  let venueKey = {};
  let title = '';
  let lastColumns = null;

  pages.forEach((page, pageIndex) => {
    const lines = groupLines(page.items);
    if (!title) {
      const t = lines.find((l) => /TIME\s*-?\s*TABLE/i.test(lineText(l.items)));
      if (t) title = lineText(t.items).replace(/\s+/g, ' ').trim();
    }
    Object.assign(venueKey, parseVenueKey(page));

    const header = findColumns(lines) || (lastColumns && { y: Infinity, cols: lastColumns });
    if (!header) return;
    lastColumns = header.cols;
    const cols = header.cols;
    const leftEdge = cols[0].x - (cols.length > 1 ? (cols[1].x - cols[0].x) / 2 : 100);

    const rows = findRows(page.items, leftEdge);
    if (!rows.length) return;
    const spacing = rows.length > 1 ? median(rows.slice(1).map((r, i) => rows[i].y - r.y)) : 40;
    const maxDist = Math.max(18, spacing * 0.75);
    const used = new Set(rows.flatMap((r) => r.used));

    const cells = new Map();
    for (const it of page.items) {
      const s = it.str.trim();
      if (!s || used.has(it) || it.y >= header.y - LINE_TOL) continue;
      if (SESSION_LABEL_RE.test(s)) continue;
      const cx = it.x + it.w / 2;
      if (cx < leftEdge) continue;
      const row = rows.reduce((a, b) => (Math.abs(b.y - it.y) < Math.abs(a.y - it.y) ? b : a));
      if (Math.abs(row.y - it.y) > maxDist) continue;
      const ci = cols.reduce((best, c, i) => (Math.abs(c.x - cx) < Math.abs(cols[best].x - cx) ? i : best), 0);
      const key = `${row.date}|${ci}`;
      if (!cells.has(key)) cells.set(key, { row, col: ci, items: [] });
      cells.get(key).items.push(it);
    }

    for (const cell of cells.values()) {
      const text = groupLines(cell.items).map((l) => lineText(l.items)).join(' ').replace(/\s+/g, ' ').trim();
      const col = cols[cell.col];
      for (const e of cellEntries(text)) {
        entries.push({
          ...e,
          date: cell.row.date,
          day: cell.row.day,
          session: cell.col,
          sessionName: col.name || null,
          start: col.start,
          end: col.end,
          page: pageIndex + 1,
          cellText: text,
        });
      }
    }

    for (const r of rows) {
      if (!r.day) continue;
      const wd = DAYS[new Date(r.date + 'T12:00:00Z').getUTCDay()];
      if (!r.day.toLowerCase().startsWith(wd)) warnings.push(`${r.day} ${r.date}: the day name does not match the date.`);
    }
  });

  entries.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start || a.label.localeCompare(b.label));
  if (!entries.length) warnings.push('No papers were found. This layout may not be supported yet.');
  return { title, entries, venueKey, warnings };
}
