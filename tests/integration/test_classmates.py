from io import BytesIO
from urllib.parse import quote

import pytest
from openpyxl import Workbook
from sqlalchemy import select

from backend.app.models.entities import AuditLog, Student, UserStudentLink


@pytest.mark.asyncio
async def test_classmates_directory_and_private_chat(staff_client, test_db_session):
    portal = "/api/v1/student-portal/classmates"
    assert (await staff_client.get(portal)).status_code == 403
    credentials = {"username": "directory", "email": "directory@example.com",
                   "password": "DirectoryStudent123", "full_name": "Directory Student"}
    user = (await staff_client.post("/api/v1/auth/register", json=credentials)).json()
    login = await staff_client.post("/api/v1/auth/login", json={
        "username_or_email": credentials["username"], "password": credentials["password"],
    })
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    assert (await staff_client.get(portal, headers=headers)).status_code == 404

    def student(code, **changes):
        fields = dict(class_name="TE-B", section="B", department="Computer Engineering", status="ACTIVE")
        fields.update(changes)
        return Student(first_name=code, last_name="Student", student_code=code, roll_number=code,
                       email=f"{code}@example.com", **fields)

    own, friend, second = student("own"), student("friend"), student("another")
    friend.roll_number, second.roll_number = "2", "10"
    friend.avatar_url = "/assets/student-avatars/otter.webp"
    outsider = student("outsider", section="A")
    db = test_db_session
    db.add_all([own, friend, second, outsider, student("otherclass", class_name="SE-B"),
                student("otherdept", department="Civil"), student("former", status="INACTIVE")])
    await db.flush()
    db.add(UserStudentLink(user_id=user["id"], student_id=own.id))
    await db.commit()

    async def link_account(record):
        account = {**credentials, "username": record.first_name, "email": record.email}
        created = await staff_client.post("/api/v1/auth/register", json=account)
        db.add(UserStudentLink(user_id=created.json()["id"], student_id=record.id))
        await db.commit()
        login = await staff_client.post("/api/v1/auth/login", json={
            "username_or_email": account["username"], "password": account["password"],
        })
        return {"Authorization": f"Bearer {login.json()['access_token']}"}

    friend_headers = await link_account(friend)
    me = await staff_client.get("/api/v1/auth/me", headers=friend_headers)
    assert me.json()["avatar_url"] == friend.avatar_url
    outside_headers = await link_account(outsider)
    response = await staff_client.get(portal, headers=headers)
    assert response.json()["students"] == [
        {"id": friend.id, "roll_number": "2", "first_name": "friend", "last_name": "Student", "can_chat": True,
         "avatar_url": friend.avatar_url},
        {"id": second.id, "roll_number": "10", "first_name": "another", "last_name": "Student", "can_chat": False},
    ]
    conversation = f"{portal}/{friend.id}/messages"
    sent = await staff_client.post(conversation, headers=headers, json={"body": "Hello from TE-B"})
    assert sent.status_code == 201, sent.text
    assert sent.json()["mine"]
    received = await staff_client.get(f"{portal}/{own.id}/messages", headers=friend_headers)
    assert received.json() == [{**sent.json(), "mine": False}]
    outsider_read = await staff_client.get(conversation, headers=outside_headers)
    assert outsider_read.status_code == 404
    assert (await staff_client.post(f"{portal}/{outsider.id}/messages", headers=headers, json={"body": "Hi"})).status_code == 404
    assert (await staff_client.get(f"{portal}/inbox", headers=friend_headers)).json()[0]["peer_id"] == own.id
    upload = await staff_client.post(f"{portal}/{friend.id}/attachments", headers=headers,
                                     files={"file": ("notes.txt", b"Class notes", "text/plain")})
    assert upload.status_code == 201, upload.text
    file_id = upload.json()["id"]
    assert upload.json()["filename"] == "notes.txt"
    assert (await staff_client.get(f"{portal}/inbox", headers=friend_headers)).json()[0]["filename"] == "notes.txt"
    inbound = await staff_client.get(f"{portal}/{own.id}/attachments/{file_id}", headers=friend_headers)
    assert inbound.content == b"Class notes"
    assert inbound.headers["content-disposition"].startswith("attachment;")
    assert inbound.headers["x-content-type-options"] == "nosniff"
    assert (await staff_client.get(f"{portal}/{own.id}/attachments/{file_id}", headers=outside_headers)).status_code == 404
    assert (await staff_client.get(f"{portal}/{own.id}/messages", headers=friend_headers)).json()[-1]["filename"] == "notes.txt"
    own.status = "INACTIVE"
    await db.commit()
    assert (await staff_client.get(portal, headers=headers)).status_code == 403

    events = (await db.scalars(select(AuditLog).where(AuditLog.entity_type == "ClassmateMessage"))).all()
    assert {event.action: {key: value for key, value in event.new_values.items() if key != "_request"} for event in events} == {
        "STUDENT_SEND_MESSAGE": {"classmate_id": friend.id, "classmate_name": "friend Student"},
        "STUDENT_SHARE_FILE": {"classmate_id": friend.id, "classmate_name": "friend Student", "file_name": "notes.txt", "file_size_bytes": 11},
        "STUDENT_DOWNLOAD_FILE": {"classmate_id": own.id, "classmate_name": "own Student", "file_name": "notes.txt", "file_size_bytes": 11},
    }
    assert all(event.ip_address and event.user_agent for event in events)
    assert (await staff_client.get("/api/v1/audit-logs", headers=headers)).status_code == 403

    sent_event = next(event for event in events if event.action == "STUDENT_SEND_MESSAGE")
    event_url = f"/api/v1/audit-logs/{sent_event.id}/message"
    assert (await staff_client.get(event_url, headers=headers)).status_code == 403
    review = await staff_client.get(event_url)
    assert review.status_code == 200
    assert review.json() == {"body": "Hello from TE-B"}
    assert review.headers["cache-control"] == "no-store"

    attachment_event = next(event for event in events if event.action == "STUDENT_SHARE_FILE")
    assert (await staff_client.get(f"/api/v1/audit-logs/{attachment_event.id}/message")).status_code == 404
    await db.flush()
    view = await db.scalar(select(AuditLog).where(AuditLog.action == "VIEW_CHAT_MESSAGE"))
    assert view.entity_id == sent_event.id
    assert set(view.new_values) == {"_request"}
    assert view.new_values["_request"]["method"] == "GET"

    # Office copies use the same authorization and storage as other attachments.
    from io import BytesIO

    from docx import Document
    from openpyxl import Workbook
    from pptx import Presentation

    own.status = "ACTIVE"
    await db.commit()
    document = Document()
    document.add_heading("Original", level=1).runs[0].bold = True
    workbook = Workbook()
    workbook.active["A1"] = "Original"
    workbook.active["B1"] = 15
    workbook.active["C1"] = "=B1+1"
    workbook.active["Z1000"] = "Sparse cell"
    workbook.create_sheet("Blank")
    presentation = Presentation()
    presentation.slides.add_slide(presentation.slide_layouts[0]).shapes.title.text = "Original"
    for extension, source in (("docx", document), ("xlsx", workbook), ("pptx", presentation)):
        stream = BytesIO()
        source.save(stream)
        original = stream.getvalue()
        uploaded = await staff_client.post(
            f"{portal}/{friend.id}/attachments", headers=headers,
            files={"file": (f"notes.{extension}", original)},
        )
        assert uploaded.status_code == 201, uploaded.text
        message_id = uploaded.json()["id"]
        office = f"{portal}/{own.id}/attachments/{message_id}/office"
        assert (await staff_client.get(office, headers=outside_headers)).status_code == 404
        assert (await staff_client.post(office, headers=outside_headers, json={"fields": {"0": "Changed"}})).status_code == 404
        fields = await staff_client.get(office, headers=friend_headers)
        assert fields.status_code == 200, fields.text
        assert fields.json()[0]["value"] == "Original"
        if extension == "docx":
            assert fields.json()[0]["word"]["heading"] == 1
            assert fields.json()[0]["word"]["runs"][0]["bold"]
        changes = {"0": "Edited"}
        if extension == "xlsx":
            cells = fields.json()
            assert cells[2]["value"] == "=B1+1"
            assert not cells[2]["excel"]["editable"]
            assert cells[3]["label"] == "Sheet · Z1000"
            assert cells[4]["label"] == "Blank · A1"
            assert cells[4]["value"] == ""
            assert (await staff_client.post(office, headers=friend_headers, json={"fields": {"2": "changed"}})).status_code == 422
            changes.update({"1": "Pending", "4": "=plain text"})
        edited = await staff_client.post(office, headers=friend_headers, json={"fields": changes})
        assert edited.status_code == 201, edited.text
        copy_id = edited.json()["id"]
        assert (await staff_client.get(f"{portal}/{own.id}/attachments/{message_id}", headers=friend_headers)).content == original
        copied_fields = await staff_client.get(f"{portal}/{friend.id}/attachments/{copy_id}/office", headers=headers)
        assert copied_fields.json()[0]["value"] == "Edited"
        if extension == "docx":
            assert copied_fields.json()[0]["word"]["runs"][0]["bold"]
        if extension == "xlsx":
            from openpyxl import load_workbook
            copy = await staff_client.get(f"{portal}/{friend.id}/attachments/{copy_id}", headers=headers)
            saved = load_workbook(BytesIO(copy.content))
            assert saved["Sheet"]["B1"].value == "Pending"
            assert saved["Sheet"]["C1"].data_type == "f"
            assert saved["Blank"]["A1"].value == "=plain text"
            assert saved["Blank"]["A1"].data_type == "s"


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["class", "project"])
async def test_group_attachment_can_be_found_in_history_and_downloaded(staff_client, kind):
    section = await staff_client.post("/api/v1/classes", json={"name": "QA Group", "department": "QA"})
    assert section.status_code == 201
    class_id = section.json()["id"]
    if kind == "project":
        group = await staff_client.post("/api/v1/whatscat/groups", json={
            "name": "Synthetic project", "class_id": class_id, "kind": "project",
        })
        assert group.status_code == 201
        conversation = f"/api/v1/whatscat/groups/{group.json()['id']}"
    else:
        conversation = f"/api/v1/classroom/{class_id}"

    if kind == "project":
        workbook = Workbook()
        workbook.active["A1"] = "Synthetic lab notes"
        output = BytesIO()
        workbook.save(output)
        workbook.close()
        content = output.getvalue()
        filename = "Lab notes.xlsx"
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        content = b"Synthetic lab notes."
        filename = "Lab notes.txt"
        media_type = "text/plain"
    shared = await staff_client.post(f"{conversation}/attachments", files={"file": (filename, content, media_type)})
    assert shared.status_code == 201
    message = shared.json()
    assert message["filename"] == filename

    history = await staff_client.get(f"{conversation}/messages")
    assert history.status_code == 200
    assert next(entry["filename"] for entry in history.json() if entry["id"] == message["id"]) == filename

    download = await staff_client.get(f"{conversation}/attachments/{message['id']}")
    assert download.status_code == 200
    assert download.content == content
    assert download.headers["cache-control"] == "private, no-store"
    assert download.headers["content-disposition"] == f"attachment; filename*=UTF-8''{quote(filename)}"

    if kind == "project":
        preview = await staff_client.get(f"{conversation}/attachments/{message['id']}/office")
        assert preview.status_code == 200
        assert preview.json()[0]["value"] == "Synthetic lab notes"
