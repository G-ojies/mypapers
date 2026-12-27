import * as pdfjs from './vendor/pdf.min.mjs';
import { extractPages } from './src/pdf-items.js';
import { parseTimetable } from './src/parse.js';
import { parseCourseList, myPapers, findClashes, busyDays, compareVersions, toICS, clock12, venueText, mergeSameDay } from './src/plan.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

const $ = (id) => document.getElementById(id);
const STORE = 'mypapers.v1';
let state = { timetable: null, fileName: '', courses: '' };

try { Object.assign(state, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* fresh start */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* storage full or blocked */ } };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dayName = (iso, style = 'short') => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: style, day: 'numeric', month: 'short', timeZone: 'UTC' });

function setStatus(msg, err = false) {
  const el = $('file-status');
  el.textContent = msg;
  el.classList.toggle('err', err);
}

async function readPdf(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const pages = await extractPages(pdfjs, data);
  if (!pages.some((p) => p.items.length)) {
    throw new Error('This PDF has no text in it (it may be a scanned photo). MyPapers needs a PDF made from Word or Excel for now.');
  }
  return parseTimetable(pages);
}

async function loadTimetable(file) {
  setStatus(`Reading ${file.name}…`);
  try {
    const t = await readPdf(file);
    if (!t.entries.length) throw new Error('No papers found in this PDF. Its layout may not be supported yet.');
    state.timetable = t;
    state.fileName = file.name;
    save();
    setStatus(`Read ${t.entries.length} papers from ${file.name}.`);
    render();
  } catch (e) {
    setStatus(e.message || 'Could not read this PDF.', true);
  }
}

function render() {
  const t = state.timetable;
  $('step-compare').hidden = !t;
  if (!t) { $('results').hidden = true; return; }
  if (!$('file-status').textContent) setStatus(`Using ${state.fileName} (${t.entries.length} papers).`);
  const courses = parseCourseList(state.courses);
  if (!courses.length) { $('results').hidden = true; return; }

  const found = myPapers(t.entries, courses);
  const papers = mergeSameDay(found.papers);
  const missing = found.missing;
  const clashes = findClashes(papers);
  const busy = busyDays(papers);
  const clashSet = new Set(clashes.flat());
  $('results').hidden = false;

  const chips = [`<span class="chip"><b>${papers.length}</b> paper${papers.length === 1 ? '' : 's'}</span>`];
  if (papers.length) {
    const first = papers[0];
    chips.push(`<span class="chip">First: <b>${esc(dayName(first.date))}</b></span>`);
  }
  if (clashes.length) chips.push(`<span class="chip bad"><b>${clashes.length}</b> clash${clashes.length === 1 ? '' : 'es'}</span>`);
  if (busy.length) chips.push(`<span class="chip warn"><b>${busy.length}</b> busy day${busy.length === 1 ? '' : 's'}</span>`);
  $('summary').innerHTML = chips.join('');

  const alerts = [];
  for (const [a, b] of clashes) {
    alerts.push(`<div class="alert bad"><strong>Clash on ${esc(dayName(a.date, 'long'))}</strong>${esc(a.label)} (${clock12(a.start)}–${clock12(a.end)}) and ${esc(b.label)} (${clock12(b.start)}–${clock12(b.end)}) overlap. Report it to your departmental timetable officer early.</div>`);
  }
  for (const d of busy) {
    if (d.papers.some((p) => clashSet.has(p))) continue;
    alerts.push(`<div class="alert warn"><strong>${d.papers.length} papers on ${esc(dayName(d.date, 'long'))}</strong>${d.papers.map((p) => esc(p.label)).join(', ')}. Plan your revision for that day early.</div>`);
  }
  if (missing.length) {
    alerts.push(`<div class="alert info"><strong>Not in this timetable: ${missing.map(esc).join(', ')}</strong>Check the code, or the paper may be on another faculty's timetable.</div>`);
  }
  $('alerts').innerHTML = alerts.join('');

  const byDay = new Map();
  for (const p of papers) {
    if (!byDay.has(p.date)) byDay.set(p.date, []);
    byDay.get(p.date).push(p);
  }
  $('list').innerHTML = [...byDay.entries()].map(([date, ps]) => `
    <div class="day">
      <h3>${esc(dayName(date, 'long'))}${ps.length > 1 ? ` <span class="count">· ${ps.length} papers</span>` : ''}</h3>
      ${ps.map((p) => `
        <div class="paper${clashSet.has(p) ? ' clash' : ''}">
          <span class="code">${esc(p.label)}</span>
          <span class="time">${clock12(p.start)}–${clock12(p.end)}</span>
          <span class="venue">${p.venues.length ? 'Venue: ' + p.venues.map((v) => `<b>${esc(v)}</b>${t.venueKey[v] ? ' ' + esc(t.venueKey[v]) : ''}`).join(', ') : (p.sessions > 1 ? 'Whole day' : p.sessionName ? esc(p.sessionName) : 'Venue not given')}</span>
          ${p.sessions > 1 ? `<span class="venue">Listed in all ${p.sessions} sessions this day. Check which session is yours.</span>` : ''}
          ${clashSet.has(p) ? '<span class="tag">Clashes with another of your papers</span>' : ''}
        </div>`).join('')}
    </div>`).join('') || '<p class="note">None of your courses are in this timetable.</p>';
}

function myCurrentPapers() {
  const t = state.timetable;
  return t ? mergeSameDay(myPapers(t.entries, parseCourseList(state.courses)).papers) : [];
}

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function asText(papers) {
  const t = state.timetable;
  const lines = ['My exam timetable'];
  let last = '';
  for (const p of papers) {
    if (p.date !== last) { lines.push('', dayName(p.date, 'long')); last = p.date; }
    lines.push(`${p.label}  ${clock12(p.start)}-${clock12(p.end)}${p.venues.length ? '  ' + venueText(p.venues, t.venueKey) : ''}`);
  }
  lines.push('', 'Made with MyPapers. Check the official timetable for changes.');
  return lines.join('\n');
}

