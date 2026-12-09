"""Correlated request diagnostics. Callers supply operational metadata only."""

from contextlib import asynccontextmanager
from contextvars import ContextVar
import json
import logging
from logging.handlers import RotatingFileHandler
import re
from time import gmtime, monotonic
from uuid import uuid4

from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import Settings

logger = logging.getLogger("app.request_trace")
request_id: ContextVar[str | None] = ContextVar("request_id", default=None)

_WORKFLOWS = (
    (re.compile(r"/memory/search"), "document_search"),
    (re.compile(r"/workspaces/[^/]+/memory/ask/(provider|search|preview|generate)"), "ask_memory"),
    (re.compile(r"/sources/[^/]+/analysis(?:/findings/[^/]+(?:/approve)?)?"), "document_analysis"),
    (re.compile(r"/sources/(?:upload|note)"), "document_intake"),
    (re.compile(r"/workspaces/[^/]+/decisions/[^/]+/reviews/[^/]+/assistance/(preview|generate)"), "decision_comparison"),
)


class TraceFormatter(logging.Formatter):
    converter = gmtime

    def format(self, record: logging.LogRecord) -> str:
        return json.dumps({
            "timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%SZ"),
            "level": record.levelname,
            **record.trace_fields,
        }, ensure_ascii=True)


def trace(event: str, *, warning: bool = False, **fields: object) -> None:
    logger.log(logging.WARNING if warning else logging.INFO, event, extra={
        "trace_fields": {"event": event, "request_id": request_id.get(), **fields},
    })


def trace_lifespan(settings: Settings):
    @asynccontextmanager
    async def lifespan(_application):
        if settings.app_env == "test":
            yield
            return
        path = settings.trace_log_file
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            handler = RotatingFileHandler(path, maxBytes=5 * 1024 * 1024, backupCount=3, encoding="utf-8")
        except OSError as exc:
            logging.getLogger("uvicorn.error").warning("Could not open request trace file (%s).", type(exc).__name__)
            yield
            return
        handler.setFormatter(TraceFormatter())
        previous_level, previous_propagate = logger.level, logger.propagate
        logger.setLevel(logging.INFO)
        logger.addHandler(handler)
        logger.propagate = False
        try:
            yield
        finally:
            logger.removeHandler(handler)
            handler.close()
            logger.setLevel(previous_level)
            logger.propagate = previous_propagate

    return lifespan


class RequestTraceMiddleware:
    def __init__(self, app: ASGIApp, api_prefix: str) -> None:
        self.app = app
        self.api_prefix = api_prefix

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith(self.api_prefix + "/"):
            await self.app(scope, receive, send)
            return
        path = scope["path"][len(self.api_prefix):].rstrip("/")
        workflow = next((name for pattern, name in _WORKFLOWS if pattern.fullmatch(path)), None)
        if workflow is None:
            await self.app(scope, receive, send)
            return

        identifier = uuid4().hex
        scope.setdefault("state", {})["trace_id"] = identifier
        token = request_id.set(identifier)
        started = monotonic()
        status = 500
        method = scope["method"]

        async def send_traced(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = identifier
                headers.setdefault("Cache-Control", "no-store")
            await send(message)

        trace("request_started", workflow=workflow, method=method)
        try:
            await self.app(scope, receive, send_traced)
        except Exception as exc:
            sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
            trace("request_exception", warning=True, workflow=workflow, error_type=type(exc).__name__, sqlstate=sqlstate)
            raise
        finally:
            route = getattr(scope.get("route"), "path", None)
            trace("request_finished", warning=status >= 400, workflow=workflow, method=method, route=route,
                  status=status, elapsed_ms=round((monotonic() - started) * 1000))
            request_id.reset(token)


def trace_response_headers(request: Request) -> dict[str, str]:
    identifier = getattr(request.state, "trace_id", None)
    return {"X-Request-ID": identifier, "Cache-Control": "no-store"} if identifier else {}
