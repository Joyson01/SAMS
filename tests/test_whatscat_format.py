from io import BytesIO

import pytest
from docx import Document
from openpyxl import Workbook

from backend.app.services.chat_office import office_fields, OfficeEditError


@pytest.mark.parametrize("word", [True, False])
def test_style_roundtrip(word):
    file = Document() if word else Workbook()
    if word:
        file.add_paragraph("Notes")
    else:
        file.active["A1"] = "Notes"
        file.active["B1"] = "=1+2"
    original = BytesIO()
    file.save(original)
    name = "notes.docx" if word else "notes.xlsx"
    style = dict(bold=True, italic=True, underline=True, size=16, family="Arial", color="#117755", align="center")
    edited = office_fields(name, original.getvalue(), {}, {0: style})
    fields = office_fields(name, edited)
    assert fields[0]["format"] == style
    assert fields[0]["value"] == "Notes"
    if not word:
        assert fields[1]["value"] == "=1+2"
        with pytest.raises(OfficeEditError):
            office_fields(name, edited, {}, {1: style})
