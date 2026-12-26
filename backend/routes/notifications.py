"""Local API for Mac notifications. The rules live in backend/domain/notifications.py."""

from typing import Annotated

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from backend.domain.notifications import (
    DueReminders, Notification, NotificationConflict, NotificationPreferences, collect, get_preferences, set_preferences,
)


class NotificationsRoute(APIRoute):
    """A change made from old preferences is a 409, not the 422 of other rejected input."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            try:
                return await handler(request)
            except NotificationConflict as exc:
                return JSONResponse(
                    {"error": {"code": "notifications_conflict", "field": exc.field, "message": exc.message}}, status_code=409)

        return handle


router = APIRouter(prefix="/api/notifications", route_class=NotificationsRoute)


class PreferencesBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Either may be left out, but neither may be null: the None defaults are never validated.
    morning_summary: StrictBool = None
    due_reminders: DueReminders = None
    revision: Annotated[int, Field(strict=True, ge=1)]


class CollectedNotifications(BaseModel):
    notifications: list[Notification]


@router.get("/preferences")
def read_preferences(request: Request) -> NotificationPreferences:
    return get_preferences(request.app.state.db)


@router.put("/preferences")
def save_preferences(body: PreferencesBody, request: Request) -> NotificationPreferences:
    return set_preferences(request.app.state.db, **body.model_dump(exclude_unset=True))


@router.post("/collect")
def collect_notifications(request: Request) -> CollectedNotifications:
    return CollectedNotifications(notifications=collect(request.app.state.db))
