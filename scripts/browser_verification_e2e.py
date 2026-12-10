"""Browser E2E: Teacher ID sign-in, photo capture-time warning and override, video awaiting a decision.

Run: python -m scripts.browser_verification_e2e OUTPUT_DIR  (needs Playwright, installed Chrome and ffmpeg).
Disposable server, synthetic accounts and generated media only. Browser emulation, not a physical device.
"""
import io, json, secrets, subprocess, sys
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo
import httpx, numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from scripts.smoke_test import isolated_server

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
PW = "Qa-" + secrets.token_hex(6) + "1"
IST = ZoneInfo("Asia/Kolkata")
results, issues = [], []
def step(name, ok, detail=""):
    results.append({"step": name, "passed": bool(ok), "detail": str(detail)[:300]}); print(("PASS " if ok else "FAIL ") + name, str(detail)[:200])

def jpeg(captured):
    rng = np.random.default_rng(int(captured.timestamp()) % 1000)
    img = Image.fromarray(rng.integers(0, 255, (60, 80, 3), dtype=np.uint8)).resize((800, 600))
    ex = Image.Exif(); ex[0x010F], ex[0x0110] = "Google", "Pixel 7"
    ex.get_ifd(0x8769).update({0x9003: captured.strftime("%Y:%m:%d %H:%M:%S"), 0x9011: "+05:30"})
    b = io.BytesIO(); img.save(b, "JPEG", exif=ex); return b.getvalue()

