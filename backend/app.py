"""FastAPI application: JSON API under /api and the built interface at /."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
import sqlite3

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Receive, Scope, Send

from backend import __version__
from backend.domain.ai_connector import CONNECTOR_PATHS, TOKEN_HEADER, token_matches as connector_token_matches
from backend.domain.ai_proposals import ProposalConflict, ProposalNotFound
from backend.domain.assistant import AssistantError, AssistantService, Provider
from backend.domain.assistant_actions import ActionConflict
from backend.domain.assistant_cards import CardStore
from backend.platform.bcourses import BCoursesUnavailable
from backend.platform import google as google_platform
from backend.platform.gmail import GmailReader, MailAuth
from backend.platform.google import GoogleAuth, GoogleCalendarClient, GoogleTasksClient, GoogleUnavailable
from backend.domain.google_tasks import GoogleSyncService
from backend.platform.ollama import OllamaProvider
from backend.domain.corrections import CorrectionConflict
from backend.domain.errors import AnswerNotFound, InvalidInput, PayloadTooLarge, RevisionConflict
from backend.domain.extension_pairing import EXTENSION_PATHS, MAX_REQUEST_BYTES, PAIRING_PATH, token_matches
from backend.domain.job_draft import DraftError
from backend.domain.planning import PlacementConflict, PlacementOrderConflict, WeekConflict
from backend.domain.academic import academic_needs
from backend.domain.dayplan import DayPlanService
from backend.domain.intake import busy_windows
from backend.domain.mail import MAILBOXES, MailService
from backend.domain.projects import ProjectConflict
from backend.domain.rewards import RewardConfig, ShopConflict, ShopService
from backend.domain.streaks import StreakDataError
from backend.domain.study import StudyConflict, StudyNotFound, StudyService
from backend.domain.timer import Clock, TimerConflict, TimerService
from backend.routes import academic, ai, assistant, bcourses, chain, connections, corrections, dayplan, extension, forest, google, ideas, inbox, intake, mail, notifications, planning, profile, projects, shop, statistics, streaks, study, tasks, timer, weeks
from backend.storage.db import Database, StorageError

LOCAL_HOSTNAMES = frozenset({"127.0.0.1", "localhost", "[::1]"})
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# A full page of 100 items is about 13 MB when every character is JSON-escaped.
MAX_SOURCE_BYTES = 16 * 1024 * 1024
PRIVATE_PATHS = {"/api/study/": "Study", "/api/inbox/": "Inbox", "/api/intake/": "Source", "/api/academic/": "Course", "/api/dayplan/": "Plan", "/api/mail/": "Email", "/api/ai/": "AI"}

NOT_BUILT_PAGE = """<!doctype html><title>BearPlans</title>
<p>The BearPlans interface has not been built. Start the app with <code>python3 launch.py</code>,
or run <code>npm run build</code> in <code>frontend/</code>.</p>"""


def _hostname(host_header: str) -> str:
    host = host_header.strip().lower()
    if host.startswith("["):
        return host[: host.find("]") + 1]
    return host.split(":", 1)[0]


def _request_path(scope: Scope) -> str:
    path = scope.get("path", "")
    if len(path) > 1 and path.endswith("/"):
        return path.rstrip("/")
    return path


def _cross_origin(headers: dict[str, str], host: str) -> bool:
    origin = headers.get("origin")
    cross_site = headers.get("sec-fetch-site") == "cross-site"
    return cross_site or (origin is not None and origin.lower() != f"http://{host.lower()}")


def _body_too_large(headers: dict[str, str], limit: int = MAX_REQUEST_BYTES) -> bool:
    raw = headers.get("content-length", "")
    return bool(raw) and raw.isdigit() and int(raw) > limit


class LocalOnlyMiddleware:
    """Reject requests that did not come from this machine's own BearPlans page.

    - Host must be a loopback name, which blocks DNS-rebinding pages.
    - Mutating requests that carry an Origin must come from the same origin they
      address, so an unrelated website (or another local web app) cannot call them.
    - The extension read/draft routes accept a chrome-extension origin, or no
      Origin header, and always require the pairing token. Any other Origin is
      rejected. Pairing itself stays on the BearPlans page.
    - The ChatGPT and Claude connector has its own token for its two routes. It is
      not a web page, so any browser header there is rejected, and a request that
      carries its token anywhere else is rejected too.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
        host = headers.get("host", "")
        if _hostname(host) not in LOCAL_HOSTNAMES:
            await _reject(scope, receive, send, 400, "invalid_host", "Requests must address this computer.")
            return
        path = _request_path(scope)
        if path in CONNECTOR_PATHS:
            await self._connector(scope, receive, send, headers)
            return
        if TOKEN_HEADER.lower() in headers:
            await _reject(scope, receive, send, 403, "connector_not_allowed", "Only you can do this, in BearPlans.")
            return
        if path in EXTENSION_PATHS:
            await self._extension(scope, receive, send, headers)
            return
        if path == PAIRING_PATH:
            # Every method, including GET: an extension or another site cannot see the token.
            if _cross_origin(headers, host):
                await _reject(scope, receive, send, 403, "cross_origin", "Cross-origin changes are not allowed.")
                return
            if scope["method"] not in SAFE_METHODS and _body_too_large(headers):
                await _reject(scope, receive, send, 413, "payload_too_large", "That request is too large.")
                return
            await self.app(scope, receive, send)
            return
        # A browser GET from a different localhost port may omit Origin. Its
        # Fetch Metadata still says same-site rather than same-origin.
        kind = next((name for prefix, name in PRIVATE_PATHS.items() if path.startswith(prefix)), None)
        if kind and (
            _cross_origin(headers, host) or headers.get("sec-fetch-site") == "same-site"
        ):
            await _reject(scope, receive, send, 403, "cross_origin", f"{kind} data stays in this app.")
            return
        if scope["method"] not in SAFE_METHODS:
            if _cross_origin(headers, host):
                await _reject(scope, receive, send, 403, "cross_origin", "Cross-origin changes are not allowed.")
                return
            if _sized_path(path) and _body_too_large(headers, _body_limit(path)):
                await _reject(scope, receive, send, 413, "payload_too_large", "That request is too large.")
                return
        await self.app(scope, receive, send)

    async def _connector(self, scope: Scope, receive: Receive, send: Send, headers: dict[str, str]) -> None:
        if "origin" in headers or "sec-fetch-site" in headers:
            await _reject(scope, receive, send, 403, "cross_origin", "Web pages cannot use the connector.")
            return
        if not connector_token_matches(headers.get(TOKEN_HEADER.lower(), "").strip()):
            await _reject(scope, receive, send, 401, "connector_disconnected", "Connect again in BearPlans Settings, then try again.")
            return
        if scope["method"] not in SAFE_METHODS and _body_too_large(headers):
            await _reject(scope, receive, send, 413, "payload_too_large", "That list is too large.")
            return
        await self.app(scope, receive, send)

    async def _extension(self, scope: Scope, receive: Receive, send: Send, headers: dict[str, str]) -> None:
        # Chromium may omit Origin on a service-worker fetch to loopback.
        # A blank Origin is treated as missing. Any other non-extension Origin,
        # including the BearPlans page itself, is rejected before the token check.
        origin = (headers.get("origin") or "").strip()
        if origin and not origin.lower().startswith("chrome-extension://"):
            await _reject(scope, receive, send, 403, "cross_origin", "Cross-origin changes are not allowed.")
            return
        if not token_matches(headers.get("x-bearplans-token", "").strip()):
            await _reject(
                scope, receive, send, 401, "extension_unpaired",
                "This extension is not paired. Pair it from BearPlans, then try again.",
            )
            return
        if scope["method"] not in SAFE_METHODS and _body_too_large(headers):
            await _reject(scope, receive, send, 413, "payload_too_large", "That request is too large.")
            return
        await self.app(scope, receive, send)


