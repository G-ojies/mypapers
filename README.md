# MyPapers

Your exam timetable, cut down to your papers.

Faculty exam timetables are long PDFs shared on WhatsApp and notice boards. Every student scrolls through
dozens of rows to find their own few papers, and clashes between carry-over courses are easy to miss
until exam week. MyPapers reads the timetable PDF and gives you only your papers.

**Try it:** open the app and tap *try a sample timetable*, or add `?sample` to the address.

## What it does

- **Reads the timetable PDF on your phone.** Choose the PDF; type your course codes (`CSC328, ICT305, GST`).
- **Shows only your papers**, by day, with the time and the venue. Venue letters such as `T` or `P4`
  are explained from the timetable's own *Key to venue allocation*.
- **Flags clashes**: two of your papers at the same time on the same day.
- **Warns about busy days**: two or more papers on one day.
- **Tells you which codes it could not find**, so a typo or a paper on another faculty's timetable is not missed.
- **Add to calendar** (`.ics`, with a reminder the evening before), **save as image** to share, or **copy as text**.
- **Got a new version?** Choose the revised PDF and MyPapers lists which of your papers moved.
- **Private and offline.** Nothing is uploaded: the PDF is read in the browser. After the first visit the app
  works without data, and your last timetable and courses are remembered on the phone.

## Timetables it reads

Grid timetables made in Word or Excel and saved as PDF: dates down the left, sessions across the top with
their times (`8.00A.M. – 11.00A.M.`), and course codes in the cells with venue letters in brackets, e.g.
`CSC422(W, T)`. It handles codes split across lines, shared slots such as `PHY102/124` or `MTH227/MTH209`,
prefixed codes such as `UNIBEN_SEN120`, and courses listed for a whole day such as GST.

It was built and tested against a real University of Benin Faculty of Computing examination timetable
(not included in this repository). The samples in `web/samples/` are made up.

Not supported yet: scanned or photographed timetables (no text in the PDF), and list-style timetables with
one row per paper. Always check the result against the official timetable.

## How it works

PDF.js extracts each piece of text with its position on the page. The parser (`web/src/parse.js`):

1. finds the session columns from the time ranges in the header,
2. finds one row per date from the date column (`27/07/26`, with its day name),
3. places every other piece of text in the nearest row and column, and joins the pieces of each cell,
4. reads course codes and their venue letters from each cell,
5. reads the venue key, which is often printed in two columns side by side.

`web/src/plan.js` matches your courses (ignoring spaces, case and prefixes like `UNIBEN_`), finds clashes and
busy days, compares two versions, and writes the calendar file.

## Run it locally

```sh
npm install
npm test                                # parser and planner tests
cd web && python3 -m http.server 8765   # then open http://127.0.0.1:8765
```

The site is plain HTML, CSS and JavaScript in `web/` with no build step. To test against your own timetable:
`REAL_TIMETABLE=/path/to/timetable.pdf npm test` or `node tools/parse-file.mjs /path/to/timetable.pdf`.
`tools/make_sample.py` rebuilds the sample PDFs (needs python-docx and LibreOffice).

## Licence

MIT. PDF.js (in `web/vendor/`) is Apache-2.0, see `web/vendor/PDFJS-LICENSE`.
