"""Fill the verified DJ TAMANO v1 original without redrawing its legal pages."""
import hashlib
import base64
import html
import io
import json
import sys
from datetime import date

import pymupdf

EXPECTED_HASH = "7f74500fbccd5408bfa14afcd73909394bbc13744482244a52a2cdaa7c77066b"


def put(page, bounds, text, size=11, *, align="right", minimum=0.8, bold=False, rtl=True):
    rect = pymupdf.Rect(bounds)
    value = html.escape(str(text)).replace("\n", "<br>")
    # MuPDF mirrors horizontal alignment in an RTL paragraph.
    alignment = "left" if align == "right" and rtl else align
    direction = "rtl" if rtl else "ltr"
    spare, _ = page.insert_htmlbox(
        rect,
        f'<p dir="{direction}" style="text-align:{alignment}">{value}</p>',
        css=f"* {{font-family: sans-serif; font-size:{size}pt; color:#101828; margin:0;"
        f"font-weight:{'bold' if bold else 'normal'}; overflow-wrap:anywhere;}}",
        scale_low=minimum,
    )
    if spare < 0:
        raise ValueError(f"FIELD_OVERFLOW {bounds}")


def israel_date(value):
    return date.fromisoformat(value).strftime("%d/%m/%Y")


def shekels(cents):
    whole, agorot = divmod(cents, 100)
    fraction = f".{agorot:02d}" if agorot else ""
    return f"{whole:,}{fraction} ₪"


def clear_fields(page, rectangles):
    for rect in rectangles:
        page.add_redact_annot(rect, fill=(1, 1, 1), cross_out=False)
    page.apply_redactions(images=0, graphics=0)


def notes_pages(pdf, notes, long_names=None):
    appendix = pdf[2]
    if not notes and not long_names:
        return
    if notes and not long_names:
        try:
            put(appendix, (44, 697, 550, 812), "הערות ותנאים מיוחדים\n" + notes, minimum=1)
            return
        except ValueError:
            pass
    if notes:
        put(appendix, (44, 697, 550, 722), "הערות ותנאים מיוחדים מופיעים בעמודי ההמשך.", bold=True)

    stream = io.BytesIO()
    sections = []
    if long_names:
        sections.append(("שמות מזמיני האירוע", long_names))
    if notes:
        sections.append(("הערות ותנאים מיוחדים", notes))
    story = pymupdf.Story(
        "".join(f'<h2 dir="rtl" style="text-align:left">{heading}</h2>'
                f'<p dir="rtl" style="text-align:left">{html.escape(text).replace(chr(10), "<br>")}</p>'
                for heading, text in sections),
        user_css="* { font-family: sans-serif; color: #101828; } p { font-size:11pt; }",
    )
    writer = pymupdf.DocumentWriter(stream)
    story.write(writer, lambda *_: (pymupdf.Rect(0, 0, 595, 841), pymupdf.Rect(44, 42, 550, 794), None))
    writer.close()
    with pymupdf.open(stream=stream.getvalue(), filetype="pdf") as continuation:
        pdf.insert_pdf(continuation)


