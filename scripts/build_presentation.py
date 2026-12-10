"""Build the SAMS final presentation deck (16:9) with python-pptx."""
import sys
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.dml import MSO_LINE_DASH_STYLE
from pptx.util import Inches, Pt, Emu

ROOT = Path(sys.argv[1])
OUT = Path(sys.argv[2])
SHOTS = ROOT / "docs" / "screenshots"
LOGO = ROOT / "frontend" / "public" / "sams-mark.png"

BG = RGBColor(0x0B, 0x0A, 0x09)
SURFACE = RGBColor(0x1A, 0x18, 0x16)
SURFACE2 = RGBColor(0x24, 0x20, 0x1D)
BORDER = RGBColor(0x36, 0x30, 0x2B)
TEXT = RGBColor(0xF6, 0xF1, 0xEA)
MUTED = RGBColor(0xA8, 0x9F, 0x95)
ORANGE = RGBColor(0xFF, 0x8A, 0x3D)
ORANGE_DIM = RGBColor(0x4A, 0x2A, 0x14)
GREEN = RGBColor(0x5F, 0xD0, 0x8A)
AMBER = RGBColor(0xF2, 0xC1, 0x4E)
RED = RGBColor(0xF0, 0x6A, 0x5E)
FONT = "Inter"
HEAD = "Inter Display"

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
BLANK = prs.slide_layouts[6]
W, H = 13.333, 7.5
M = 0.75  # side margin


def slide(notes=""):
    s = prs.slides.add_slide(BLANK)
    bg = s.background.fill
    bg.solid()
    bg.fore_color.rgb = BG
    if notes:
        s.notes_slide.notes_text_frame.text = notes
    return s


def text(s, x, y, w, h, content, size=18, color=TEXT, bold=False, font=FONT, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, spacing=1.1):
    """content: str or list of (str | list of runs (text, color, bold)) paragraphs."""
    box = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    paras = content if isinstance(content, list) else [content]
    for i, para in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        runs = para if isinstance(para, list) else [(para, color, bold)]
        for run_text, run_color, run_bold in runs:
            r = p.add_run()
            r.text = run_text
            r.font.size = Pt(size)
            r.font.color.rgb = run_color
            r.font.bold = run_bold
            r.font.name = font
    return box


def card(s, x, y, w, h, fill=SURFACE, line=BORDER, radius=0.08):
    shp = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.adjustments[0] = radius
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
        shp.line.width = Pt(1)
    shp.shadow.inherit = False
    shp.text_frame.text = ""
    return shp


def bar(s, x, y, w, h, color=ORANGE):
    shp = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    shp.line.fill.background()
    shp.shadow.inherit = False
    return shp


def arrow(s, x1, y1, x2, y2, color=ORANGE):
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = color
    c.line.width = Pt(2)
    ln = c.line._get_or_add_ln()
    tail = ln.makeelement("{http://schemas.openxmlformats.org/drawingml/2006/main}tailEnd", {"type": "triangle", "w": "med", "len": "med"})
    ln.append(tail)
    return c


def header(s, eyebrow, title, n):
    bar(s, M, 0.62, 0.42, 0.06)
    text(s, M + 0.55, 0.47, 8, 0.35, eyebrow.upper(), size=12, color=ORANGE, bold=True)
    text(s, M, 0.88, W - 2 * M, 1.0, title, size=34, bold=True, font=HEAD)
    n = len(prs.slides._sldIdLst)
    text(s, W - M - 1.5, H - 0.48, 1.5, 0.3, f"SAMS · {n:02d}", size=10, color=MUTED, align=PP_ALIGN.RIGHT)


def picture(s, path, x, y, w=None, h=None, frame=True):
    if frame:
        pad = 0.06
        pw = w if w else None
        pic = s.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(w) if w else None, Inches(h) if h else None)
        bx = card(s, x - pad, y - pad, pic.width / 914400 + 2 * pad, pic.height / 914400 + 2 * pad, fill=SURFACE2, radius=0.03)
        # keep the frame behind the picture
        s.shapes._spTree.remove(bx._element)
        s.shapes._spTree.insert(2, bx._element)
        return pic
    return s.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(w) if w else None, Inches(h) if h else None)


# --- flowchart helpers -------------------------------------------------------
KIND = {
    "step": (SURFACE, BORDER, TEXT),
    "start": (ORANGE_DIM, ORANGE, TEXT),
    "good": (RGBColor(0x14, 0x2E, 0x20), GREEN, TEXT),
    "bad": (RGBColor(0x36, 0x16, 0x13), RED, TEXT),
    "warn": (RGBColor(0x33, 0x29, 0x10), AMBER, TEXT),
}
LINE = RGBColor(0x8A, 0x80, 0x76)


def node(s, x, y, w, h, title, sub="", kind="step", size=15):
    fill, line, fg = KIND[kind]
    shp = card(s, x, y, w, h, fill=fill, line=line, radius=0.5 if kind == "start" else 0.12)
    shp.line.width = Pt(1.5)
    paras = [[(title, fg, True)]] + ([[(sub, MUTED, False)]] if sub else [])
    box = text(s, x + 0.12, y, w - 0.24, h, paras, size=size, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, spacing=1.05)
    if sub:
        box.text_frame.paragraphs[1].runs[0].font.size = Pt(size - 3)
    return (x, y, w, h)


