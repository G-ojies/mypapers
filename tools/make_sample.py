"""Builds samples/sample-timetable.pdf: a made-up exam timetable laid out like a Nigerian
faculty grid timetable (dates down, three sessions across, venue letters in brackets).
Two versions: v1 and v2 (v2 moves two papers) for the 'what changed' feature.
Usage: python3 tools/make_sample.py   (needs python-docx and LibreOffice)"""
import os, subprocess, sys
from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, Cm

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'web', 'samples')

DAYS = [
  ('Mon.', '11/01/27', [['GST111'], ['CSC201(T)'], []]),
  ('Tue.', '12/01/27', [['MTH201(T,W,F,G,M,N,Q,L,K,E,J,A,X1,X2,X3)'], ['CSC203(P4)', 'STA201 (W)'], ['PHY201/205(T,W)']]),
  ('Wed.', '13/01/27', [[], ['CSC205(W, T)'], ['IFT211(T)']]),
  ('Thur.', '14/01/27', [['CSC207(T)', 'UNIBEN_SEN201(W)'], [], ['MTH203(Z)']]),
  ('Fri.', '15/01/27', [['GST'], ['GST'], ['GST']]),
  ('Mon.', '18/01/27', [['CSC209(P4)'], ['MTH205(T)', 'CSC301(W)'], []]),
  ('Tue.', '19/01/27', [['CHM201(T,W,F)'], ['ICT201(T)'], ['CSC211(W)', 'DTS201 (T)']]),
]
V2_MOVES = {'CSC205(W, T)': ('Thur.', '14/01/27', 1), 'IFT211(T)': ('Tue.', '19/01/27', 0)}
KEY = [('A', 'General Laboratory, Science Block'), ('F', 'Lecture Theatre I'), ('G', 'Lecture Theatre II'),
       ('P4', 'Computing Lecture Hall, Ground Floor'), ('T', '1000 LT'), ('W', '500 LT'), ('Z', 'Seminar Room, Mathematics'),
       ('X1, X2', 'Biochemistry Laboratory'), ('X3', 'Biochemistry LT'), ('E', 'Physics Laboratory B')]

def days_for(version):
    days = [(d, dt, [list(c) for c in cells]) for d, dt, cells in DAYS]
    if version == 2:
        for code, (dname, date, col) in V2_MOVES.items():
            for _, _, cells in days:
                for c in cells:
                    if code in c: c.remove(code)
            for d, dt, cells in days:
                if dt == date: cells[col].append(code)
    return days

def build(version):
    doc = Document()
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width, sec.page_height = Cm(29.7), Cm(21.0)
    for m in ('left_margin', 'right_margin', 'top_margin', 'bottom_margin'): setattr(sec, m, Cm(1.2))
    st = doc.styles['Normal']; st.font.name = 'Liberation Serif'; st.font.size = Pt(10)
    for t in ['FACULTY OF SCIENCE (SAMPLE)', 'SAMPLE UNIVERSITY',
              f'FIRST SEMESTER EXAMINATION TIMETABLE FOR THE 2026/2027 ACADEMIC SESSION (SAMPLE, VERSION {version})']:
        p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(t); r.bold = True; r.font.size = Pt(12)
        p.paragraph_format.space_after = Pt(0)
    p = doc.add_paragraph('This is a sample made for MyPapers. It is not a real timetable.'); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    table = doc.add_table(rows=1, cols=4); table.style = 'Table Grid'
    heads = ['DATE', 'MORNING SESSION\n8.00A.M. – 11.00A.M.', 'AFTERNOON SESSION\n11.30A.M. – 2.30P.M.', 'EVENING SESSION\n3.00P.M. – 6.00P.M.']
    for i, h in enumerate(heads):
        c = table.rows[0].cells[i]; c.text = ''
        for j, line in enumerate(h.split('\n')):
            p = c.paragraphs[0] if j == 0 else c.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER; r = p.add_run(line); r.bold = True
    n = 1
    for dname, date, cells in days_for(version):
        row = table.add_row().cells
        row[0].text = f'{dname}\n {date}'
        for col in range(3):
            c = row[col + 1]; c.text = ''
            p = c.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(f'SESSION {n}'); r.bold = True; n += 1
            for code in cells[col]:
                q = c.add_paragraph(); q.alignment = WD_ALIGN_PARAGRAPH.CENTER; q.add_run(code)
    for row in table.rows:
        row.cells[0].width = Cm(3)
        for c in row.cells[1:]: c.width = Cm(8.2)
    doc.add_paragraph()
    p = doc.add_paragraph(); r = p.add_run('KEY TO VENUE ALLOCATION'); r.bold = True
    half = (len(KEY) + 1) // 2
    kt = doc.add_table(rows=half, cols=2)
    for i, (code, desc) in enumerate(KEY):
        kt.cell(i % half, i // half).text = f'{code}\t-\t{desc}.'
    name = os.path.join(OUT, f'sample-timetable-v{version}.docx')
    doc.save(name)
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', OUT, name], check=True, capture_output=True)
    os.remove(name)
    print('wrote', name.replace('.docx', '.pdf'))

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    build(1); build(2)
