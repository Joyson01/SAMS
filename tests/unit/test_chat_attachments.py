from io import BytesIO

import pytest
from fastapi import HTTPException, UploadFile
from openpyxl import Workbook

from backend.app.services.chat_attachments import read_attachment


@pytest.mark.asyncio
@pytest.mark.parametrize("filename", ["notes.xlsx", "notes.docx", "notes.pptx", "notes.pdf"])
async def test_rejects_plain_text_with_a_document_extension(filename):
    with pytest.raises(HTTPException) as error:
        await read_attachment(UploadFile(file=BytesIO(b"synthetic plain text"), filename=filename))
    assert error.value.status_code == 422


@pytest.mark.asyncio
async def test_requires_office_package_to_match_the_filename():
    package = BytesIO()
    workbook = Workbook()
    workbook.active["A1"] = "Synthetic note"
    workbook.save(package)
    workbook.close()

    content = package.getvalue()
    assert await read_attachment(UploadFile(file=BytesIO(content), filename="notes.xlsx")) == ("notes.xlsx", content)
    with pytest.raises(HTTPException) as error:
        await read_attachment(UploadFile(file=BytesIO(content), filename="notes.docx"))
    assert error.value.status_code == 422