def render(template, record):
    if hashlib.sha256(template).hexdigest() != EXPECTED_HASH:
        raise ValueError("TEMPLATE_HASH_MISMATCH")
    with pymupdf.open(stream=template, filetype="pdf") as pdf:
        if len(pdf) != 3:
            raise ValueError("TEMPLATE_LAYOUT_MISMATCH")
        first, appendix = pdf[0], pdf[2]
        clear_fields(first, [(42, 112, 552, 220)])
        long_names = None
        try:
            put(first, (42, 108, 551, 151), "צד א׳ (מזמין האירוע): " + record["names"], 14, bold=True)
        except ValueError:
            long_names = record["names"]
            put(first, (42, 108, 551, 151), "צד א׳ (מזמין האירוע): השמות המלאים בעמוד ההמשך", 14, bold=True)
        put(first, (42, 148, 551, 173), "צד ב׳ (ספק המוזיקה): DJ TAMANO – יצחק תמנו", 11)
        put(first, (301, 165, 551, 190), "תאריך עריכת ההסכם: " + israel_date(record["agreementDate"]), 12, bold=True)
        put(first, (42, 165, 296, 190), "תאריך האירוע: " + israel_date(record["date"]), 12, bold=True)
        put(first, (230, 183, 551, 208), "מיקום האירוע: " + record["venue"], 12, bold=True)
        put(first, (42, 183, 225, 208), record["kind"] + " · התחלה: " + record["start"], 11)
        put(first, (369, 201, 551, 224), "טלפון: " + record["phone"])
        email = (record.get("email") or "").strip()
        if email:
            put(first, (42, 201, 363, 224), "דוא״ל: " + email)

        clear_fields(appendix, [(360, 145, 412.85, 160.6), (392, 170, 439.75, 186.3),
                                (42, 530, 552, 678)])
        for bounds, cents in [((245, 135, 408, 161), record["total"]),
                              ((271, 161, 435, 187), record["deposit"]),
                              ((44, 186, 170, 212), record["total"] - record["deposit"])]:
            put(appendix, bounds, shekels(cents), 14, bold=True, rtl=False)
        for x0, x1, title in [(306, 549, "מזמין האירוע (הלקוח)"), (46, 289, "ספק המוזיקה")]:
            put(appendix, (x0, 537, x1, 563), title, 12, bold=True)
            appendix.draw_rect((x0, 566, x1, 644), color=(0.74, 0.8, 0.86), width=0.7)
            put(appendix, (x0 + 7, 570, x1 - 7, 595), "חתימה", 11)
            put(appendix, (x0, 652, x1, 678), "תאריך החתימה: __________________", 11)
        notes_pages(pdf, record["notes"], long_names)
        total_pages = len(pdf)
        for index, page in enumerate(pdf, 1):
            put(page, (43, 815, 552, 840), f'חוזה מס׳ {record["number"]}  |  עמוד {index} מתוך {total_pages}',
                10, align="center")
        return pdf.tobytes(garbage=3, deflate=True, no_new_id=True)


def signed_document(request):
    with pymupdf.open(stream=base64.b64decode(request["pdf"]), filetype="pdf") as pdf:
        page = pdf[2]
        for role, x in [("customer", 306), ("supplier", 46)]:
            person = request[role]
            clear_fields(page, [(x + 4, 568, x + 239, 590), (x, 647, x + 243, 678)])
            for stroke in person["ink"]:
                points = [(x + 7 + a * 229, 591 + b * 47) for a, b in stroke]
                if len(points) > 1:
                    page.draw_polyline(points, color=(0.05, 0.12, 0.23), width=1.1)
            put(page, (x + 5, 568, x + 237, 593), person["name"], 10, bold=True)
            put(page, (x + 5, 650, x + 237, 677), "תאריך החתימה: " + person["date"], 10)
        return pdf.tobytes(garbage=3, deflate=True, no_new_id=True)


def printable_pages(pdf_bytes):
    with pymupdf.open(stream=pdf_bytes, filetype="pdf") as document:
        if len(document) < 3:
            raise ValueError("TEMPLATE_LAYOUT_MISMATCH")
        return [base64.b64encode(page.get_pixmap(matrix=pymupdf.Matrix(2, 2)).tobytes("png")).decode("ascii")
                for page in document]


if __name__ == "__main__":
    try:
        if sys.argv[1] == "--print":
            print(json.dumps(printable_pages(sys.stdin.buffer.read())))
        elif sys.argv[1] == "--sign":
            sys.stdout.buffer.write(signed_document(json.load(io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8"))))
        elif sys.argv[1] == "--render":
            request = json.load(io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8"))
            sys.stdout.buffer.write(render(base64.b64decode(request["template"], validate=True), request["record"]))
        else:
            request = json.load(io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8"))
            with open(sys.argv[1], "rb") as source:
                sys.stdout.buffer.write(render(source.read(), request))
    except ValueError as error:
        sys.stderr.write(str(error))
        sys.exit(2)

