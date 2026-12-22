"""Same-origin, local API for reviewed course evidence and independent practice."""

from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

from backend.domain import academic
from backend.domain.academic import SOURCE_PAGE_LIMIT, AcademicConflict, AcademicNotFound, Decision, Fact, Page, Percent, Reference
from backend.storage.db import Database


class AcademicRoute(APIRoute):
    """Turn this module's conflicts and missing records into responses here."""

    def get_route_handler(self) -> Callable:
        handle = super().get_route_handler()

        async def academic_handler(request: Request) -> Response:
            try:
                response = await handle(request)
            except AcademicConflict as exc:
                error = {"code": "academic_conflict", "field": exc.field, "message": exc.message}
                response = JSONResponse({"error": error}, status_code=409)
            except AcademicNotFound as exc:
                error = {"code": "not_found", "field": exc.field, "message": exc.message}
                response = JSONResponse({"error": error}, status_code=404)
            response.headers["Cache-Control"] = "no-store"
            return response

        return academic_handler


router = APIRouter(prefix="/api/academic", route_class=AcademicRoute)
Revision = Annotated[int, Field(strict=True, ge=1)]
OperationID = Annotated[StrictStr, Field(min_length=32, max_length=38)]


def _string(limit: int):
    return Annotated[StrictStr, Field(min_length=1, max_length=limit)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: OperationID


class CreateCourse(Body):
    name: _string(300)


class AddSource(Body):
    reference: _string(4000)
    version: _string(200)
    pages: list[Page] = Field(min_length=1, max_length=SOURCE_PAGE_LIMIT)


class ProposeFact(Fact):
    operation_id: OperationID


class ReviewFact(Body):
    decision: Decision
    expected_revision: Revision
    replaces_proposal_id: StrictStr | None = None


class ProposeQuestion(Body):
    topic: _string(300)
    prompt: _string(4000)
    answer: _string(10_000)
    source_refs: list[Reference] = Field(min_length=1, max_length=20)


class ReviewQuestion(Body):
    decision: Decision
    expected_revision: Revision


class RecordAttempt(Body):
    response: _string(10_000)
    correct: StrictBool
    reflection: Annotated[StrictStr, Field(max_length=4000)] = ""
    expected_revision: Revision


class GradeScenario(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    scores: dict[StrictStr, Percent]


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/courses")
def list_courses(request: Request) -> dict:
    return {"courses": academic.list_courses(_db(request))}


@router.post("/courses", status_code=201)
def create_course(body: CreateCourse, request: Request) -> dict:
    return academic.create_course(_db(request), **body.model_dump())


@router.get("/courses/{course_id}")
def get_course(course_id: str, request: Request) -> dict:
    return academic.course_view(_db(request), course_id)


@router.post("/courses/{course_id}/sources", status_code=201)
def add_source(course_id: str, body: AddSource, request: Request) -> dict:
    return academic.add_source(_db(request), course_id, **body.model_dump())


@router.get("/courses/{course_id}/sources/{source_id}/pages/{page}")
def read_source_page(course_id: str, source_id: str, page: int, request: Request) -> dict:
    return academic.source_page(_db(request), course_id, source_id, page)


@router.post("/courses/{course_id}/proposals", status_code=201)
def propose_fact(course_id: str, body: ProposeFact, request: Request) -> dict:
    return academic.propose_fact(_db(request), course_id, body.model_dump(exclude={"operation_id"}), body.operation_id)


@router.post("/courses/{course_id}/proposals/{proposal_id}/review")
def review_fact(course_id: str, proposal_id: str, body: ReviewFact, request: Request) -> dict:
    return academic.review_fact(_db(request), course_id, proposal_id, **body.model_dump())


@router.post("/courses/{course_id}/grade-scenario")
def grade_scenario(course_id: str, body: GradeScenario, request: Request) -> dict:
    return academic.grade_scenario(_db(request), course_id, body.scores)


@router.post("/courses/{course_id}/questions", status_code=201)
def propose_question(course_id: str, body: ProposeQuestion, request: Request) -> dict:
    return academic.propose_question(_db(request), course_id, **body.model_dump())


@router.get("/courses/{course_id}/practice")
def practice_history(course_id: str, request: Request) -> dict:
    return academic.practice_history(_db(request), course_id)


@router.post("/questions/{question_id}/review")
def review_question(question_id: str, body: ReviewQuestion, request: Request) -> dict:
    return academic.review_question(_db(request), question_id, **body.model_dump())


@router.get("/questions/{question_id}/answer")
def reveal_answer(question_id: str, request: Request) -> dict:
    return academic.question_answer(_db(request), question_id)


@router.post("/questions/{question_id}/attempts", status_code=201)
def record_attempt(question_id: str, body: RecordAttempt, request: Request) -> dict:
    return academic.record_attempt(_db(request), question_id, **body.model_dump())


@router.get("/preparation")
def preparation(request: Request, day: str | None = None, course_id: str | None = None) -> dict:
    return {"needs": academic.preparation_demand(_db(request), course_id, day=day)}
