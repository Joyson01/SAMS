"""Browser E2E for chat uploads on a disposable server (synthetic accounts only).

Run: python -m scripts.browser_upload_e2e OUTPUT_DIR  (needs Playwright and installed Chrome).
Covers a Unicode PDF with an empty MIME type, an oversized file, an empty file, a ~30 MB
phone photo (resized in the browser), and desktop drag-and-drop. Uses Playwright device
emulation only: it is not a physical-device test.
"""
import io, json, secrets, sys, time
from pathlib import Path
from urllib.parse import urlsplit
import httpx, numpy as np, cv2
from playwright.sync_api import sync_playwright
from scripts.smoke_test import isolated_server

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
PW = "Qa-" + secrets.token_hex(6)

def seed(base, token):
    with httpx.Client(base_url=base + "/api/v1") as c:
        admin = {"username": "qa_admin", "full_name": "QA Admin", "email": "qa_admin@example.com", "password": PW, "role": "ADMIN"}
        c.post("/auth/bootstrap-admin", json={**admin, "bootstrap_token": token}).raise_for_status()
        r = c.post("/auth/login", json={"username_or_email": "qa_admin", "password": PW}); r.raise_for_status()
        c.headers["Authorization"] = "Bearer " + r.json()["access_token"]
        sec = c.post("/classes", json={"name": "QA class", "department": "CS"}); sec.raise_for_status(); sec = sec.json()
        for i in (1, 2):
            acct = {"username": f"qa_s{i}", "full_name": f"Test Student{i}", "email": f"qa_s{i}@example.com", "password": PW, "role": "STUDENT"}
            u = c.post("/auth/users", json=acct); u.raise_for_status()
            link = {"student_code": f"QA{i}", "roll_number": f"QA{i}"}
            c.post("/students", json={**link, "first_name": "Test", "last_name": f"Student{i}", "department": sec["department"],
                                       "class_name": sec["name"], "section": sec["section"], "email": acct["email"]}).raise_for_status()
            c.put("/auth/users/" + u.json()["id"] + "/student", json=link).raise_for_status()

def big_photo():
    rng = np.random.default_rng(1)
    img = rng.integers(0, 255, (4000, 6000, 3), dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 97]); assert ok
    return buf.tobytes()

results, issues, uploads = [], [], []
def step(name, ok, detail=""):
    results.append({"step": name, "passed": bool(ok), "detail": detail}); print(("PASS " if ok else "FAIL ") + name, detail)

