"""Same-origin, local API for manually authored cards and scheduled review."""

from typing import Annotated

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

from backend.domain.study import (
    BACK_LIMIT, FRONT_LIMIT, CardAnswer, CardList, DueQueue, ReviewRating, ReviewResult, StudyCard, StudyService,
)

router = APIRouter(prefix="/api/study")
FrontText = Annotated[StrictStr, Field(min_length=1, max_length=FRONT_LIMIT)]
BackText = Annotated[StrictStr, Field(min_length=1, max_length=BACK_LIMIT)]
Revision = Annotated[int, Field(strict=True, ge=1)]
OperationID = Annotated[StrictStr, Field(min_length=32, max_length=38)]


class CreateCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    front: FrontText
    back: BackText
    operation_id: OperationID


class EditCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    front: FrontText | None = None
    back: BackText | None = None
    archived: StrictBool | None = None
    expected_revision: Revision
    operation_id: OperationID


class RateCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: ReviewRating
    expected_revision: Revision
    operation_id: OperationID


def _study(request: Request) -> StudyService:
    return request.app.state.study


@router.get("/cards")
def list_cards(request: Request) -> CardList:
    return _study(request).cards()


@router.post("/cards", status_code=201)
def create_card(body: CreateCard, request: Request) -> StudyCard:
    return _study(request).create(**body.model_dump())


@router.patch("/cards/{card_id}")
def edit_card(card_id: str, body: EditCard, request: Request) -> StudyCard:
    fields = body.model_dump(exclude={"operation_id", "expected_revision"}, exclude_unset=True)
    return _study(request).edit(card_id, body.expected_revision, body.operation_id, fields=fields)


@router.get("/queue")
def due_cards(request: Request) -> DueQueue:
    return _study(request).queue()


@router.get("/cards/{card_id}/answer")
def reveal_answer(card_id: str, revision: Annotated[int, Query(ge=1)], request: Request) -> CardAnswer:
    return _study(request).answer(card_id, revision)


@router.post("/cards/{card_id}/reviews", status_code=201)
def rate_card(card_id: str, body: RateCard, request: Request) -> ReviewResult:
    return _study(request).review(card_id, **body.model_dump())
