// Picks a student's papers out of a parsed timetable and checks them.
import { normaliseCode } from './parse.js';

// "csc 328, ICT305\nGST" -> ["CSC328", "ICT305", "GST"]
export function parseCourseList(text) {
  const out = [];
  for (const m of text.toUpperCase().matchAll(/(?:[A-Z]+_)?[A-Z]{2,4}\s?\d{3}[A-Z]?|\b[A-Z]{3,4}\b/g)) {
    const c = normaliseCode(m[0]);
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

export function myPapers(entries, courses) {
  const want = new Set(courses.map(normaliseCode));
  const found = [];
  const seen = new Set();
  for (const e of entries) {
    const hits = e.codes.map(normaliseCode).filter((c) => want.has(c));
    if (hits.length) {
      found.push({ ...e, matched: hits });
      hits.forEach((h) => seen.add(h));
    }
  }
  const missing = courses.map(normaliseCode).filter((c) => !seen.has(c));
  return { papers: found, missing };
}

// Two papers clash when they are on the same day and their times overlap.
// A course that appears in several sessions (such as GST) is not a clash with itself.
export function findClashes(papers) {
  const clashes = [];
  for (let i = 0; i < papers.length; i++) {
    for (let j = i + 1; j < papers.length; j++) {
      const a = papers[i];
      const b = papers[j];
      if (a.date !== b.date || a.start >= b.end || b.start >= a.end) continue;
      if ((a.sessions || 1) > 1 || (b.sessions || 1) > 1) continue; // listed all day: not a real time
      if (a.matched.some((c) => b.matched.includes(c))) continue;
      clashes.push([a, b]);
    }
  }
  return clashes;
}

// Days with two or more different papers.
export function busyDays(papers) {
  const byDay = new Map();
  for (const p of papers) {
    if (!byDay.has(p.date)) byDay.set(p.date, []);
    byDay.get(p.date).push(p);
  }
  return [...byDay.entries()]
    .filter(([, ps]) => new Set(ps.map((p) => p.label)).size >= 2)
    .map(([date, ps]) => ({ date, papers: ps }));
}

// What moved between two versions of the timetable, for the student's courses.
export function compareVersions(oldEntries, newEntries, courses) {
  const key = (p) => `${p.date}|${p.start}|${p.end}|${[...p.venues].sort().join(',')}`;
  const where = (entries) => {
    const m = new Map();
    for (const p of myPapers(entries, courses).papers) {
      for (const c of p.matched) {
        if (!m.has(c)) m.set(c, []);
        m.get(c).push(p);
      }
    }
    return m;
  };
  const before = where(oldEntries);
  const after = where(newEntries);
  const changes = [];
  for (const c of courses.map(normaliseCode)) {
    const a = (before.get(c) || []).map(key).sort().join(';');
    const b = (after.get(c) || []).map(key).sort().join(';');
    if (a !== b) changes.push({ course: c, before: before.get(c) || [], after: after.get(c) || [] });
  }
  return changes;
}

// One course listed in several sessions of the same day (GST, CED) becomes one card.
export function mergeSameDay(papers) {
  const out = [];
  for (const p of papers) {
    const prev = out.find((q) => q.date === p.date && q.label === p.label);
    if (prev) {
      prev.start = Math.min(prev.start, p.start);
      prev.end = Math.max(prev.end, p.end);
      prev.sessions += 1;
      prev.venues = [...new Set([...prev.venues, ...p.venues])];
    } else out.push({ ...p, sessions: 1 });
  }
  return out;
}

export const hhmm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

export function clock12(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const ap = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''}${ap}`;
}

export function venueText(venues, key) {
  return venues.map((v) => (key[v] ? `${v} (${key[v]})` : v)).join(', ');
}

// Calendar file (RFC 5545). Times are written in UTC; West Africa Time is UTC+1 all year.
export function toICS(papers, venueKey = {}, { utcOffsetMinutes = 60, now = new Date() } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const utc = (date, mins) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCMinutes(mins - utcOffsetMinutes);
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  };
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const fold = (line) => {
    const out = [];
    let rest = line;
    while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
    out.push(rest);
    return out.join('\r\n');
  };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MyPapers//Exam timetable//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const p of papers) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${p.date}-${p.start}-${p.label.replace(/[^A-Za-z0-9]/g, '')}@mypapers`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utc(p.date, p.start)}`,
      `DTEND:${utc(p.date, p.end)}`,
      fold(`SUMMARY:${esc(p.label + ' exam')}`),
      ...(p.venues.length ? [fold(`LOCATION:${esc(venueText(p.venues, venueKey))}`)] : []),
      fold(`DESCRIPTION:${esc('From your exam timetable. Check the official copy for changes.')}`),
      'BEGIN:VALARM', 'TRIGGER:-PT12H', 'ACTION:DISPLAY', `DESCRIPTION:${esc(p.label + ' exam tomorrow')}`, 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
