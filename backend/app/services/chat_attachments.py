"""Shared validation and delivery for WhatsCat attachments."""
from pathlib import PurePath
from urllib.parse import quote

from fastapi import HTTPException, Response, UploadFile
from starlette.concurrency import run_in_threadpool

from backend.app.core.config import settings
from backend.app.services.chat_office import OFFICE_MAIN_PARTS, OfficeEditError, office_fields, validate_office_package

MAX_ATTACHMENT_MB = settings.CHAT_ATTACHMENT_MAX_MB
MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024


async def read_attachment(file: UploadFile) -> tuple[str, bytes]:
    content = await file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(413, f"Choose a file of {MAX_ATTACHMENT_MB} MB or less.")
    if not content:
        raise HTTPException(422, "Choose a file that is not empty.")
    filename = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    filename = "".join(character for character in filename if character.isprintable()).strip()[:255] or "attachment"
    extension = PurePath(filename).suffix.lower()
    if extension in OFFICE_MAIN_PARTS:
        try:
            await run_in_threadpool(validate_office_package, extension, content)
        except OfficeEditError as error:
            raise HTTPException(422, str(error)) from error
    if extension == ".pdf" and (not content.startswith(b"%PDF-") or b"%%EOF" not in content[-1024:]):
        raise HTTPException(422, "This is not a readable PDF. Export it as a PDF and upload it again.")
    return filename, content


def attachment_response(attachment):
    return Response(attachment.content, media_type="application/octet-stream", headers={
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(attachment.filename, safe=""),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })


async def process_office(attachment, edits=None, formats=None):
    try:
        return await run_in_threadpool(office_fields, attachment.filename, attachment.content, edits, formats)
    except OfficeEditError as error:
        raise HTTPException(422, str(error)) from error
    except Exception as error:
        raise HTTPException(422, "This Office file could not be processed. Re-save it in Office and upload the new file.") from error
