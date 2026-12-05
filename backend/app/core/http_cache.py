"""Revalidate authenticated reference data without serving stale access scopes."""
from hashlib import sha256

from fastapi import Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse


def revalidate_reference_data(request: Request, items) -> Response:
    response = JSONResponse(jsonable_encoder(items))
    etag = f'"{sha256(response.body).hexdigest()}"'
    headers = {"ETag": f"W/{etag}", "Cache-Control": "private, no-cache", "Vary": "Authorization"}
    validators = request.headers.get("if-none-match", "").split(",")
    if any(tag.strip().removeprefix("W/") in {etag, "*"} for tag in validators):
        return Response(status_code=304, headers=headers)
    response.headers.update(headers)
    return response
