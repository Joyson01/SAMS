import asyncio
import traceback
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from backend.app.core.security import require_roles, get_current_user
from backend.app.core.teacher_access import require_session_access
from backend.app.models.entities import AttendanceMedia, AttendanceSession, MediaProcessingJob, User
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from backend.app.core.config import settings
from backend.app.services.media_evidence import apply_override, find_reuse, require_overrides, store_media
from backend.app.services.media_verification import needs_override, read_video_metadata, verify_capture

from backend.app.core.logging import logger
from backend.app.database.session import get_db
from backend.app.schemas.media_attendance import (
    MediaAnalysisResponse,
    MediaJobResponse,
    SessionBiometricValidationResponse,
)
from backend.app.services.attendance_service import SessionNotFoundError
from backend.app.services.media_attendance_service import (
    MediaAttendanceService,
    MAX_IMAGE_SIZE_BYTES,
    MAX_VIDEO_SIZE_BYTES,
)
from backend.app.services.media_processing_service import (
    media_processing_service,
    UNKNOWN_THRESHOLD,
)

router = APIRouter(prefix="/media-attendance", tags=["Media Attendance"], dependencies=[Depends(require_roles("ADMIN","FACULTY","OPERATOR"))])


@router.get(
    "/session-validation/{session_id}",
    response_model=SessionBiometricValidationResponse,
    summary="Validate Session & Enrolled Student Biometrics",
    description="Checks if session exists, counts enrolled students, and evaluates registered face embeddings readiness.",
)
async def validate_session_biometrics(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SessionBiometricValidationResponse:
    await require_session_access(db, user, session_id)
    try:
        return await MediaAttendanceService.validate_session_biometrics(db, session_id)
    except SessionNotFoundError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))
    except Exception as exc:
        logger.error("Could not validate the attendance session (%s)", type(exc).__name__)
        traceback.print_exc()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Failed to validate session biometrics: {exc}")


