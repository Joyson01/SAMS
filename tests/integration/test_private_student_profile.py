from datetime import datetime, timezone
from io import BytesIO

import pytest
from PIL import Image
from sqlalchemy import JSON, select, text, type_coerce

from backend.app.models.entities import AuditLog, FaceProfile, Student, StudentPortalDetails, UserStudentLink
from scripts.encrypt_biometric_templates import archive_cache, encrypt_rows


@pytest.mark.asyncio
async def test_profile_permissions_consent_and_private_picture(staff_client, test_db_session):
    c = staff_client
    body = dict(username="profile_owner", email="profile@example.edu", full_name="Profile Owner", password="StrongTest123")
    account = (await c.post("/api/v1/auth/users", json={**body, "role":"STUDENT"})).json()
    login = await c.post("/api/v1/auth/login", json={"username_or_email":body["username"], "password":body["password"]})
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    student = Student(student_code="P1", roll_number="P1", first_name="Profile", last_name="Owner",
                      email="owner@example.edu", department="CS", class_name="TE")
    test_db_session.add(student)
    await test_db_session.flush()
    test_db_session.add(UserStudentLink(user_id=account["id"], student_id=student.id))
    await test_db_session.commit()
    base = "/api/v1/student-profiles/"
    me = base+"me"
    assert (await c.get(me, headers=headers)).json()["full_name"] == "Profile Owner"
    test_db_session.add(StudentPortalDetails(student_id=student.id, roster_name="Owner  Profile Sample Example"))
    await test_db_session.commit()
    profile = (await c.get(me, headers=headers)).json()
    assert profile["display_name"] == "Profile Owner"
    assert profile["full_name"] == "Owner Profile Sample Example"
    assert (await c.patch(me, headers=headers, json={"birth_date":"2000-01-20"})).status_code == 422
    assert (await c.patch(me, headers=headers, json={"prn":"001234567"})).status_code == 422
    assert (await c.patch(me, headers=headers, json={"alternate_email":"invalid"})).status_code == 422
    assert (await c.patch(me, headers=headers, json={"mobile_number":"invalid"})).status_code == 422
    assert (await c.get(base+student.id, headers=headers)).status_code == 403
    saved = await c.patch(me,headers=headers,json={"alternate_email":"alt@example.edu","mobile_number":"+919999999999"})
    assert saved.status_code == 200 and saved.json()["alternate_email"] == "alt@example.edu"
    assert not {"profile_picture","embedding_data"} & saved.json().keys()
    assert (await c.post(me + "/consent", headers=headers, json={"accepted": False})).status_code == 422
    consent = await c.post(me + "/consent", headers=headers, json={"accepted": True})
    assert consent.status_code == 200, consent.text
    recorded_at = consent.json()["biometric_consent_at"]
    assert recorded_at
    assert consent.json()["birth_date"] is None
    updated = await c.patch(base + student.id, json={"birth_date": "2001-01-20", "joined_on": "2023-09-01", "prn": "001234567"})
    assert updated.status_code == 200
    assert updated.json()["prn"] == "001234567"
    assert (await c.get(me, headers=headers)).json()["prn"] == "001234567"
    stored_at = datetime.fromisoformat(updated.json()["biometric_consent_at"]).replace(tzinfo=timezone.utc)
    assert stored_at == datetime.fromisoformat(recorded_at)
    data=BytesIO()
    Image.new("RGB",(640,320)).save(data,"PNG")
    files={"file":("image.png",data.getvalue(),"image/png")}
    assert (await c.put(me+"/picture",headers=headers,files=files)).json()["has_picture"]
    picture=await c.get(me+"/picture",headers=headers)
    assert picture.headers["Cache-Control"] == "private, no-store"
    assert Image.open(BytesIO(picture.content)).size == (400,200)
    assert await test_db_session.scalar(select(AuditLog.id).where(AuditLog.action=="EDIT_STUDENT_PROFILE"))
    assert (await c.patch(me,headers=headers,json={"avatar_url":"/assets/student-avatars/otter.webp"})).json()["has_picture"] is False


@pytest.mark.asyncio
async def test_encrypted_templates_and_idempotent_legacy_conversion(test_db_session, tmp_path):
    db = test_db_session
    student = Student(student_code="E1", roll_number="E1", first_name="Sample", last_name="Student",
                      email="sample@example.edu", department="CS", class_name="TE")
    db.add(student)
    await db.flush()
    profile = FaceProfile(student_id=student.id,embedding_data=[0.25,0.75])
    db.add(profile)
    await db.flush()
    raw = type_coerce(FaceProfile.embedding_data, JSON)
    encrypted = await db.scalar(select(raw))
    assert set(encrypted)=={"v","ciphertext"}
    await db.execute(text("UPDATE face_profiles SET embedding_data = :value"), {"value":"[0.25,0.75]"})
    assert await db.scalar(select(FaceProfile.embedding_data)) == [0.25,0.75]
    assert await encrypt_rows(db, False) == 1
    assert await encrypt_rows(db, True) == 1
    assert await encrypt_rows(db, True) == 0
    assert await db.scalar(select(FaceProfile.embedding_data)) == [0.25,0.75]
    assert (await db.scalar(select(raw)))["v"] == 1
    cache=tmp_path/"student_embeddings.npy"
    cache.write_bytes(b"legacy-test-content")
    assert archive_cache(cache)
    assert b"legacy-test-content" not in cache.read_bytes()
    assert not archive_cache(cache)


@pytest.mark.asyncio
async def test_operator_can_edit_contact_but_cannot_move_student(staff_client):
    c = staff_client
    student = (await c.post("/api/v1/students", json=dict(student_code="AA1", roll_number="AA1",
        first_name="Test", last_name="Student", department="CS", class_name="TE", email="aa1@example.edu"))).json()
    account = dict(username="op_profile", email="op_profile@example.edu", full_name="Test Operator", password="OperatorTest123",role="OPERATOR")
    assert (await c.post("/api/v1/auth/users",json=account)).status_code == 201
    tokens = (await c.post("/api/v1/auth/login",json={"username_or_email":account["username"],"password":account["password"]})).json()
    headers = {"Authorization":"Bearer "+tokens["access_token"]}
    path = "/api/v1/students/"+student["id"]
    assert (await c.put(path,headers=headers,json={"class_name":"OTHER"})).status_code == 403
    assert (await c.put(path,headers=headers,json={"email":"updated@example.edu"})).status_code == 200
