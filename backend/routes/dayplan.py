"""Local API for rule-based day plans. The rules live in backend/domain/dayplan.py."""

from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

from backend.domain.dayplan import DAY_MINUTES, DEFAULT_END, MAX_BUDGET, MAX_TASKS, DayPlanConflict, DayPlanService
from backend.domain.planning import PlacementConflict, WeekConflict


class DayPlanRoute(APIRoute):
    """Every conflict from this router is one 409 shape, including shared planning rules."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            try:
                return await handler(request)
            except (DayPlanConflict, PlacementConflict, WeekConflict) as exc:
                return JSONResponse({"error": {"code": "dayplan_conflict", "field": exc.field, "message": exc.message}}, status_code=409)

        return handle


router = APIRouter(prefix="/api/dayplan", route_class=DayPlanRoute)
ID = Annotated[StrictStr, Field(min_length=1, max_length=64)]
Day = Annotated[StrictStr, Field(min_length=10, max_length=10)]
Minute = Annotated[int, Field(strict=True, ge=0, le=DAY_MINUTES)]
Step = Annotated[int, Field(strict=True, ge=1, le=DAY_MINUTES)]
Budget = Annotated[int, Field(strict=True, ge=0, le=MAX_BUDGET)]
Revision = Annotated[int, Field(strict=True, ge=1)]
OperationID = Annotated[StrictStr, Field(min_length=36, max_length=36)]
Token = Annotated[StrictStr, Field(min_length=64, max_length=64)]
Span = Annotated[list[Minute], Field(min_length=2, max_length=2)]


class PreferencesBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_revision: Revision
    budgets: Annotated[dict[ID, Budget], Field(max_length=200)]
    parked: Annotated[list[ID], Field(max_length=500)]
    snoozed: Annotated[dict[ID, Day], Field(max_length=500)]
    protected: Annotated[dict[Day, Annotated[list[Span], Field(max_length=24)]], Field(max_length=366)]
    semester_mode: StrictBool
    quiet_mode: StrictBool


class PlanBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: Day | None = None
    start_minute: Minute | None = None  # Left out: 09:00, or now if that is later today.
    end_minute: Minute = DEFAULT_END
    cutoff_day: Day | None = None  # Today, and now rounded up: the server fills both in.
    cutoff_minute: Minute | None = None
    task_ids: Annotated[list[ID], Field(max_length=MAX_TASKS)] | None = None
    moves: Annotated[dict[ID, ID], Field(max_length=MAX_TASKS)] = {}
    step_minutes: Annotated[dict[ID, Step], Field(max_length=MAX_TASKS)] = {}
    override_budgets: StrictBool = False


class ReviewedPlan(PlanBody):
    day: Day


class ApplyBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: OperationID
    preview_token: Token
    plan: ReviewedPlan


class ReverseBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: OperationID
    original_operation_id: OperationID


class BlockBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_revision: Revision
    locked: StrictBool | None = None
    start_minute: Minute | None = None
    end_minute: Minute | None = None


def _dayplan(request: Request) -> DayPlanService:
    return request.app.state.dayplan


@router.get("/preferences")
def get_preferences(request: Request) -> dict:
    return _dayplan(request).preferences()


@router.put("/preferences")
def save_preferences(body: PreferencesBody, request: Request) -> dict:
    return _dayplan(request).save_preferences(body.expected_revision, body.model_dump(exclude={"expected_revision"}))


@router.post("/preview")
def preview(body: PlanBody, request: Request) -> dict:
    return _dayplan(request).preview(body.model_dump())


@router.post("/apply")
def apply(body: ApplyBody, request: Request) -> dict:
    return _dayplan(request).apply(**body.model_dump())


@router.post("/reverse")
def reverse(body: ReverseBody, request: Request) -> dict:
    return _dayplan(request).reverse(**body.model_dump())


@router.get("/blocks")
def blocks(request: Request, day: str | None = None) -> dict:
    return _dayplan(request).blocks(day)


@router.patch("/blocks/{placement_id}")
def edit_block(placement_id: str, body: BlockBody, request: Request) -> dict:
    return _dayplan(request).edit_block(placement_id, **body.model_dump())


@router.get("/weeks/{week}")
def weekly_facts(week: str, request: Request) -> dict:
    return _dayplan(request).weekly_facts(week)


@router.post("/weeks/{week}/baseline")
def save_baseline(week: str, request: Request) -> dict:
    return _dayplan(request).save_baseline(week)


@router.get("/compare")
def compare(
    request: Request, first: str, second: str, project_id: str | None = None,
    proposed_minutes: Annotated[int | None, Query(ge=0, le=MAX_BUDGET)] = None,
) -> dict:
    return _dayplan(request).compare(first, second, project_id, proposed_minutes)