@router.post(
    "/analyze-image",
    dependencies=[Depends(require_roles("ADMIN"))],
    summary="Diagnostic Face Detection & Recognition on Image",
    description="Development diagnostic endpoint returning structured face bounding boxes, confidences, and identity matches without modifying session attendance.",
)
async def diagnose_image(
    file: Optional[UploadFile] = File(None, description="Image JPEG/PNG/WEBP"),
    image: Optional[UploadFile] = File(None, description="Image JPEG/PNG/WEBP (alias)"),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    upload_file = file or image
    if not upload_file:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No image file provided.")

    image_bytes = await upload_file.read(MAX_IMAGE_SIZE_BYTES + 1)
    if len(image_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image is empty.")

    if len(image_bytes) > MAX_IMAGE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds the allowed size.")

    try:
        res = await asyncio.to_thread(
            media_processing_service.process_image_attendance,
            image_input=image_bytes,
            session_id=None,
            filename=upload_file.filename or "diag.jpg",
        )
        return {
            "faces_detected": res["faces_detected"],
            "faces": res["faces"],
            "recognized_count": res["students_recognized"],
            "unknown_count": res["unknown_faces"],
            "results": res["results"],
        }
    except ValueError:
        raise HTTPException(status_code=422, detail="Cannot decode image. Use JPEG, PNG or WEBP.")
    except Exception as exc:
        logger.error("Could not analyze image (%s)", type(exc).__name__)
        traceback.print_exc()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Diagnostic image processing failed.")


@router.post(
    "/image",
    response_model=MediaAnalysisResponse,
    summary="Analyze Static Image for Attendance",
    description="Runs face detection, normalized embedding extraction, and marks attendance for recognized students in the chosen session.",
)
@router.post(
    "/image-attendance",
    response_model=MediaAnalysisResponse,
    summary="Analyze Static Image for Attendance (Alias)",
)
async def analyze_image_attendance(
    session_id: Optional[str] = Form(None, description="Attendance session ID"),
    sessionId: Optional[str] = Form(None, description="Attendance session ID (alias)"),
    threshold: float = Form(UNKNOWN_THRESHOLD, description="Similarity threshold"),
    file: Optional[UploadFile] = File(
        None, description="Classroom photo JPEG/PNG/WEBP"
    ),
    image: Optional[UploadFile] = File(
        None, description="Classroom photo JPEG/PNG/WEBP (alias)"
    ),
    photo: Optional[UploadFile] = File(
        None, description="Classroom photo JPEG/PNG/WEBP (alias)"
    ),
    db: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
) -> MediaAnalysisResponse:
    target_session_id = session_id or sessionId
    if not target_session_id or target_session_id.strip() == "":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please select an attendance session before processing image.",
        )

    await require_session_access(db, user, target_session_id.strip())
    upload_file = file or image or photo
    if upload_file is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No image file uploaded. Please provide an image file.",
        )

    image_bytes = await upload_file.read(MAX_IMAGE_SIZE_BYTES + 1)
    if len(image_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")

    if len(image_bytes) > MAX_IMAGE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Image file exceeds max allowed size of {MAX_IMAGE_SIZE_BYTES // (1024*1024)} MB.",
        )

    from backend.app.services.photo_attendance_service import legacy_photo

    return await legacy_photo(
        db,
        target_session_id.strip(),
        image_bytes,
        upload_file.filename or "photo.jpg",
        user,
    )


@router.post(
    "/video",
    response_model=MediaJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload Video for Attendance Processing",
    description="Uploads a recorded lecture/classroom video and starts background frame extraction, face tracking, and temporal attendance verification.",
)
@router.post(
    "/video-attendance",
    response_model=MediaJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload Video for Attendance Processing (Alias)",
)
async def process_video_attendance(
    session_id: Optional[str] = Form(None, description="Attendance session ID"),
    sessionId: Optional[str] = Form(None, description="Attendance session ID (alias)"),
    sample_fps: Optional[float] = Form(None, description="Sampling FPS for frame extraction"),
    sample_rate: Optional[float] = Form(None, description="Sampling FPS for frame extraction (alias)"),
    file: Optional[UploadFile] = File(None, description="Recorded video file (MP4, AVI, MKV, MOV, WebM)"),
    video: Optional[UploadFile] = File(None, description="Recorded video file alias"),
    clip: Optional[UploadFile] = File(None, description="Recorded video file alias"),
    override_reason: Optional[str] = Form(None, max_length=1000, description="Why to use a video that failed the capture-time check"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MediaJobResponse:
    target_session_id = session_id or sessionId
    if not target_session_id or target_session_id.strip() == "":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please select an attendance session before uploading video.",
        )

    await require_session_access(db, user, target_session_id.strip())
    upload_file = file or video or clip
    if upload_file is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No video file uploaded. Please provide a video file.",
        )

    allowed_exts = {".mp4", ".avi", ".mkv", ".mov", ".webm"}
    file_ext = "." + (upload_file.filename or "video.mp4").split(".")[-1].lower()
    if file_ext not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported video format '{file_ext}'. Allowed formats: {sorted(allowed_exts)}",
        )

    filename = upload_file.filename or "recorded_lecture.mp4"
    try:
        stored_path, file_size, sha256 = await MediaAttendanceService.store_video_upload(
            upload_file, filename, MAX_VIDEO_SIZE_BYTES)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded video is empty.")
    except OverflowError:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Video file exceeds max size of {MAX_VIDEO_SIZE_BYTES // (1024*1024)} MB.",
        )

    actual_fps = sample_fps if sample_fps is not None else (sample_rate if sample_rate is not None else 2.0)
    session_id_clean = target_session_id.strip()

    # Capture-time check and reuse, before any processing (see services/media_verification.py).
    if await db.scalar(select(AttendanceMedia.id).where(
            AttendanceMedia.session_id == session_id_clean, AttendanceMedia.sha256 == sha256)):
        stored_path.unlink(missing_ok=True)
        raise HTTPException(status.HTTP_409_CONFLICT, "This video was already uploaded for this session.")
    session_obj = await db.get(AttendanceSession, session_id_clean)
    claims = None
    if session_obj is not None:
        info = await asyncio.to_thread(read_video_metadata, str(stored_path), size_bytes=file_size)
        verification = verify_capture(
            info, session_date=session_obj.scheduled_date, start=session_obj.start_time,
            end=session_obj.end_time, tolerance_minutes=settings.MEDIA_TIME_TOLERANCE_MINUTES,
        )
        reuse = await find_reuse(db, session_id_clean, sha256=sha256)
        claims = {
            "sha256": sha256, "media_type": "VIDEO", "capture_method": "UPLOAD", "filename": filename[:120],
            "size_bytes": file_size, "metadata": info.summary(), "verification": verification, "reuse": reuse,
        }
        reason = (override_reason or "").strip()
        flagged = needs_override(verification, reuse)
        if flagged and reason:
            try:
                require_overrides(user, [(claims, reason)])
            except HTTPException:
                stored_path.unlink(missing_ok=True)
                raise

    try:
        job = await MediaAttendanceService.create_video_job(
            db=db,
            session_id=session_id_clean,
            filename=filename,
            stored_path=stored_path,
            file_size=file_size,
            created_by=user.id,
        )
        awaiting = claims is not None and flagged and not reason
        if claims is not None:
            store_media(db, session_id=session_id_clean, user=user, claims=claims,
                        reason=reason or None, job_id=job.id, pending=awaiting)
        if awaiting:
            # Nothing is processed or marked until a teacher decides (override, cancel or replace).
            job.status = "AWAITING_VERIFICATION"
        await db.commit()

        if not awaiting:
            asyncio.create_task(
                MediaAttendanceService.process_video_background(
                    job_id=job.id,
                    sample_fps=actual_fps,
                )
            )

        job_resp = await MediaAttendanceService.get_job_by_id(db, job.id)
        return job_resp or MediaJobResponse.model_validate(job)
    except SessionNotFoundError as s_err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(s_err))
    except ValueError as v_err:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(v_err))
    except Exception as exc:
        logger.error("Could not initialize video processing (%s)", type(exc).__name__)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to initialize video processing.") from exc


