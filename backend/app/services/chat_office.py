"""Read and update limited text fields in chat attachments."""
from copy import copy
from docx.shared import Pt, RGBColor
from io import BytesIO
from itertools import islice
from math import isfinite
from pathlib import PurePath
from zipfile import BadZipFile, ZipFile

from docx import Document
from docx.oxml.ns import qn
from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from pptx import Presentation

OFFICE_MAIN_PARTS = {
    ".docx": "word/document.xml",
    ".xlsx": "xl/workbook.xml",
    ".pptx": "ppt/presentation.xml",
}
MAX_FIELDS = 500


class OfficeEditError(ValueError):
    """A safe explanation to return to the student."""


TEXT_RUN_TAGS = {qn("w:" + name) for name in ("rPr", "t", "tab", "br", "cr")}


def word_paragraph_data(paragraph):
    runs = paragraph.runs
    value = paragraph.text
    simple = "".join(run.text for run in runs) == value and all(
        child.tag in TEXT_RUN_TAGS and (child.tag != qn("w:br") or child.get(qn("w:type")) in (None, "textWrapping"))
        for run in runs
        for child in run._r
    )
    style = paragraph.style.name if paragraph.style else ""
    level = style.removeprefix("Heading ")
    heading = 1 if style == "Title" else int(level) if style.startswith("Heading ") and level in ("1", "2", "3", "4", "5", "6") else None
    return {
        "heading": heading,
        "editable": simple and len(value) <= 10_000,
        "runs": [
            {"text": run.text, "bold": bool(run.bold), "italic": bool(run.italic), "underline": bool(run.underline)}
            for run in runs
        ] if simple else [{"text": value}],
    }


def edit_word_paragraph(paragraph, value):
    if not word_paragraph_data(paragraph)["editable"]:
        raise OfficeEditError("This paragraph contains content the Word editor cannot change.")
    original = paragraph.text
    if not paragraph.runs:
        paragraph.add_run(value)
        return

    # Preserve runs before and after the changed span. Replacement text inherits
    # the formatting at the start of that span.
    start = 0
    while start < min(len(original), len(value)) and original[start] == value[start]:
        start += 1
    suffix = 0
    while suffix < min(len(original), len(value)) - start and original[-1 - suffix] == value[-1 - suffix]:
        suffix += 1
    end = len(original) - suffix
    replacement = value[start:len(value) - suffix]
    offset = 0
    inserted = False
    for run in paragraph.runs:
        text = run.text
        stop = offset + len(text)
        if not inserted and (offset <= start < stop or start == stop == len(original)):
            run.text = text[:start - offset] + replacement + (text[end - offset:] if end <= stop else "")
            inserted = True
        elif offset < end and stop > start:
            run.text = text[end - offset:] if end < stop else ""
        offset = stop


def worksheet_cells(workbook):
    for sheet in workbook.worksheets:
        # The normal workbook reader already populates this sparse map. A
        # rectangular scan can create millions of blank cells from one style.
        populated = (cell for _, cell in sorted(sheet._cells.items()) if cell.value is not None)
        first = next(populated, None)
        if first is None:
            yield sheet["A1"]
        else:
            yield first
            yield from populated


def excel_cell_data(cell):
    return {
        "sheet": cell.parent.title,
        "row": cell.row,
        "column": cell.column_letter,
        "editable": cell.data_type in ("s", "n", "b", "inlineStr")
        and len(str(cell.value or "")) <= 10_000,
    }


def edit_excel_cell(cell, value):
    if not excel_cell_data(cell)["editable"]:
        raise OfficeEditError(f"{cell.coordinate} contains a formula or another read-only cell type.")
    if not value:
        cell.value = None
        return
    if cell.data_type == "b" and value.strip().lower() in ("true", "false"):
        cell.value = value.strip().lower() == "true"
        return
    if cell.data_type == "n":
        try:
            number = float(value.strip())
        except ValueError:
            pass
        else:
            if isfinite(number):
                cell.value = number
                return
    # Excel treats strings beginning with '=' as formulas by default.
    cell.value = value
    cell.data_type = "s"


ALIGN = ["left", "center", "right"]


def read_style(obj, word):
    if word and not obj.runs:
        return {}
    fonts = [run.font for run in obj.runs] if word else [obj.font]
    font = fonts[0]
    align = obj.alignment if word else obj.alignment.horizontal
    color = font.color.rgb if word or (font.color and font.color.type == "rgb") else None
    style = {key: all(bool(getattr(f, key)) for f in fonts) for key in ("bold", "italic", "underline")}
    if font.name:
        style["family"] = font.name
    if font.size:
        style["size"] = font.size.pt if word else font.size
    if color is not None:
        style["color"] = "#" + str(color)[-6:]
    if word and align in range(3):
        style["align"] = ALIGN[align]
    elif align in ALIGN:
        style["align"] = align
    return style