with isolated_server() as (base, token, tmp):
    seed(base, token)
    photo = big_photo(); print("photo MB", round(len(photo) / 2**20, 1))
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        dev = p.devices["Pixel 7"]
        ctx = browser.new_context(**dev); page = ctx.new_page()
        page.on("pageerror", lambda e: issues.append(["exception", str(e)]))
        page.on("console", lambda m: m.type == "error" and issues.append(["console", m.text]))
        def on_resp(r):
            path = urlsplit(r.url).path
            if "/attachments" in path and r.request.method == "POST": uploads.append([r.status, path])
            elif r.status >= 400: issues.append(["http", r.status, path])
        page.on("response", on_resp)
        page.goto(base)
        page.locator("input:not([type=password])").first.fill("qa_s1")
        page.locator("input[type=password]").fill(PW)
        page.locator("form button[type=submit]").click()
        page.locator("#main-content").wait_for()
        dlg = page.locator(".ui-dialog-viewport")
        if dlg.count(): page.keyboard.press("Escape")
        wc = page.get_by_role("button", name="WhatsCat", exact=True)
        if not wc.first.is_visible():
            page.get_by_role("button", name="Open navigation").or_(page.get_by_role("button", name="Menu")).first.click()
        wc.first.click()
        page.get_by_role("button", name="Test Student2").first.click()
        page.get_by_role("log", name="Messages").wait_for()
        inp = page.locator('input[type=file][multiple]')
        attach_btn = page.get_by_role("button", name="Attach notes or a file up to 10 MB")
        step("attach button shows configured limit", attach_btn.count() == 1)
        def wait_idle():
            page.wait_for_function("() => !document.querySelector('button[aria-label^=\"Attach notes\"]').disabled", timeout=120000)
        # 1. Unicode-named PDF with empty MIME type (common for Android providers)
        name1 = "नोट्स – résumé (1).pdf"
        n = len(uploads)
        inp.set_input_files(files=[{"name": name1, "mimeType": "", "buffer": b"%PDF-1.4\n" + b"0" * 200_000 + b"\n%%EOF"}])
        wait_idle(); page.get_by_text(name1).first.wait_for(timeout=20000)
        step("unicode PDF, empty MIME uploads", uploads[n:] and uploads[-1][0] in (200, 201), str(uploads[n:]))
        # 2. 11 MB non-image -> clear client message, no request
        n = len(uploads)
        inp.set_input_files(files=[{"name": "lecture-notes.zip", "mimeType": "application/zip", "buffer": b"\0" * (11 * 2**20)}])
        wait_idle()
        alert = page.get_by_role("alert").first.inner_text(timeout=10000)
        step("11 MB file rejected with clear message", "10 MB or less" in alert and len(uploads) == n, alert)
        # 3. empty file
        inp.set_input_files(files=[{"name": "empty.txt", "mimeType": "text/plain", "buffer": b""}])
        wait_idle()
        alert = page.get_by_role("alert").first.inner_text(timeout=10000)
        step("empty file explained", "empty" in alert.lower(), alert)
        # 4. 28 MB phone photo -> resized client-side, then uploaded
        n = len(uploads); t0 = time.time()
        inp.set_input_files(files=[{"name": "IMG_20261210_101500.jpg", "mimeType": "image/jpeg", "buffer": photo}])
        wait_idle()
        step(f"{len(photo)/2**20:.0f} MB photo resized and uploaded", uploads[n:] and uploads[-1][0] in (200, 201),
             f"{uploads[n:]} in {time.time()-t0:.1f}s")
        page.screenshot(path=OUT / "mobile-chat-after-uploads.png")
        ctx.close()
        # 5. Desktop drag-and-drop
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}); page = ctx.new_page()
        page.on("pageerror", lambda e: issues.append(["exception", str(e)]))
        page.on("console", lambda m: m.type == "error" and issues.append(["console", m.text]))
        page.on("response", on_resp)
        page.goto(base)
        page.locator("input:not([type=password])").first.fill("qa_s2")
        page.locator("input[type=password]").fill(PW)
        page.locator("form button[type=submit]").click()
        page.locator("#main-content").wait_for()
        if page.locator(".ui-dialog-viewport").count(): page.keyboard.press("Escape")
        page.get_by_role("button", name="WhatsCat", exact=True).first.click()
        page.get_by_role("button", name="Test Student1").first.click()
        page.get_by_role("log", name="Messages").wait_for()
        n = len(uploads)
        target = page.locator('section[aria-label="Private conversation"]')
        dt = page.evaluate_handle("() => { const d = new DataTransfer(); d.items.add(new File(['dropped notes'], 'dropped – notes.txt', {type:'text/plain'})); return d; }")
        target.dispatch_event("dragover", {"dataTransfer": dt})
        overlay = page.get_by_text("Drop to attach · up to 10 MB each").is_visible()
        with page.expect_response(lambda r: "/attachments" in r.url and r.request.method == "POST", timeout=30000):
            target.dispatch_event("drop", {"dataTransfer": dt})
        page.get_by_role("log", name="Messages").get_by_text("dropped – notes.txt").first.wait_for(timeout=20000)
        step("desktop drag-and-drop uploads", overlay and uploads[n:] and uploads[-1][0] in (200, 201), f"overlay={overlay} {uploads[n:]}")
        step("earlier mobile uploads visible to peer", page.get_by_text(name1).count() > 0)
        page.screenshot(path=OUT / "desktop-chat-after-drop.png")
        browser.close()

bad = [i for i in issues if not (i[0] == "http" and i[1] in (401,))]
step("no console errors / exceptions / unexpected HTTP errors", not bad, json.dumps(bad)[:800])
(OUT / "UPLOAD_E2E.json").write_text(json.dumps({"browser": "Google Chrome (system), Playwright emulation; Pixel 7 + 1440 desktop",
    "physical_device": False, "results": results, "issues": issues, "uploads": uploads}, indent=2, ensure_ascii=False))
sys.exit(0 if all(r["passed"] for r in results) else 1)
