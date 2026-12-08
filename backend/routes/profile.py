"""Profile and saved-answer routes for the BearPlans page. Same-origin only."""

from __future__ import annotations

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict

from backend.domain.profile import Profile, get_profile, save_profile
from backend.domain.saved_answers import SavedAnswer, create_answer, delete_answer, list_answers, update_answer
from backend.storage.db import Database

router = APIRouter(prefix="/api")


class AnswerCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str
    answer: str


class AnswerPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str | None = None
    answer: str | None = None


class AnswerList(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: list[SavedAnswer]


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/profile")
def read_profile(request: Request) -> Profile:
    return get_profile(_db(request))


@router.put("/profile")
def put_profile(body: Profile, request: Request) -> Profile:
    return save_profile(_db(request), body)


@router.get("/answers")
def read_answers(request: Request) -> AnswerList:
    return AnswerList(answers=list_answers(_db(request)))


@router.post("/answers", status_code=201)
def post_answer(body: AnswerCreate, request: Request) -> SavedAnswer:
    return create_answer(_db(request), body.question, body.answer)


@router.patch("/answers/{answer_id}")
def patch_answer(answer_id: str, body: AnswerPatch, request: Request) -> SavedAnswer:
    return update_answer(_db(request), answer_id, question=body.question, answer=body.answer)


@router.delete("/answers/{answer_id}", status_code=204)
def remove_answer(answer_id: str, request: Request) -> Response:
    delete_answer(_db(request), answer_id)
    return Response(status_code=204)
