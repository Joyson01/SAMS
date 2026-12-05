from typing import List, Optional
from fastapi import APIRouter, Depends, Query, Request, status
from backend.app.core.http_cache import revalidate_reference_data
from backend.app.core.security import require_roles
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.database.session import get_db
from backend.app.schemas.subject import SubjectCreate, SubjectResponse, SubjectUpdate
from backend.app.services.subject_service import SubjectService

router = APIRouter(prefix="/subjects", tags=["Academic Subjects"], dependencies=[Depends(require_roles("ADMIN", "FACULTY", "OPERATOR"))])


@router.post(
    "",
    dependencies=[Depends(require_roles("ADMIN"))],
    response_model=SubjectResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Subject",
    description="Registers a new academic subject.",
)
async def create_subject(
    subject_in: SubjectCreate,
    db: AsyncSession = Depends(get_db),
) -> SubjectResponse:
    return await SubjectService.create_subject(db, subject_in)


@router.get(
    "",
    response_model=List[SubjectResponse],
    responses={304: {"description": "Subject list unchanged"}},
    summary="List Subjects",
    description="Retrieves registered academic subjects with filtering and search.",
)
async def list_subjects(
    request: Request,
    department: Optional[str] = Query(None, description="Filter by department"),
    semester: Optional[int] = Query(None, description="Filter by semester"),
    status: Optional[str] = Query(None, description="Filter by status (ACTIVE, INACTIVE)"),
    search: Optional[str] = Query(None, description="Search query by code or name"),
    page: int = Query(1, ge=1),
    page_size: int | None = Query(None, ge=1, le=100, description="Opt in to paged results"),
    db: AsyncSession = Depends(get_db),
):
    subjects = await SubjectService.list_subjects(
        db=db,
        department=department,
        semester=semester,
        status=status,
        search=search,
        page=page,
        page_size=page_size or (50 if page > 1 else None),
    )
    return revalidate_reference_data(request, subjects)


@router.get(
    "/{subject_id}",
    response_model=SubjectResponse,
    summary="Get Subject Details",
)
async def get_subject(
    subject_id: str,
    db: AsyncSession = Depends(get_db),
) -> SubjectResponse:
    return await SubjectService.get_subject_by_id(db, subject_id)


@router.put(
    "/{subject_id}",
    dependencies=[Depends(require_roles("ADMIN"))],
    response_model=SubjectResponse,
    summary="Update Subject",
)
async def update_subject(
    subject_id: str,
    update_in: SubjectUpdate,
    db: AsyncSession = Depends(get_db),
) -> SubjectResponse:
    return await SubjectService.update_subject(db, subject_id, update_in)


@router.delete(
    "/{subject_id}",
    dependencies=[Depends(require_roles("ADMIN"))],
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete / Deactivate Subject",
    description="Deletes a subject, or deactivates it if historical attendance sessions reference it.",
)
async def delete_subject(
    subject_id: str,
    db: AsyncSession = Depends(get_db),
):
    await SubjectService.delete_subject(db, subject_id)
    return None