def _sized_path(path: str) -> bool:
    is_project_ideas = path.startswith("/api/projects/") and path.endswith("/ideas")
    return is_project_ideas or path in {"/api/profile", "/api/answers"} or path.startswith(
        ("/api/answers/", "/api/ideas/", *PRIVATE_PATHS))


def _body_limit(path: str) -> int:
    is_page = (path.startswith("/api/intake/accounts/") and path.endswith("/pages")) or (
        path.startswith("/api/academic/courses/") and path.endswith("/sources"))
    return MAX_SOURCE_BYTES if is_page else MAX_REQUEST_BYTES


async def _reject(scope: Scope, receive: Receive, send: Send, status: int, code: str, message: str) -> None:
    response = JSONResponse({"error": {"code": code, "message": message}}, status_code=status)
    await response(scope, receive, send)


def create_app(
    db: Database, static_dir: Path | None = None, *, timer_clock: Clock | None = None,
    reward_config: RewardConfig | None = None,
    assistant_provider: Provider | None = None,
    bcourses_client: object | None = None,
    google_auth: GoogleAuth | None = None,
    google_tasks_client: object | None = None,
    google_calendar_client: object | None = None,
) -> FastAPI:
    config = RewardConfig.from_environment() if reward_config is None else reward_config
    countdown = TimerService(db, timer_clock, reward_config=config)
    auth = google_auth or GoogleAuth()
    def calendar_factory() -> object | None:
        if google_calendar_client is not None:
            return google_calendar_client
        if google_tasks_client is None and auth.connected():
            return GoogleCalendarClient(auth)
        return None

    google_sync = GoogleSyncService(
        db, lambda: google_tasks_client or GoogleTasksClient(auth), GoogleUnavailable,
        lambda: google_tasks_client is not None or auth.connected(),
        calendar_factory, auth.remember_account)

    model_provider = assistant_provider or OllamaProvider()
    morning_mail = MailService(
        db, {name: MailAuth(name) for name in MAILBOXES}, GmailReader, model_provider, GoogleUnavailable,
        lambda token: google_platform.revoke_token(token))

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        countdown.start_monitor()
        google_sync.start()
        morning_mail.start()
        try:
            yield
        finally:
            morning_mail.stop()
            google_sync.stop()
            countdown.stop_monitor()

    app = FastAPI(
        title="BearPlans",
        version=__version__,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.db = db
    app.state.timer = countdown
    app.state.shop = ShopService(db, config)
    app.state.study = StudyService(db)
    app.state.dayplan = DayPlanService(db, busy_windows, academic_needs)
    app.state.assistant_cards = CardStore()
    app.state.assistant = AssistantService(db, model_provider, countdown, cards=app.state.assistant_cards, dayplan=app.state.dayplan,
                                           google_connected=lambda: auth.connected())  # Asked again for every plan.
    app.state.bcourses_client = bcourses_client  # None: the real client, token from the secrets file
    app.state.bcourses_token_checker = None  # None: check a pasted token with one read-only bCourses request
    app.state.google_auth = auth
    app.state.mail = morning_mail
    app.state.google_sync = google_sync
    app.state.google_calendar_factory = calendar_factory
    app.add_middleware(LocalOnlyMiddleware)

    @app.middleware("http")
    async def sync_google_after_changes(request: Request, call_next):
        # Saved changes may affect Google Tasks; sync shortly after (debounced).
        # Chat is POST for its prompt, but only reads or prepares a proposal.
        # It must not wake external sync before explicit Apply (or Undo).
        response = await call_next(request)
        path = request.url.path
        if path.startswith(("/api/study/", "/api/intake/", "/api/academic/", "/api/mail/")):
            response.headers["Cache-Control"] = "no-store"
            return response
        if path.startswith("/api/inbox/"):
            response.headers["Cache-Control"] = "no-store"
            # Only a decision can add a task; the other Inbox saves never affect Google.
            if not _request_path(request.scope).endswith("/decide"):
                return response
        if path.startswith("/api/ai/"):
            response.headers["Cache-Control"] = "no-store"
            # Only the user's Add and Undo change projects and tasks.
            if not _request_path(request.scope).endswith(("/add", "/undo")):
                return response
        if path.startswith("/api/dayplan/"):
            response.headers["Cache-Control"] = "no-store"
            # Apply and Reverse move planned dates; previews, preferences and blocks stay local.
            if _request_path(request.scope) not in {"/api/dayplan/apply", "/api/dayplan/reverse"}:
                return response
        if (request.method not in SAFE_METHODS and response.status_code < 400
                and path.startswith("/api/") and not path.startswith("/api/google")
                and not path.startswith("/api/extension") and not path.startswith("/api/answers")
                and path != "/api/profile"
                and _request_path(request.scope) != "/api/assistant/chat"):
            google_sync.nudge()
        return response

    @app.exception_handler(AssistantError)
    async def assistant_error(_: Request, exc: AssistantError) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    @app.exception_handler(ActionConflict)
    async def action_conflict(_: Request, exc: ActionConflict) -> JSONResponse:
        return JSONResponse({"error": {"code": "assistant_action_conflict", "field": exc.field, "message": exc.message}}, status_code=409)

    @app.exception_handler(ProjectConflict)
    async def project_conflict(_: Request, exc: ProjectConflict) -> JSONResponse:
        return JSONResponse({"error": {"code": "project_conflict", "field": exc.field, "message": exc.message}}, status_code=409)

    @app.exception_handler(ProposalConflict)
    async def proposal_conflict(_: Request, exc: ProposalConflict) -> JSONResponse:
        return JSONResponse({"error": {"code": "proposal_conflict", "field": exc.field, "message": exc.message}}, status_code=409)

    @app.exception_handler(ProposalNotFound)
    async def proposal_not_found(_: Request, exc: ProposalNotFound) -> JSONResponse:
        return JSONResponse({"error": {"code": "not_found", "message": exc.message}}, status_code=404)

    @app.exception_handler(BCoursesUnavailable)
    async def bcourses_unavailable(_: Request, exc: BCoursesUnavailable) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=502)

    @app.exception_handler(GoogleUnavailable)
    async def google_unavailable(_: Request, exc: GoogleUnavailable) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=502)

    @app.exception_handler(CorrectionConflict)
    async def correction_conflict(_: Request, exc: CorrectionConflict) -> JSONResponse:
        return JSONResponse({"error": {"code": "correction_conflict", "field": exc.field, "message": exc.message}}, status_code=409)

    @app.exception_handler(ShopConflict)
    async def shop_conflict(_: Request, exc: ShopConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "shop_conflict", "field": exc.field, "message": exc.message}},
            status_code=409,
        )

    @app.exception_handler(TimerConflict)
    async def timer_conflict(_: Request, exc: TimerConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "timer_conflict", "field": exc.field, "message": exc.message}},
            status_code=409,
        )

    @app.exception_handler(WeekConflict)
    async def week_conflict(_: Request, exc: WeekConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "week_conflict", "field": exc.field, "message": exc.message}},
            status_code=409,
        )

    @app.exception_handler(PlacementConflict)
    async def placement_conflict(_: Request, exc: PlacementConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "placement_conflict", "field": exc.field, "message": exc.message}},
            status_code=409,
        )

    @app.exception_handler(PlacementOrderConflict)
    async def placement_order_conflict(_: Request, exc: PlacementOrderConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "placement_order_conflict", "field": exc.field, "message": exc.message}},
            status_code=409,
        )

    @app.exception_handler(StudyConflict)
    async def study_conflict(_: Request, exc: StudyConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "study_conflict", "field": exc.field, "message": exc.message}},
            status_code=409,
        )

    @app.exception_handler(StudyNotFound)
    async def study_not_found(_: Request, exc: StudyNotFound) -> JSONResponse:
        return JSONResponse({"error": {"code": "not_found", "message": str(exc)}}, status_code=404)

    @app.exception_handler(StreakDataError)
    async def streak_data_error(_: Request, exc: StreakDataError) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "streak_data_invalid", "message": str(exc)}}, status_code=503,
        )

    @app.exception_handler(sqlite3.Error)
    @app.exception_handler(StorageError)
    async def storage_error(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            {"error": {
                "code": "storage_unavailable",
                "message": "BearPlans could not access its saved data. Check disk space and "
                "folder permissions, close other database tools, then try again.",
            }},
            status_code=503,
        )

    @app.exception_handler(DraftError)
    async def draft_error(_: Request, exc: DraftError) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    @app.exception_handler(PayloadTooLarge)
    async def payload_too_large(_: Request, exc: PayloadTooLarge) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "payload_too_large", "field": exc.field, "message": exc.message}},
            status_code=413,
        )

    @app.exception_handler(RevisionConflict)
    async def revision_conflict(_: Request, exc: RevisionConflict) -> JSONResponse:
        return JSONResponse(
            {"error": {
                "code": "revision_conflict",
                "field": exc.field,
                "message": exc.message,
                "revision": exc.profile.revision,
                "profile": exc.profile.model_dump(),
            }},
            status_code=409,
        )

    @app.exception_handler(AnswerNotFound)
    async def answer_not_found(_: Request, exc: AnswerNotFound) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=404)

    @app.exception_handler(InvalidInput)
    async def invalid_input(_: Request, exc: InvalidInput) -> JSONResponse:
        return JSONResponse(
            {"error": {"code": "invalid_input", "field": exc.field, "message": exc.message}},
            status_code=422,
        )

    @app.exception_handler(RequestValidationError)
    async def malformed_request(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        location = [str(part) for part in first.get("loc", ()) if part != "body"]
        error = {"code": "invalid_input", "message": "The request was not in the expected format."}
        if location:
            error["field"] = ".".join(location)
            field = location[-1].replace("_", " ").capitalize()
            message = first.get("msg", "Check this value.")
            error["message"] = f"{field}: {message}"
        return JSONResponse({"error": error}, status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = "not_found" if exc.status_code == 404 else "http_error"
        return JSONResponse(
            {"error": {"code": code, "message": str(exc.detail)}},
            status_code=exc.status_code,
            headers=exc.headers,
        )

    app.include_router(projects.router)
    app.include_router(planning.router)
    app.include_router(weeks.router)
    app.include_router(tasks.router)
    app.include_router(timer.router)
    app.include_router(forest.router)
    app.include_router(shop.router)
    app.include_router(streaks.router)
    app.include_router(chain.router)
    app.include_router(study.router)
    app.include_router(inbox.router)
    app.include_router(mail.router)
    app.include_router(notifications.router)
    app.include_router(ideas.router)
    app.include_router(academic.router)
    app.include_router(dayplan.router)
    app.include_router(intake.router)
    app.include_router(statistics.router)
    app.include_router(corrections.router)
    app.include_router(assistant.router)
    app.include_router(ai.router)
    app.include_router(bcourses.router)
    app.include_router(google.router)
    app.include_router(connections.router)
    app.include_router(profile.router)
    app.include_router(extension.router)

    if static_dir is not None and (static_dir / "index.html").is_file():
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="interface")
    else:

        @app.get("/", include_in_schema=False)
        def interface_not_built() -> HTMLResponse:
            return HTMLResponse(NOT_BUILT_PAGE, status_code=503)

    return app
