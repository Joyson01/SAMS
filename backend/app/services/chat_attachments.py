"""Shared validation and delivery for WhatsCat attachments."""
from urllib.parse import quote

from fastapi import HTTPException, Response, UploadFile
from starlette.concurrency import run_in_threadpool

from backend.app.services.chat_office import OfficeEditError, office_fields

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024


async def read_attachment(file: UploadFile) -> tuple[str, bytes]:
    content = await file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(413, "Choose a file of 10 MB or less.")
    if not content:
        raise HTTPException(422, "Choose a file that is not empty.")
    filename = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    filename = "".join(character for character in filename if character.isprintable()).strip()[:255] or "attachment"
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