@router.get(
    "/jobs",
    response_model=List[MediaJobResponse],
    summary="List Media Processing Jobs",
    description="Lists historical media processing jobs with status, progress, and detection summaries.",
)
async def list_media_jobs(
    session_id: Optional[str] = Query(None, description="Filter by attendance session"),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> List[MediaJobResponse]:
    if session_id:
        await require_session_access(db, user, session_id)
    return await MediaAttendanceService.list_jobs(
        db, session_id=session_id, limit=limit,
        teacher_id=user.id if user.role == "FACULTY" else None,
    )


@router.get(
    "/jobs/{job_id}",
    response_model=MediaJobResponse,
    summary="Get Media Job Status & Summary",
)
async def get_media_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MediaJobResponse:
    job = await MediaAttendanceService.get_job_by_id(db, job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media job not found.")
    await require_session_access(db, user, job.session_id)
    return job


@router.get(
    "/jobs/{job_id}/results",
    response_model=Dict[str, Any],
    summary="Get Detailed Processing Results for Media Job",
)
async def get_media_job_results(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    job = await MediaAttendanceService.get_job_by_id(db, job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media job not found.")
    await require_session_access(db, user, job.session_id)
    return {
        "job": job.model_dump(),
        "summary": job.summary_json or {},
    }


class VideoOverride(BaseModel):
    override_reason: str = Field(min_length=10, max_length=1000)
    sample_fps: float = Field(2.0, gt=0, le=10)


@router.post(
    "/jobs/{job_id}/override",
    response_model=MediaJobResponse,
    summary="Use a video that failed the capture-time check",
    description="Records the teacher's reason in the audit log, then starts processing a job in AWAITING_VERIFICATION.",
)
async def override_media_job(
    job_id: str,
    payload: VideoOverride,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MediaJobResponse:
    job = await db.get(MediaProcessingJob, job_id)
    if job is None:
        raise HTTPException(404, "Media job not found.")
    await require_session_access(db, user, job.session_id)
    if job.status != "AWAITING_VERIFICATION":
        raise HTTPException(409, "This video is not waiting for a capture-time decision.")
    row = await db.scalar(select(AttendanceMedia).where(AttendanceMedia.job_id == job_id))
    if row is None:
        raise HTTPException(409, "No capture-time check is stored for this video.")
    require_overrides(user, [({"verification": row.verification, "reuse": row.reuse, "filename": row.filename},
                              payload.override_reason)])
    apply_override(db, row, user, payload.override_reason)
    job.status = "QUEUED"
    await db.commit()
    asyncio.create_task(MediaAttendanceService.process_video_background(job_id=job.id, sample_fps=payload.sample_fps))
    return await MediaAttendanceService.get_job_by_id(db, job.id)


@router.post(
    "/jobs/{job_id}/cancel",
    summary="Cancel Running Video Processing Job",
)
async def cancel_media_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if user.role == "FACULTY":
        job = await db.get(MediaProcessingJob, job_id)
        if job is None:
            raise HTTPException(404, "Media job not found.")
        await require_session_access(db, user, job.session_id)
    cancelled = await MediaAttendanceService.cancel_job(db, job_id)
    if not cancelled:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Job could not be cancelled or was not active.")
    return {"status": "cancelled", "job_id": job_id}


@router.delete(
    "/jobs/{job_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete Media Job and Storage File",
)
async def delete_media_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if user.role == "FACULTY":
        job = await db.get(MediaProcessingJob, job_id)
        if job is None:
            raise HTTPException(404, "Media job not found.")
        await require_session_access(db, user, job.session_id)
    deleted = await MediaAttendanceService.delete_job(db, job_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media job not found.")
