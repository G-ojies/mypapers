import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPages } from '../web/src/pdf-items.js';
import { parseTimetable, expandCodes, normaliseCode } from '../web/src/parse.js';
import { parseCourseList, myPapers, findClashes, busyDays, compareVersions, toICS } from '../web/src/plan.js';

const load = async (f) => parseTimetable(await extractPages(pdfjs, new Uint8Array(readFileSync(f))));
const find = (r, code) => r.entries.filter((e) => e.codes.map(normaliseCode).includes(code));

test('expands slashed codes', () => {
  assert.deepEqual(expandCodes('PHY102/124'), ['PHY102', 'PHY124']);
  assert.deepEqual(expandCodes('MTH227/MTH209'), ['MTH227', 'MTH209']);
  assert.deepEqual(expandCodes('UNIBEN_SEN113/CYB122'), ['UNIBEN_SEN113', 'CYB122']);
  assert.equal(normaliseCode('uniben_sen 120'), 'SEN120');
});

test('reads course lists the way students type them', () => {
  assert.deepEqual(parseCourseList('csc 328, ICT305\nGST  uniben_sen120'), ['CSC328', 'ICT305', 'GST', 'SEN120']);
});

test('sample timetable: every paper in the right cell', async () => {
  const r = await load('web/samples/sample-timetable-v1.pdf');
  assert.equal(r.warnings.length, 0);
  assert.equal(r.entries.length, 21);
  const [mth] = find(r, 'MTH201');
  assert.equal(mth.date, '2027-01-12');
  assert.equal(mth.start, 8 * 60);
  assert.equal(mth.end, 11 * 60);
  assert.equal(mth.venues.length, 15);
  const [phy] = find(r, 'PHY205');
  assert.deepEqual([phy.date, phy.start, phy.venues], ['2027-01-12', 15 * 60, ['T', 'W']]);
  const [sen] = find(r, 'SEN201');
  assert.equal(sen.label, 'UNIBEN_SEN201');
  assert.equal(find(r, 'GST').length, 3);
  assert.equal(r.venueKey.P4, 'Computing Lecture Hall, Ground Floor');
  assert.equal(r.venueKey.X2, 'Biochemistry Laboratory');
  assert.equal(r.venueKey.T, '1000 LT');
});

test('clashes, busy days and the calendar file', async () => {
  const r = await load('web/samples/sample-timetable-v1.pdf');
  const { papers, missing } = myPapers(r.entries, parseCourseList('CSC301 MTH205 CSC201 GST CSC999'));
  assert.deepEqual(missing, ['CSC999']);
  const clashes = findClashes(papers);
  assert.equal(clashes.length, 1);
  assert.deepEqual(clashes[0].map((p) => p.label).sort(), ['CSC301', 'MTH205']);
  assert.equal(busyDays(papers).length, 1);
  const ics = toICS(papers.filter((p) => p.label === 'CSC201'), r.venueKey, { now: new Date('2027-01-01T00:00:00Z') });
  assert.match(ics, /DTSTART:20270111T103000Z/); // 11:30 WAT = 10:30 UTC
  assert.match(ics, /DTEND:20270111T133000Z/);
  assert.match(ics, /LOCATION:T \(1000 LT\)/);
  assert.ok(ics.split('\r\n').every((l) => l.length <= 75));
});

test('what changed between two versions', async () => {
  const v1 = await load('web/samples/sample-timetable-v1.pdf');
  const v2 = await load('web/samples/sample-timetable-v2.pdf');
  const changes = compareVersions(v1.entries, v2.entries, ['CSC205', 'IFT211', 'CSC201']);
  assert.deepEqual(changes.map((c) => c.course), ['CSC205', 'IFT211']);
  assert.equal(changes[0].after[0].date, '2027-01-14');
});

// The real UNIBEN Faculty of Computing timetable is not in the repo. Set REAL_TIMETABLE to its path to run this.
const real = process.env.REAL_TIMETABLE;
test('real UNIBEN timetable (local only)', { skip: !real || !existsSync(real) }, async () => {
  const r = await load(real);
  assert.equal(r.warnings.length, 0);
  assert.equal(r.entries.length, 44);
  const check = (code, date, start, venues) => {
    const [e] = find(r, code);
    assert.ok(e, code);
    assert.deepEqual([e.date, e.start, e.venues.join(',')], [date, start, venues], code);
  };
  check('CSC421', '2026-07-27', 690, 'T');
  check('CYB121', '2026-07-29', 690, 'T');
  check('SEN120', '2026-07-31', 480, 'W');
  check('MTH209', '2026-07-31', 900, 'T,W,F,Z,A');
  check('MTH102', '2026-08-03', 480, 'T,W,F,G,M,N,Q,L,K,E,J,A,X1,X2,X3');
  check('PHY124', '2026-08-05', 480, 'T,W,F,G,M,N,Q,L,K,E,J,A,X1,X2,X3');
  check('IFT102', '2026-08-06', 690, 'T,P4');
  check('CYB122', '2026-08-06', 900, 'T');
  check('ICT305', '2026-08-08', 900, 'W');
  check('DTS304', '2026-08-12', 690, 'W');
  check('CSC311', '2026-08-14', 900, 'T,W');
  assert.equal(find(r, 'CED').length, 3);
  assert.equal(Object.keys(r.venueKey).length, 24);
  assert.equal(r.venueKey.P4, 'New Computing Lecture Hall, Ground floor');
});

test('a course listed in every session of a day becomes one paper', async () => {
  const { mergeSameDay } = await import('../web/src/plan.js');
  const r = await load('web/samples/sample-timetable-v1.pdf');
  const merged = mergeSameDay(myPapers(r.entries, ['GST', 'CSC201']).papers);
  const gst = merged.filter((p) => p.label === 'GST');
  assert.equal(gst.length, 1);
  assert.deepEqual([gst[0].sessions, gst[0].start, gst[0].end], [3, 480, 1080]);
  assert.equal(findClashes(merged).length, 0);
});
