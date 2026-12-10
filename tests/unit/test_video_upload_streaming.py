import hashlib
"""Video uploads are streamed to disk in chunks, with size limits and no leftover partial files."""
import pytest

from backend.app.services import media_attendance_service as mas


class ChunkedUpload:
    def __init__(self, data: bytes):
        self.data, self.reads = data, []

    async def read(self, size: int = -1) -> bytes:
        chunk, self.data = self.data[:size], self.data[size:]
        self.reads.append(len(chunk))
        return chunk


@pytest.fixture(autouse=True)
def upload_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(mas, "UPLOAD_DIR", tmp_path)
    return tmp_path


@pytest.mark.asyncio
async def test_streams_in_bounded_chunks(upload_dir):
    upload = ChunkedUpload(b"v" * (2 * 1024 * 1024 + 5))
    path, size, sha256 = await mas.MediaAttendanceService.store_video_upload(upload, "my lecture.mp4", 10 * 1024 * 1024)
    assert size == 2 * 1024 * 1024 + 5
    assert sha256 == hashlib.sha256(b"v" * size).hexdigest()  # hashed while streaming
    assert path.read_bytes() == b"v" * size
    assert path.parent == upload_dir and " " not in path.name
    assert max(upload.reads) <= 1024 * 1024


@pytest.mark.asyncio
@pytest.mark.parametrize("data, error", [(b"", ValueError), (b"x" * 3000, OverflowError)])
async def test_rejected_uploads_leave_no_file(upload_dir, data, error):
    with pytest.raises(error):
        await mas.MediaAttendanceService.store_video_upload(ChunkedUpload(data), "clip.mp4", 2048)
    assert list(upload_dir.iterdir()) == []
