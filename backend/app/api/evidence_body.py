"""Bound body reads for intake before multipart decoding or JSON buffering."""

from anyio import fail_after
from starlette.formparsers import MultiPartException
from starlette.requests import Request

from app.services.evidence_formats import IntakeError

LIMIT_DETAIL = "The evidence request exceeds the allowed size."
TRANSFER_DETAIL = "The transfer was interrupted. Check your connection and try again."


class BodyTooLarge(MultiPartException):
    def __init__(self) -> None:
        super().__init__(LIMIT_DETAIL)


def bounded_request(request: Request, limit: int) -> Request:
    declared = request.headers.get("content-length")
    if declared and declared.isascii() and declared.isdecimal() and (len(declared) > 12 or int(declared) > limit):
        raise IntakeError("request_size", LIMIT_DETAIL, 413)

    total = 0

    async def receive():
        nonlocal total
        try:
            with fail_after(30):
                message = await request.receive()
        except TimeoutError as exc:
            raise MultiPartException(TRANSFER_DETAIL) from exc
        if message["type"] == "http.disconnect":
            raise MultiPartException(TRANSFER_DETAIL)
        total += len(message.get("body", b""))
        if total > limit:
            raise BodyTooLarge()
        return message

    return Request(request.scope, receive)


def body_size_error() -> IntakeError:
    return IntakeError("request_size", LIMIT_DETAIL, 413)
