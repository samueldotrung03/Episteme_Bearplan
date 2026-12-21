from datetime import datetime

from fastapi import APIRouter, Request

from backend.domain.chain import ChainView, get_chain

router = APIRouter(prefix="/api/chain")


@router.get("")
def get_daily_chain(request: Request) -> ChainView:
    # Use the same service clock as Today and /api/streaks, so tests stay deterministic.
    view = request.app.state.timer.get()
    return get_chain(request.app.state.db, now=datetime.fromisoformat(view.server_now.replace("Z", "+00:00")))