def apply_style(obj, word, style):
    if not (word_paragraph_data(obj) if word else excel_cell_data(obj))["editable"]:
        raise OfficeEditError("This field is read-only.")
    if word and not obj.runs:
        obj.add_run()
    fonts = [run.font for run in obj.runs] if word else [copy(obj.font)]
    for font in fonts:
        for key in ("bold", "italic", "underline"):
            if key in style:
                value = style[key]
                if not word and key == "underline":
                    value = "single" if value else None
                setattr(font, key, value)
        if "family" in style:
            font.name = style["family"]
        if "size" in style:
            font.size = Pt(style["size"]) if word else style["size"]
        if "color" in style:
            rgb = style["color"][1:]
            if word:
                font.color.rgb = RGBColor.from_string(rgb.upper())
            else:
                font.color = "FF" + rgb
    if not word:
        obj.font = fonts[0]
    if "align" in style:
        if word:
            obj.alignment = ALIGN.index(style["align"])
        else:
            alignment = copy(obj.alignment)
            alignment.horizontal = style["align"]
            obj.alignment = alignment


def validate_office_package(extension: str, content: bytes) -> None:
    unreadable = f"This is not a readable {extension} file. Re-save it in Office and upload the new file."
    try:
        with ZipFile(BytesIO(content)) as archive:
            entries = archive.infolist()
            if (
                len(entries) > 1500
                or sum(entry.file_size for entry in entries) > 32 * 1024 * 1024
                or any("vbaproject" in entry.filename.lower() for entry in entries)
            ):
                raise OfficeEditError("This file exceeds the editor limits or contains macros.")
            required_parts = {"[Content_Types].xml", "_rels/.rels", OFFICE_MAIN_PARTS[extension]}
            if not required_parts.issubset(archive.namelist()):
                raise OfficeEditError(unreadable)
    except (BadZipFile, UnicodeError) as error:
        raise OfficeEditError(unreadable) from error


def office_fields(filename, content, edits=None, formats=None):
    formats = formats or {}
    if formats and PurePath(filename).suffix.lower() not in (".docx", ".xlsx"):
        raise OfficeEditError("Formatting requires Word or Excel.")
    extension = PurePath(filename).suffix.lower()
    if extension in {".txt", ".md"}:
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise OfficeEditError("Save this note as UTF-8 before editing.") from error
        if len(text) > 10000 or "\x00" in text:
            raise OfficeEditError("Preview supports UTF-8 notes up to 10,000 characters.")
        if edits is None:
            return [{"label": "Note", "value": text}]
        if set(edits) != {0} or not edits[0].strip():
            raise OfficeEditError("Enter some text before sharing a note.")
        return edits[0].encode("utf-8")
    if extension not in OFFICE_MAIN_PARTS:
        raise OfficeEditError("Choose a Word, Excel, or PowerPoint file.")
    validate_office_package(extension, content)
    source = BytesIO(content)

    if extension == ".docx":
        document = Document(source)
        fields = [(f"Paragraph {i}", p, "text") for i, p in enumerate(document.paragraphs, 1)]
    elif extension == ".pptx":
        document = Presentation(source)
        fields = [
            (f"Slide {i} · Text {shape_index}.{paragraph_index}", paragraph, "text")
            for i, slide in enumerate(document.slides, 1)
            for shape_index, shape in enumerate(slide.shapes, 1)
            if shape.has_text_frame
            for paragraph_index, paragraph in enumerate(shape.text_frame.paragraphs, 1)
        ]
    else:
        try:
            document = load_workbook(source, rich_text=True)
        except (InvalidFileException, KeyError, OSError, ValueError) as error:
            raise OfficeEditError("This workbook could not be opened. Re-save it as an unprotected .xlsx file and upload it again.") from error
        fields = [(f"{cell.parent.title} · {cell.coordinate}", cell, "value")
                  for cell in islice(worksheet_cells(document), MAX_FIELDS)]

    if not 0 < len(fields) <= MAX_FIELDS:
        raise OfficeEditError("The file needs between 1 and 500 editable fields.")
    if edits is None:
        return [
            {
                "label": label,
                **({"format": read_style(obj, extension == ".docx")} if extension in (".docx", ".xlsx") else {}),
                "value": "" if getattr(obj, attr) is None else str(getattr(obj, attr)),
                **({"word": word_paragraph_data(obj)} if extension == ".docx" else {}),
                **({"excel": excel_cell_data(obj)} if extension == ".xlsx" else {}),
            }
            for label, obj, attr in fields
        ]

    for index in edits.keys() | formats.keys():
        if isinstance(index, str):
            if extension != ".xlsx":
                raise OfficeEditError("Spreadsheet addresses require an Excel workbook.")
            sheet_number, address = index.split("!")
            if int(sheet_number) >= len(document.worksheets):
                raise OfficeEditError("This worksheet is unavailable.")
            cell = document.worksheets[int(sheet_number)][address]
            if cell.column > 16384 or cell.value is not None or cell.__class__.__name__ == "MergedCell":
                raise OfficeEditError(f"{address} is merged or outside the loaded data. No changes were saved.")
            if index in edits:
                edit_excel_cell(cell, edits[index])
            if index in formats:
                apply_style(cell, False, formats[index])
            continue
        if not 0 <= index < len(fields):
            raise OfficeEditError("An edited field is unavailable.")
        _, obj, attr = fields[index]
        if index in formats:
            apply_style(obj, extension == ".docx", formats[index])
        if index not in edits:
            continue
        value = edits[index]
        current = getattr(obj, attr)
        if value == ("" if current is None else str(current)):
            continue
        if extension == ".docx":
            edit_word_paragraph(obj, value)
        elif extension == ".xlsx":
            edit_excel_cell(obj, value)
        else:
            setattr(obj, attr, value)
    result = BytesIO()
    document.save(result)
    return result.getvalue()