with isolated_server() as (base, token, tmp):
    now = datetime.now(IST).replace(microsecond=0)
    with httpx.Client(base_url=base + "/api/v1", timeout=60) as c:
        admin = {"username": "qa_admin", "full_name": "QA Admin", "email": "qa_admin@example.com", "password": PW, "role": "ADMIN"}
        c.post("/auth/bootstrap-admin", json={**admin, "bootstrap_token": token}).raise_for_status()
        c.headers["Authorization"] = "Bearer " + c.post("/auth/login", json={"username_or_email": "qa_admin", "password": PW}).json()["access_token"]
        cls = c.post("/classes", json={"name": "QA class", "department": "CS"}); cls.raise_for_status(); cls = cls.json()
        t = c.post("/auth/users", json={"username": "qa_teacher", "email": "qa_teacher@example.com", "password": PW, "full_name": "Synthetic Teacher",
                                         "role": "FACULTY", "designation": "Assistant Professor"}); t.raise_for_status(); teacher = t.json()
        step("teacher gets a Teacher ID", teacher["staff_code"] == "TCH0001", teacher["staff_code"])
        c.put(f"/teacher-assignments/{teacher['id']}", json={"class_ids": [cls["id"]]}).raise_for_status()
        st = c.post("/students", json={"student_code": "QA1", "roll_number": "QA1", "first_name": "Synthetic", "last_name": "Student",
                    "department": cls["department"], "class_name": cls["name"], "section": cls["section"], "email": "qa1@example.com"})
        st.raise_for_status(); st = st.json()
        c.post(f"/student-profiles/{st['id']}/consent", json={"accepted": True}).raise_for_status()
        face = Path("tests/fixtures/synthetic_face_front.jpg").read_bytes()
        enrolled = c.post(f"/students/{st['id']}/enroll", files={"file": ("face.jpg", face, "image/jpeg")}, data={"pose_type": "FRONT"})
        step("synthetic student enrolled", enrolled.status_code in (200, 201) and enrolled.json().get("success"), enrolled.text[:120])
        s = c.post("/attendance/sessions", json={"class_id": cls["id"], "class_name": cls["name"], "subject": "Software Engineering", "room": "CR 1",
              "scheduled_date": now.date().isoformat(), "start_time": (now - timedelta(minutes=10)).time().isoformat(),
              "end_time": min(now + timedelta(minutes=50), now.replace(hour=23, minute=59)).time().isoformat()})
        s.raise_for_status(); sid = s.json()["id"]
        c.put(f"/attendance/sessions/{sid}/start").raise_for_status()
    mismatched = jpeg(now - timedelta(hours=5)); matching = jpeg(now)
    video = Path(tmp) / "lecture.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=5", "-pix_fmt", "yuv420p", str(video)], check=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        ctx = browser.new_context(**p.devices["Pixel 7"]); page = ctx.new_page()
        page.on("pageerror", lambda e: issues.append(["exception", str(e)]))
        page.on("console", lambda m: m.type == "error" and issues.append(["console", m.text]))
        page.on("response", lambda r: r.status >= 400 and issues.append(["http", r.status, urlsplit(r.url).path]))
        page.goto(base)
        page.get_by_label("Username, Teacher ID or email").fill("tch0001")
        page.locator("input[type=password]").fill(PW)
        page.locator("form button[type=submit]").click()
        page.locator("#main-content").wait_for()
        step("teacher signs in with Teacher ID (lower case)", True)
        if page.locator(".ui-dialog-viewport").count(): page.keyboard.press("Escape")
        nav = page.get_by_role("button", name="Photo attendance", exact=True)
        if not nav.first.is_visible():
            page.get_by_role("button", name="Open navigation").or_(page.get_by_role("button", name="Menu")).first.click()
        nav.first.click()
        page.get_by_role("combobox", name="Attendance session", exact=True).select_option(sid)
        chooser = page.get_by_label("Choose classroom photos")
        chooser.set_input_files(files=[{"name": "IMG_old.jpg", "mimeType": "image/jpeg", "buffer": mismatched}])
        dialog = page.get_by_role("dialog", name="Attendance verification warning")
        dialog.wait_for(timeout=60000)
        text = dialog.inner_text()
        step("mismatched photo opens the warning dialog", "Time mismatch" in text and "before the session started" in text, text.replace("\n", " | ")[:300])
        page.screenshot(path=OUT / "photo-warning-390.png")
        dialog.get_by_role("button", name="Request override").click()
        dialog.get_by_label("Why should this media count for this session?").fill("Taken in this lecture; the phone clock was wrong")
        dialog.get_by_role("button", name="Use with this reason").click()
        page.get_by_text("Override reason recorded").wait_for(timeout=10000)
        step("override reason recorded before confirming", True)
        page.get_by_role("button", name="Clear photos").click()
        chooser.set_input_files(files=[{"name": "IMG_now.jpg", "mimeType": "image/jpeg", "buffer": matching}])
        page.get_by_text("Verified", exact=True).first.wait_for(timeout=60000)
        step("matching photo shows Verified and no dialog", page.get_by_role("dialog").count() == 0)
        page.screenshot(path=OUT / "photo-verified-390.png", full_page=True)
        ctx.close()

        ctx = browser.new_context(viewport={"width": 1440, "height": 900}); page = ctx.new_page()
        page.on("pageerror", lambda e: issues.append(["exception", str(e)]))
        page.on("console", lambda m: m.type == "error" and issues.append(["console", m.text]))
        page.on("response", lambda r: r.status >= 400 and issues.append(["http", r.status, urlsplit(r.url).path]))
        page.goto(base)
        page.get_by_label("Username, Teacher ID or email").fill("TCH0001")
        page.locator("input[type=password]").fill(PW)
        page.locator("form button[type=submit]").click()
        page.locator("#main-content").wait_for()
        if page.locator(".ui-dialog-viewport").count(): page.keyboard.press("Escape")
        page.get_by_role("button", name="Photo attendance", exact=True).first.click()
        page.get_by_role("combobox", name="Attendance session", exact=True).select_option(sid)
        page.get_by_role("button", name="Video Attendance", exact=True).click()
        page.locator('input[type=file][accept^="video"]').set_input_files(str(video))
        page.get_by_role("button", name="Process Video Attendance").click()
        dialog = page.get_by_role("dialog", name="Attendance verification warning")
        dialog.wait_for(timeout=60000)
        step("video without capture time waits for a decision", "Metadata unavailable" in dialog.inner_text() and page.get_by_text("Waiting for your decision").count() > 0)
        page.screenshot(path=OUT / "video-warning-1440.png")
        dialog.get_by_role("button", name="Cancel upload").click()
        dialog.wait_for(state="detached", timeout=10000)
        step("cancel upload discards the waiting video", page.get_by_text("Waiting for your decision").count() == 0)
        browser.close()

step("no console errors, exceptions or unexpected HTTP errors", not issues, json.dumps(issues)[:600])
(OUT / "VERIFY_E2E.json").write_text(json.dumps({"browser": "Google Chrome (system) via Playwright; Pixel 7 emulation + 1440 desktop",
    "physical_device": False, "results": results, "issues": issues}, indent=2))
sys.exit(0 if all(r["passed"] for r in results) else 1)