function drawImage(papers) {
  const t = state.timetable;
  const W = 1080, pad = 64, rowH = 118, dayH = 70;
  const days = new Set(papers.map((p) => p.date)).size;
  const H = Math.max(600, pad * 2 + 120 + days * dayH + papers.length * rowH + 60);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f6f3ec'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1f4d3a'; g.fillRect(0, 0, W, 150);
  g.fillStyle = '#fff'; g.font = '700 52px system-ui, sans-serif'; g.fillText('My exam timetable', pad, 95);
  let y = 150 + pad;
  let last = '';
  const clashSet = new Set(findClashes(papers).flat());
  for (const p of papers) {
    if (p.date !== last) {
      g.fillStyle = '#5d6762'; g.font = '600 34px system-ui, sans-serif';
      g.fillText(dayName(p.date, 'long').toUpperCase(), pad, y + 40);
      y += dayH; last = p.date;
    }
    g.fillStyle = '#fffdf8'; g.strokeStyle = '#e1dbcf'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(pad, y, W - pad * 2, rowH - 16, 18); g.fill(); g.stroke();
    g.fillStyle = clashSet.has(p) ? '#a3261c' : '#1f4d3a'; g.fillRect(pad, y, 10, rowH - 16);
    g.fillStyle = '#1d2320'; g.font = '700 42px ui-monospace, monospace'; g.fillText(p.label, pad + 34, y + 52);
    g.font = '600 36px system-ui, sans-serif'; g.textAlign = 'right';
    g.fillText(`${clock12(p.start)}–${clock12(p.end)}`, W - pad - 28, y + 52); g.textAlign = 'left';
    g.fillStyle = '#5d6762'; g.font = '30px system-ui, sans-serif';
    let v = p.sessions > 1 ? 'Listed all day. Check which session is yours.'
      : p.venues.length ? 'Venue: ' + venueText(p.venues, t.venueKey) : '';
    if (clashSet.has(p)) { g.fillStyle = '#a3261c'; v = 'CLASH · ' + v; }
    g.fillText(v.length > 60 ? v.slice(0, 58) + '…' : v, pad + 34, y + 90);
    y += rowH;
  }
  g.fillStyle = '#5d6762'; g.font = '26px system-ui, sans-serif';
  g.fillText('Made with MyPapers. Check the official timetable for changes.', pad, H - 40);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

$('file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadTimetable(f); });
$('try-sample').addEventListener('click', async () => {
  const r = await fetch('samples/sample-timetable-v1.pdf');
  const blob = await r.blob();
  await loadTimetable(new File([blob], 'sample-timetable-v1.pdf', { type: 'application/pdf' }));
  if (!state.courses.trim() || new URLSearchParams(location.search).has('sample')) { state.courses = 'CSC201, CSC205, MTH205, CSC301, GST'; $('courses').value = state.courses; save(); render(); }
});
$('courses').value = state.courses || '';
$('courses').addEventListener('input', (e) => { state.courses = e.target.value; save(); render(); });

$('dl-ics').addEventListener('click', () => {
  const papers = myCurrentPapers();
  if (papers.length) download('my-exams.ics', new Blob([toICS(papers, state.timetable.venueKey)], { type: 'text/calendar' }));
});
$('dl-png').addEventListener('click', async () => {
  const papers = myCurrentPapers();
  if (!papers.length) return;
  const blob = await drawImage(papers);
  const file = new File([blob], 'my-exams.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'My exam timetable' }); return; } catch { /* fall back to download */ }
  }
  download('my-exams.png', blob);
});
$('copy-text').addEventListener('click', async (e) => {
  const papers = myCurrentPapers();
  if (!papers.length) return;
  try { await navigator.clipboard.writeText(asText(papers)); e.target.textContent = 'Copied'; }
  catch { e.target.textContent = 'Copy failed'; }
  setTimeout(() => { e.target.textContent = 'Copy as text'; }, 1800);
});

$('file-new').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f || !state.timetable) return;
  const out = $('changes');
  out.innerHTML = '<p class="status">Comparing…</p>';
  try {
    const t2 = await readPdf(f);
    const changes = compareVersions(state.timetable.entries, t2.entries, parseCourseList(state.courses));
    const desc = (ps) => ps.length ? ps.map((p) => `${dayName(p.date)} ${clock12(p.start)}${p.venues.length ? ', ' + p.venues.join(', ') : ''}`).join('; ') : 'not on the timetable';
    out.innerHTML = changes.length
      ? changes.map((c) => `<div class="change"><b>${esc(c.course)}</b><br><span class="was">${esc(desc(c.before))}</span><br><span class="now">${esc(desc(c.after))}</span></div>`).join('')
        + `<p><button type="button" class="btn primary" id="use-new">Use the new version</button></p>`
      : '<div class="alert info"><strong>None of your papers moved.</strong>Your plan is the same in the new version.</div>';
    const use = $('use-new');
    if (use) use.addEventListener('click', () => { state.timetable = t2; state.fileName = f.name; save(); out.innerHTML = ''; setStatus(`Using ${f.name} (${t2.entries.length} papers).`); render(); });
  } catch (err) {
    out.innerHTML = `<p class="status err">${esc(err.message || 'Could not read this PDF.')}</p>`;
  }
});

render();
if (new URLSearchParams(location.search).has('sample')) $('try-sample').click();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
