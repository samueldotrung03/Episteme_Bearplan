from datetime import date, datetime

from fastapi import APIRouter, Query, Request

from backend.domain.errors import InvalidInput
from backend.domain.statistics import StatisticsView, get_statistics

router = APIRouter(prefix="/api/statistics")


@router.get("")
def statistics(
    request: Request,
    start: date | None = None,
    end: date | None = None,
    project_id: list[str] = Query(default=[]),
) -> StatisticsView:
    if (start is None) != (end is None):
        raise InvalidInput("start", "Provide both a start date and an end date, or neither.")
    if start is not None and end is not None and start > end:
        raise InvalidInput("end", "The end date is before the start date.")
    chosen = frozenset(item for item in project_id if item)
    view = request.app.state.timer.get()
    return get_statistics(
        request.app.state.db,
        now=datetime.fromisoformat(view.server_now.replace("Z", "+00:00")),
        start=start,
        end=end,
        project_ids=chosen or None,
    )