def decision(s, x, y, w, h, title, size=13):
    shp = s.shapes.add_shape(MSO_SHAPE.DIAMOND, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid(); shp.fill.fore_color.rgb = SURFACE2
    shp.line.color.rgb = ORANGE; shp.line.width = Pt(1.5)
    shp.shadow.inherit = False
    text(s, x + w * 0.2, y, w * 0.6, h, [[(title, TEXT, True)]], size=size, align=PP_ALIGN.CENTER,
         anchor=MSO_ANCHOR.MIDDLE, spacing=1.0)
    return (x, y, w, h)


def seg(s, x1, y1, x2, y2, head=False, color=ORANGE, dash=False, width=1.75):
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = color
    c.line.width = Pt(width)
    if dash:
        c.line.dash_style = MSO_LINE_DASH_STYLE.DASH
    if head:
        ln = c.line._get_or_add_ln()
        ln.append(ln.makeelement("{http://schemas.openxmlformats.org/drawingml/2006/main}tailEnd",
                                 {"type": "triangle", "w": "med", "len": "med"}))
    return c


def path(s, pts, label=None, at=None, color=ORANGE, dash=False):
    for i in range(len(pts) - 1):
        seg(s, *pts[i], *pts[i + 1], head=i == len(pts) - 2, color=color, dash=dash)
    if label:
        lx, ly = at if at else ((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2)
        tag(s, lx, ly, label)


def tag(s, x, y, label, color=None):
    w = 0.14 + 0.085 * len(label)
    b = card(s, x - w / 2, y - 0.15, w, 0.3, fill=BG, line=None, radius=0.5)
    text(s, x - w / 2, y - 0.15, w, 0.3, label, size=11, color=color or ORANGE, bold=True,
         align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)


def R(b): return b[0] + b[2]
def B(b): return b[1] + b[3]
def CX(b): return b[0] + b[2] / 2
def CY(b): return b[1] + b[3] / 2


# 1. Title -------------------------------------------------------------------
s = slide("Introduce the project in one sentence (blind round: do not say your name or college): SAMS is a web app that records lecture attendance "
          "from the timetable, using face recognition where it saves time and a person where it could be wrong.")
bar(s, 0, 0, 0.18, H)
s.shapes.add_picture(str(LOGO), Inches(M + 0.1), Inches(1.15), Inches(1.0), Inches(1.0))
text(s, M + 0.1, 2.45, 11, 0.4, "FINAL PROJECT PRESENTATION", size=14, color=ORANGE, bold=True)
text(s, M + 0.05, 2.85, 11, 1.6, "SAMS", size=96, bold=True, font=HEAD)
text(s, M + 0.1, 4.6, 11, 0.6, "Smart Attendance Management System", size=30, color=TEXT)
text(s, M + 0.1, 5.3, 10.5, 0.9,
     "Timetable-driven attendance with face recognition that proposes and people who decide.",
     size=18, color=MUTED)
bar(s, M + 0.1, 6.25, 11.8, 0.015, BORDER)
text(s, M + 0.1, 6.4, 11.8, 0.4, "Web app  ·  Face recognition  ·  Self-hosted  ·  Runs on a laptop CPU",
     size=14, color=MUTED)

# 2. Problem -----------------------------------------------------------------
s = slide("0:00–0:40. Every lecture loses minutes to roll call, registers get re-typed, students find out their "
          "attendance too late, and proxy attendance is easy. We wanted attendance that is fast, accurate and accountable.")
header(s, "The problem", "Attendance quietly costs every lecture", 2)
problems = [
    ("Roll call eats teaching time", "Calling every name, every lecture, every day."),
    ("Proxies go unnoticed", "A friend answering “present” is hard to catch in a full room."),
    ("Registers get re-typed", "Paper to spreadsheet to report, with errors at every copy."),
    ("Students find out too late", "Shortfalls surface at the end of term, when nothing can be fixed."),
]
cw, gap = (W - 2 * M - 3 * 0.3) / 4, 0.3
for i, (t, d) in enumerate(problems):
    x = M + i * (cw + gap)
    card(s, x, 2.35, cw, 3.6)
    text(s, x + 0.35, 2.7, 1, 0.8, f"0{i + 1}", size=40, color=ORANGE, bold=True, font=HEAD)
    text(s, x + 0.35, 3.75, cw - 0.7, 0.9, t, size=21, bold=True)
    text(s, x + 0.35, 4.7, cw - 0.7, 1.2, d, size=15, color=MUTED)
text(s, M, 6.35, W - 2 * M, 0.5,
     [[("And many face-attendance products are closed, cloud-hosted and vague about biometric data.", MUTED, False)]],
     size=15)

# 3. Solution ----------------------------------------------------------------
s = slide("0:40–1:30. SAMS links timetable, roster and attendance. Each lecture becomes a session; each student ends "
          "it with exactly one record. Four ways to mark. Recognition only proposes; verification rules or the teacher decide.")
header(s, "Our answer", "One lecture. One session. One record per student.", 3)
methods = [("Manual", "Tap-to-mark roster, always available"),
           ("Live camera", "Faces tracked across frames, marked once confirmed"),
           ("Photo", "Up to 3 classroom photos; teacher reviews every match"),
           ("Video", "Recorded lecture sampled; only roster students marked")]
cw = (W - 2 * M - 3 * 0.3) / 4
for i, (t, d) in enumerate(methods):
    x = M + i * (cw + 0.3)
    card(s, x, 2.25, cw, 2.45)
    bar(s, x + 0.35, 2.55, 0.5, 0.06)
    text(s, x + 0.35, 2.75, cw - 0.7, 0.5, t, size=20, bold=True)
    text(s, x + 0.35, 3.3, cw - 0.7, 1.3, d, size=14, color=MUTED)
card(s, M, 4.95, W - 2 * M, 1.8, fill=ORANGE_DIM, line=ORANGE)
text(s, M + 0.5, 4.95, W - 2 * M - 1, 1.8,
     [[("Recognition proposes. ", ORANGE, True), ("Rules and teachers decide.", TEXT, True)],
      [("Every path ends in the same audited record — no duplicates, corrections logged.", MUTED, False)]],
     size=24, anchor=MSO_ANCHOR.MIDDLE, spacing=1.25)

# 4. Data flow -----------------------------------------------------------------
s = slide("The core chain. A timetable entry creates a session; closing it gives every rostered student exactly one "
          "record. The database itself refuses a second record for the same student in the same session.")
header(s, "How a lecture flows", "From timetable to a record nobody can duplicate", 4)
chain = [("Class", "roster of students"), ("Timetable entry", "subject · room · time"),
         ("Attendance session", "opened for the lecture"), ("Attendance record", "present · late · absent")]
bw, by, bh = 2.7, 2.45, 1.55
gapx = (W - 2 * M - 4 * bw) / 3
for i, (t, d) in enumerate(chain):
    x = M + i * (bw + gapx)
    hl = i == 3
    card(s, x, by, bw, bh, fill=ORANGE_DIM if hl else SURFACE, line=ORANGE if hl else BORDER)
    text(s, x + 0.25, by + 0.28, bw - 0.4, 0.5, t, size=17, bold=True)
    text(s, x + 0.25, by + 0.85, bw - 0.4, 0.6, d, size=13, color=MUTED)
    if i < 3:
        arrow(s, x + bw + 0.12, by + bh / 2, x + bw + gapx - 0.12, by + bh / 2)
sx = M + 3 * (bw + gapx)
card(s, sx, 4.75, bw, 1.0)
text(s, sx + 0.3, 4.75, bw - 0.6, 1.0, [[("Student", TEXT, True)], [("linked to a login", MUTED, False)]],
     size=17, anchor=MSO_ANCHOR.MIDDLE)
arrow(s, sx + bw / 2, 4.7, sx + bw / 2, by + bh + 0.08)
card(s, M, 4.75, 8.3, 1.6)
text(s, M + 0.4, 4.92, 7.6, 1.4,
     [[("UNIQUE (session_id, student_id)", ORANGE, True)],
      [("Duplicates are impossible at the database level. Closing a session marks everyone not present as absent, "
        "so the totals always add up to the roster.", MUTED, False)]],
     size=16, spacing=1.2)

# 4b. Session lifecycle flowchart ---------------------------------------------
s = slide("Walk the panel through one lecture. Recognition only proposes; unsure matches go to the teacher. "
          "Closing the session marks everyone else absent, so totals always equal the roster.")
header(s, "Flowchart · one lecture", "The life of an attendance session", 0)
y1, y3 = 2.45, 5.75
a = node(s, 0.75, y1, 2.0, 1.15, "Lecture in timetable", kind="start")
b = node(s, 3.2, y1, 2.0, 1.15, "Open session", "roster loaded")
c = node(s, 5.65, y1, 2.3, 1.15, "Mark attendance", "camera · photo · video")
d = decision(s, 8.35, y1 - 0.1, 2.1, 1.35, "Confident match?")
e = node(s, 10.85, y1, 1.73, 1.15, "Present", "1 record", kind="good")
path(s, [(R(a), CY(a)), (b[0], CY(b))])
path(s, [(R(b), CY(b)), (c[0], CY(c))])
path(s, [(R(c), CY(c)), (d[0], CY(c))])
path(s, [(R(d), CY(c)), (e[0], CY(e))], "yes")
r = node(s, 8.4, 4.15, 2.0, 1.0, "Teacher reviews", "accept or reject", kind="warn")
path(s, [(CX(d), B(d)), (CX(d), r[1])], "unsure", at=(CX(d), (B(d) + r[1]) / 2))
path(s, [(R(r), CY(r)), (11.3, CY(r)), (11.3, B(e))], "confirmed", at=(11.3, 4.0))
path(s, [(CX(c), y1), (CX(c), 2.12), (12.1, 2.12), (12.1, y1)], "manual marking", at=(9.3, 2.12))
f = node(s, 10.85, y3, 1.73, 1.05, "Close session", kind="step")
path(s, [(12.1, B(e)), (12.1, f[1])])
g = node(s, 7.75, y3, 2.6, 1.05, "Everyone else", "marked absent")
path(s, [(f[0], CY(f)), (R(g), CY(g))])
h = node(s, 4.6, y3, 2.65, 1.05, "Reports + student portal", "updated from the same records", kind="start")
path(s, [(g[0], CY(g)), (R(h), CY(h))])
card(s, 0.75, y3, 3.4, 1.05)
text(s, 0.95, y3, 3.0, 1.05, [[("Database guard", ORANGE, True)], [("UNIQUE(session, student): a second mark never creates a second record", MUTED, False)]],
     size=12, anchor=MSO_ANCHOR.MIDDLE, spacing=1.1)

# 5. Face pipeline -------------------------------------------------------------
s = slide("1:30–2:30. SCRFD detects faces and five landmarks, we align each face to 112×112, ArcFace turns it into "
          "512 numbers, and we compare those to the class gallery by cosine similarity. Pretrained models — we did not train them.")
header(s, "Face recognition pipeline", "Five steps from camera frame to a decision", 5)
steps = [("Detect", "SCRFD-10GF", "Face boxes + 5 landmarks"),
         ("Align", "Similarity transform", "Canonical 112 × 112 crop"),
         ("Embed", "ArcFace ResNet-50", "512-number face vector"),
         ("Match", "Cosine similarity", "Against the encrypted class gallery"),
         ("Decide", "Rules + people", "Verified · needs review · unknown")]
sw = 2.05
sg = (W - 2 * M - 5 * sw) / 4
for i, (t, m, d) in enumerate(steps):
    x = M + i * (sw + sg)
    hl = i == 4
    card(s, x, 2.4, sw, 2.9, fill=ORANGE_DIM if hl else SURFACE, line=ORANGE if hl else BORDER)
    text(s, x + 0.25, 2.62, sw - 0.5, 0.4, f"STEP {i + 1}", size=11, color=ORANGE, bold=True)
    text(s, x + 0.25, 2.98, sw - 0.5, 0.5, t, size=24, bold=True, font=HEAD)
    text(s, x + 0.25, 3.62, sw - 0.5, 0.6, m, size=14, color=TEXT, bold=True)
    text(s, x + 0.25, 4.22, sw - 0.5, 1.0, d, size=13, color=MUTED)
    if i < 4:
        arrow(s, x + sw + 0.05, 3.85, x + sw + sg - 0.05, 3.85)
text(s, M, 5.75, W - 2 * M, 0.9,
     [[("InsightFace buffalo_l", TEXT, True), ("  ·  ONNX Runtime  ·  runs on an ordinary laptop CPU — no GPU, no cloud", MUTED, False)],
      [("Detector 16.9 MB · recognizer 174 MB · ≈ 34 ms per face to embed (measured)", MUTED, False)]],
     size=15, spacing=1.3)

# 5b. Enrollment flowchart ------------------------------------------------------
s = slide("Enrollment is where most errors are stopped: no consent, no data; bad quality, retake; a face that "
          "already belongs to another student is rejected. Only an encrypted 512-number template is stored.")
header(s, "Flowchart · face enrollment", "How a face gets into the system — safely", 0)
y1, y2, y3 = 2.5, 4.4, 6.0
a = node(s, 0.75, y1, 1.9, 1.15, "Begin face setup", kind="start")
d1 = decision(s, 3.0, y1 - 0.1, 1.95, 1.35, "Consent given?")
c = node(s, 5.3, y1, 2.0, 1.15, "Capture a pose", "front, then turns")
d2 = decision(s, 7.65, y1 - 0.1, 2.0, 1.35, "Quality + pose OK?", size=12)
path(s, [(R(a), CY(a)), (d1[0], CY(a))])
path(s, [(R(d1), CY(a)), (c[0], CY(c))], "yes")
path(s, [(R(c), CY(c)), (d2[0], CY(c))])
path(s, [(CX(d2), d2[1]), (CX(d2), 2.12), (CX(c), 2.12), (CX(c), c[1])], "no · retake", at=(7.48, 2.12))
stop = node(s, 3.0, y2, 1.95, 1.05, "Stop", "nothing stored", kind="bad")
path(s, [(CX(d1), B(d1)), (CX(d1), stop[1])], "no", at=(CX(d1), (B(d1) + y2) / 2))
d3 = decision(s, 7.6, y2 - 0.1, 2.1, 1.4, "Matches another student ≥ 0.80?", size=11)
path(s, [(CX(d2), B(d2)), (CX(d2), d3[1])], "yes", at=(CX(d2), (B(d2) + d3[1]) / 2))
rej = node(s, 5.1, y2, 2.1, 1.05, "Rejected", "one person, one identity", kind="bad")
path(s, [(d3[0], CY(rej)), (R(rej), CY(rej))], "yes")
enc = node(s, 10.15, y2, 2.43, 1.05, "Encrypt + store", "512 numbers · Fernet", kind="good")
path(s, [(R(d3), CY(enc)), (enc[0], CY(enc))], "no")
done = node(s, 10.15, y3, 2.43, 0.95, "Ready for recognition", "after all required poses", kind="start", size=14)
path(s, [(CX(enc), B(enc)), (CX(enc), done[1])])
text(s, 0.75, y3 + 0.05, 8.9, 0.9,
     [[("Checked on the server: ", TEXT, True), ("face size · sharpness · brightness · head yaw / pitch / roll", MUTED, False)],
      [("Never stored: ", TEXT, True), ("the enrollment photos — only the encrypted template. Students can withdraw any time.", MUTED, False)]],
     size=13, spacing=1.35)

# 6. Decision rules ------------------------------------------------------------
s = slide("2:30–3:30. A similarity score is not a probability, so each path has rules. Live video needs 4 of 7 frames "
          "to agree. Photos are split into verified, needs-review and unknown, and the teacher confirms. Video marks only roster students.")
header(s, "Trust by design", "A score is not a decision — rules are", 6)
cols = [
    ("Live camera", [("4 of 7 frames", "agree on the same student"), ("≥ 75 %", "consistency across the window"),
                     ("Tracked", "faces followed between frames")]),
    ("Classroom photo", [("≥ 0.58", "+0.05 over runner-up → verified"), ("0.40 – 0.58", "→ needs teacher review"),
                         ("< 0.40", "→ unknown, never guessed")]),
    ("Recorded video", [("≥ 2 frames", "or one match ≥ 0.65"), ("Roster only", "other classes are never marked"),
                        ("No duplicates", "already-present students skipped")]),
]
cw = (W - 2 * M - 2 * 0.35) / 3
for i, (t, rows) in enumerate(cols):
    x = M + i * (cw + 0.35)
    card(s, x, 2.2, cw, 3.85)
    text(s, x + 0.4, 2.42, cw - 0.8, 0.5, t, size=21, bold=True)
    for j, (big, small) in enumerate(rows):
        yy = 3.1 + j * 0.95
        bar(s, x + 0.4, yy + 0.05, 0.05, 0.62, ORANGE)
        text(s, x + 0.62, yy, cw - 1.0, 0.4, big, size=19, color=ORANGE, bold=True)
        text(s, x + 0.62, yy + 0.38, cw - 1.0, 0.4, small, size=13, color=MUTED)
text(s, M, 6.3, W - 2 * M, 0.5,
     [[("Enrollment guard: ", TEXT, True),
       ("a new face that matches another student at ≥ 0.80 is rejected, so one person cannot enroll twice.", MUTED, False)]],
     size=15)

# 6b. Photo attendance pipeline ---------------------------------------------------
s = slide("The photo path end to end. Detection runs on the whole photo and on overlapping tiles so back-row faces "
          "are found. Each face gets a bucket; only the teacher's confirmation writes records.")
header(s, "Flowchart · photo attendance", "From a classroom photo to saved records", 0)
y1 = 2.35
bw = 2.1
gx = (W - 2 * M - 5 * bw) / 4
steps = [("Upload photos", "up to 3 per lecture"), ("Shrink in browser", "HEIC → JPEG, phone-safe"),
         ("Find faces", "whole photo + 640 px tiles"), ("Merge boxes", "drop duplicates (NMS)"),
         ("Face → 512 numbers", "ArcFace, per face")]
bx = []
for i, (t, sub) in enumerate(steps):
    bx.append(node(s, M + i * (bw + gx), y1, bw, 1.1, t, sub, kind="start" if i == 0 else "step", size=14))
    if i:
        path(s, [(R(bx[i - 1]), CY(bx[i])), (bx[i][0], CY(bx[i]))])
dd = decision(s, 10.48, 4.25, 2.1, 1.45, "Score vs class gallery", size=12)
path(s, [(CX(bx[4]), B(bx[4])), (CX(bx[4]), dd[1])])
ox, ow = 7.05, 2.45
outs = [node(s, ox, 3.85, ow, 0.78, "Verified", "≥ 0.58 + clear lead", kind="good", size=14),
        node(s, ox, 4.78, ow, 0.78, "Needs review", "0.40 – 0.58", kind="warn", size=14),
        node(s, ox, 5.71, ow, 0.78, "Unknown", "< 0.40 · left unmarked", size=14)]
tx = 10.05
seg(s, dd[0], CY(dd), tx, CY(dd))
seg(s, tx, CY(outs[0]), tx, CY(outs[2]))
for o in outs:
    path(s, [(tx, CY(o)), (R(o), CY(o))])
t = node(s, 3.95, 4.45, 2.45, 1.0, "Teacher confirms", "edits any match", kind="warn")
jx = 6.72
seg(s, ox, CY(outs[0]), jx, CY(outs[0]))
seg(s, ox, CY(outs[1]), jx, CY(outs[1]))
seg(s, jx, CY(outs[0]), jx, CY(outs[1]))
path(s, [(jx, CY(t)), (R(t), CY(t))])
sv = node(s, 0.75, 4.45, 2.6, 1.0, "Save records", "one per student, roster only", kind="good")
path(s, [(t[0], CY(t)), (R(sv), CY(sv))])
text(s, 0.75, 6.1, 5.9, 0.7, [[("Measured: ", ORANGE, True), ("detection on a 12 MP photo 11.9 s → 2.8 s after switching tiles to native 640 px, same faces found.", MUTED, False)]],
     size=12, spacing=1.2)

# 7. Product: dashboard --------------------------------------------------------
s = slide("One application, five workspaces. Each role sees only what it needs; the API enforces the same rules. "
          "Screens shown use fictional review accounts.")
header(s, "The product", "Five roles, one workspace", 7)
picture(s, SHOTS / "operator-1440.png", M, 2.05, w=7.6)
roles = [("Admin", "Accounts, timetable, roster, audit"), ("HOD", "Department overview, marksheets"),
         ("Faculty", "My classes, logbook, marks"), ("Operator", "Run attendance, enroll faces"),
         ("Student", "Own attendance, timetable, chat")]
rx = M + 7.6 + 0.55
for i, (r, d) in enumerate(roles):
    yy = 2.05 + i * 0.95
    card(s, rx, yy, W - M - rx, 0.8)
    text(s, rx + 0.3, yy + 0.1, 1.6, 0.6, r, size=17, bold=True, color=ORANGE, anchor=MSO_ANCHOR.MIDDLE)
    text(s, rx + 1.75, yy + 0.1, W - M - rx - 1.95, 0.6, d, size=13, color=MUTED, anchor=MSO_ANCHOR.MIDDLE)
text(s, M, 6.95, 7.6, 0.3, "Operator dashboard · fictional review data", size=10, color=MUTED)

# 8. Student portal ------------------------------------------------------------
s = slide("Students see their own attendance as it happens, with a target calculator, timetable, correction requests "
          "and a private face self-check that now also accepts a short video. Works on phones.")
header(s, "For students", "Their attendance, live — on any phone", 8)
picture(s, SHOTS / "student-1440.png", M, 2.05, w=6.2)
phone = picture(s, SHOTS / "student-375.png", M + 6.55, 2.05, h=4.75)
fx = M + 6.55 + phone.width / 914400 + 0.45
feats = ["Live attendance %", "Target calculator", "Day and week timetable",
         "Correction requests", "Face self-check, incl. video", "Class space and chat"]
for i, f in enumerate(feats):
    yy = 2.15 + i * 0.75
    text(s, fx, yy, 0.3, 0.4, "●", size=12, color=ORANGE)
    text(s, fx + 0.3, yy - 0.04, W - M - fx - 0.3, 0.7, f, size=14)

# 9. Architecture -------------------------------------------------------------
s = slide("React and TypeScript front end, FastAPI back end over JWT-secured REST, SQLAlchemy over SQLite on a laptop "
          "or PostgreSQL in production. The AI engine runs inside the backend on CPU.")
header(s, "Architecture", "A standard, testable web stack", 9)
layers = [("Browser", "React 18 · TypeScript · Vite · Tailwind", "camera, photo and video capture"),
          ("API", "FastAPI · REST + WebSocket · JWT", "role and class-scope checks on every route"),
          ("Services", "Attendance · academics · portal · reports", "session locks, audit log"),
          ("Data", "SQLAlchemy + Alembic", "SQLite (laptop) · PostgreSQL (production)")]
lw, lh = 7.4, 0.95
for i, (t, a, b) in enumerate(layers):
    yy = 2.15 + i * (lh + 0.28)
    card(s, M, yy, lw, lh)
    text(s, M + 0.35, yy, 1.6, lh, t, size=18, bold=True, color=ORANGE, anchor=MSO_ANCHOR.MIDDLE)
    text(s, M + 1.95, yy + 0.14, lw - 2.2, 0.4, a, size=15, bold=True)
    text(s, M + 1.95, yy + 0.52, lw - 2.2, 0.4, b, size=13, color=MUTED)
    if i < 3:
        arrow(s, M + lw / 2, yy + lh + 0.02, M + lw / 2, yy + lh + 0.26)
ax = M + lw + 0.6
aw = W - M - ax
card(s, ax, 2.15, aw, 2.6, fill=ORANGE_DIM, line=ORANGE)
text(s, ax + 0.35, 2.35, aw - 0.7, 2.3,
     [[("AI engine", ORANGE, True)], [("SCRFD detection · alignment · ArcFace embeddings · tracking · temporal "
                                       "verification · quality and pose checks", TEXT, False)],
      [("In-memory, encrypted-at-rest gallery", MUTED, False)]],
     size=15, spacing=1.25)
arrow(s, ax - 0.08, 3.45, M + lw + 0.08, 3.45)
card(s, ax, 4.95, aw, 1.95)
text(s, ax + 0.35, 5.1, aw - 0.7, 1.7,
     [[("Deployment", TEXT, True)], [("Docker · Nginx · Cloudflare HTTPS", MUTED, False)],
      [("Runs offline on one laptop for demos", MUTED, False)]], size=14, spacing=1.2)

# 9b. Sequence diagram -----------------------------------------------------------
s = slide("The same photo flow as a sequence diagram: who talks to whom. The AI engine runs inside the backend; "
          "the gallery is held in memory, decrypted from the database at start-up.")
header(s, "Sequence diagram", "One photo attendance request, step by step", 0)
lanes = [("Teacher", 1.65), ("React app", 4.15), ("FastAPI", 6.65), ("AI engine", 9.15), ("Database", 11.6)]
top, bottom = 1.95, 7.0
for name, x in lanes:
    node(s, x - 0.9, top, 1.8, 0.5, name, kind="start" if name == "Teacher" else "step", size=13)
    seg(s, x, top + 0.5, x, bottom, color=BORDER, dash=True, width=1.25)
X = dict(lanes)
msgs = [("Teacher", "React app", "choose class photo", False),
        ("React app", "FastAPI", "POST /preview + JWT", False),
        ("FastAPI", "FastAPI", "check role + class scope", False),
        ("FastAPI", "AI engine", "detect + embed faces", False),
        ("AI engine", "AI engine", "match in-memory gallery", False),
        ("AI engine", "FastAPI", "scores per face", True),
        ("FastAPI", "React app", "verified / review / unknown", True),
        ("Teacher", "React app", "confirm marks", False),
        ("React app", "FastAPI", "POST /confirm", False),
        ("FastAPI", "Database", "insert records · UNIQUE per student", False),
        ("Database", "FastAPI", "saved", True),
        ("FastAPI", "React app", "attendance updated", True)]
y = 2.85
for i, (a_, b_, label, ret) in enumerate(msgs):
    xa, xb = X[a_], X[b_]
    col = MUTED if ret else ORANGE
    if a_ == b_:
        card(s, xa - 0.07, y - 0.13, 0.14, 0.3, fill=ORANGE, line=None, radius=0.3)
        text(s, xa + 0.18, y - 0.16, 2.3, 0.3, label, size=11, color=TEXT)
    else:
        seg(s, xa, y, xb, y, head=True, color=col, dash=ret)
        lx = min(xa, xb)
        text(s, lx + 0.1, y - 0.29, abs(xb - xa) - 0.2, 0.28, label, size=11, color=TEXT if not ret else MUTED,
             align=PP_ALIGN.CENTER)
    text(s, 0.3, y - 0.15, 0.35, 0.3, str(i + 1), size=10, color=ORANGE, bold=True, align=PP_ALIGN.RIGHT)
    y += 0.345

# 10. Security -----------------------------------------------------------------
s = slide("Templates are encrypted, students consent and can withdraw, the API never returns face data, and every "
          "override is audited. Production refuses to start with weak secrets.")
header(s, "Security and privacy", "Biometric data handled like it matters", 10)
blocks = [("Accounts and access", ["bcrypt password hashing", "JWT (8 h) + revocable refresh sessions",
                                   "5 roles enforced by the API, not just the UI", "Teachers limited to their assigned classes",
                                   "Rate limits · CORS allowlist · HSTS · CSP", "Audit log of sign-ins and overrides"]),
          ("Face data", ["Consent required before enrollment", "Templates Fernet-encrypted at rest",
                         "Never returned by any API", "Student can withdraw and delete at any time",
                         "Enrollment photos are not kept", "Student video self-check never uploads the video"])]
cw = (W - 2 * M - 0.4) / 2
for i, (t, items) in enumerate(blocks):
    x = M + i * (cw + 0.4)
    card(s, x, 2.2, cw, 4.3, fill=ORANGE_DIM if i else SURFACE, line=ORANGE if i else BORDER)
    text(s, x + 0.45, 2.45, cw - 0.9, 0.5, t, size=22, bold=True)
    for j, it in enumerate(items):
        yy = 3.1 + j * 0.55
        text(s, x + 0.45, yy, 0.3, 0.4, "✓", size=15, color=GREEN, bold=True)
        text(s, x + 0.8, yy, cw - 1.25, 0.5, it, size=15)

# 11. Results ------------------------------------------------------------------
s = slide("3:30–4:30. All numbers here were measured during the final audit on 8 December 2026. On a copy of the real "
          "roster, a closed session produced exactly 66 records. We have not measured classroom accuracy yet — say so.")
header(s, "Measured results", "Tested end to end — every number measured", 11)
stats = [("271", "backend tests passed", "pytest, including recognition and attendance rules"),
         ("62 × 7", "pages × screen widths", "browser audit: 0 errors, 0 layout overflows"),
         ("66 = 66", "records after closing", "real roster copy: 1 present + 65 absent, no duplicates"),
         ("4.3×", "faster photo detection", "12 MP photo: 11.9 s → 2.8 s, same faces found"),
         ("403", "for students on staff data", "students blocked from staff and others’ records"),
         ("28 MB", "phone photo accepted", "large and HEIC photos resized in the browser")]
cw, ch = (W - 2 * M - 2 * 0.3) / 3, 1.95
for i, (big, label, d) in enumerate(stats):
    x = M + (i % 3) * (cw + 0.3)
    yy = 2.15 + (i // 3) * (ch + 0.3)
    card(s, x, yy, cw, ch)
    text(s, x + 0.4, yy + 0.22, cw - 0.8, 0.8, big, size=40, bold=True, color=ORANGE, font=HEAD)
    text(s, x + 0.4, yy + 1.0, cw - 0.8, 0.4, label, size=16, bold=True)
    text(s, x + 0.4, yy + 1.38, cw - 0.8, 0.5, d, size=12, color=MUTED)
text(s, M, 6.68, W - 2 * M, 0.4,
     [[("Not yet measured: ", AMBER, True), ("real classroom recognition accuracy — the next step, on a consented test set.", MUTED, False)]],
     size=14)

# 12. Challenges --------------------------------------------------------------
s = slide("Pick two of these to talk about; the rest are ready for viva questions.")
header(s, "Engineering challenges", "What was hard, and how we solved it", 12)
rows = [("Saying “unknown”", "Thresholds plus a margin over the runner-up, instead of always picking the nearest face"),
        ("One bad frame = false mark", "Tracking and 4-of-7 temporal verification live; teacher review for photos"),
        ("Two databases, one codebase", "SQLAlchemy + Alembic; audit caught and fixed a module that ignored the setting"),
        ("Two paths marking at once", "Session lock plus a database unique constraint"),
        ("Slow detection on big photos", "Tiles at native 640 px instead of upscaled 1280 px: 4.3–4.8× faster"),
        ("Phones rejected large photos", "Browser-side HEIC conversion and resizing before upload")]
for i, (p, sol) in enumerate(rows):
    yy = 2.1 + i * 0.75
    card(s, M, yy, W - 2 * M, 0.62, fill=SURFACE if i % 2 == 0 else BG, line=None)
    text(s, M + 0.35, yy, 3.9, 0.62, p, size=16, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    text(s, M + 4.3, yy, 0.4, 0.62, "→", size=16, color=ORANGE, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    text(s, M + 4.75, yy, W - 2 * M - 5.0, 0.62, sol, size=15, color=MUTED, anchor=MSO_ANCHOR.MIDDLE)

# 13. Limits & future ----------------------------------------------------------
s = slide("Being honest about limits earns trust in a viva. Then show the plan.")
header(s, "Honest limits, clear next steps", "Where SAMS goes next", 13)
cw = (W - 2 * M - 0.4) / 2
lims = ["No measured classroom accuracy yet", "No robust liveness check for still photos",
        "Poor light, masks and tiny faces cut matches", "One backend worker (in-memory gallery)",
        "Classroom cameras tested manually only"]
fut = ["Calibrate thresholds on consented test data", "Active liveness: blink or head-turn challenge",
       "Shared cache to scale past one worker", "Low-attendance alerts",
       "Offline mobile app with sync"]
for i, (t, items, col) in enumerate([("Limitations", lims, AMBER), ("Future scope", fut, ORANGE)]):
    x = M + i * (cw + 0.4)
    card(s, x, 2.2, cw, 4.3)
    text(s, x + 0.45, 2.45, cw - 0.9, 0.5, t, size=22, bold=True, color=col)
    for j, it in enumerate(items):
        yy = 3.2 + j * 0.62
        text(s, x + 0.45, yy, 0.3, 0.4, "—" if i == 0 else "→", size=15, color=col, bold=True)
        text(s, x + 0.85, yy, cw - 1.3, 0.6, it, size=15)

# 14. Demo + close ----------------------------------------------------------------
s = slide("4:30–5:00. SAMS saves lecture time, makes attendance auditable and gives students visibility, while handling "
          "biometric data responsibly. Then switch to the live demo.")
bar(s, 0, 0, 0.18, H)
text(s, M + 0.1, 0.9, 6, 0.4, "LIVE DEMO", size=14, color=ORANGE, bold=True)
demo = ["Admin dashboard and system health", "Start a session from the timetable",
        "Photo attendance with teacher review", "Student portal on a phone", "Video face check"]
for i, d in enumerate(demo):
    yy = 1.5 + i * 0.68
    text(s, M + 0.1, yy, 0.6, 0.5, f"{i + 1}", size=22, color=ORANGE, bold=True, font=HEAD)
    text(s, M + 0.7, yy + 0.03, 5.5, 0.5, d, size=19)
card(s, 7.1, 0.9, W - M - 7.1, 3.55, fill=ORANGE_DIM, line=ORANGE)
text(s, 7.5, 1.15, W - M - 7.9, 3.1,
     [[("Fast", ORANGE, True), (" — a photo or camera instead of a roll call", TEXT, False)],
      [("Accountable", ORANGE, True), (" — one audited record per student", TEXT, False)],
      [("Responsible", ORANGE, True), (" — consented, encrypted face data", TEXT, False)]],
     size=20, spacing=1.6, anchor=MSO_ANCHOR.MIDDLE)
text(s, M + 0.1, 5.2, W - 2 * M, 1.2, "Thank you. Questions?", size=60, bold=True, font=HEAD)
text(s, M + 0.1, 6.5, W - 2 * M, 0.4, "SAMS · Smart Attendance Management System", size=14, color=MUTED)

prs.save(OUT)
print("saved", OUT, len(prs.slides), "slides")
