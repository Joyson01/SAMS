"""Audit responsive routes and populated layouts with disposable synthetic data.

Build the frontend and install Playwright, then run:
    python -m scripts.browser_layout_smoke OUTPUT_DIR

Set CHROME_CHANNEL=chrome to use an installed Chrome. Screenshots and the JSON
report go to OUTPUT_DIR. The test exits nonzero for layout or browser errors.
"""

import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import secrets
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import httpx
from playwright.sync_api import expect, sync_playwright

from scripts.browser_workspace_audit import ROLES, seed_accounts
from scripts.smoke_test import isolated_server

WIDTHS = (360, 390, 768, 1024, 1366, 1920)
PROBE = Path(__file__).with_name("browser_layout_probe.js").read_text()
CLASS = "LAYOUT STUDENT REGISTER GROUP B"
SUBJECT = "Applied Systems Engineering and Compiler Construction for Distributed Campus Applications"
FILENAME = "layout-reference-" + "LongFilenameWithoutSpaces" * 8 + ".txt"
STUDENT_NAME = "Synthetic Student Alexander"
STUDENT_SURNAME = "LongUnbrokenSurname" * 3


def seed_records(base, bootstrap, password):
    seed_accounts(base, bootstrap, password, names={
        role: f"Layout {role.title()} " + "ExtendedDisplayName" * 4 for role in ROLES
    })
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    with httpx.Client(base_url=base + "/api/v1", timeout=20) as client:
        def request(method, path, **kwargs):
            response = client.request(method, path, **kwargs)
            assert response.is_success, (path, response.status_code, response.text)
            return response.json() if response.content else None

        token = request("POST", "/auth/login", json={
            "username_or_email": "qa_admin", "password": password,
        })["access_token"]
        client.headers["Authorization"] = "Bearer " + token
        section = request("POST", "/classes", json={"name": CLASS, "department": "CS"})
        section_id = section["id"]
        users = request("GET", "/auth/users")
        faculty = next(user for user in users if user["role"] == "FACULTY")
        request("PUT", f"/teacher-assignments/{faculty['id']}", json={"class_ids": [section_id]})
        linked = next(student for student in request("GET", "/students")["items"] if student["roll_number"] == "QA1")
        request("PUT", f"/students/{linked['id']}", json={
            "first_name": STUDENT_NAME, "last_name": STUDENT_SURNAME,
            "class_name": CLASS, "section": section["section"],
        })
        for index in range(120):
            code = f"LAYOUT{index:03}"
            request("POST", "/students", json={
                "student_code": code, "roll_number": code, "first_name": f"Student {index:03}",
                "last_name": STUDENT_SURNAME if index in (0, 119) else "Fixture",
                "email": code.lower() + "@example.org", "department": "CS",
                "class_name": CLASS, "section": section["section"],
            })
        subject = request("POST", "/subjects", json={"code": "LAYOUT-CS", "name": SUBJECT, "department": "CS"})
        request("PUT", f"/classes/{section_id}", json={"assigned_subject_ids": [subject["id"]]})
        for start, end, label, kind in (
            ("09:00", "10:00", SUBJECT, "SUBJECT"), ("10:00", "10:15", "Short break", "BREAK"),
            ("10:15", "11:15", SUBJECT, "SUBJECT"),
        ):
            request("POST", f"/classes/{section_id}/timetable", json={
                "class_id": section_id, "day_of_week": today.strftime("%A"), "start_time": start, "end_time": end,
                "label": label, "entry_type": kind, "room": "Lecture hall 02" if kind == "SUBJECT" else None,
                "subject_id": subject["id"] if kind == "SUBJECT" else None,
            })
        session = request("POST", "/attendance/sessions", json={
            "class_id": section_id, "class_name": CLASS, "subject_id": subject["id"], "subject": SUBJECT,
            "room": "Lecture hall 02", "scheduled_date": today.isoformat(), "start_time": "09:00", "end_time": "10:00",
        })
        session_id = session["id"]
        request("PUT", f"/attendance/sessions/{session_id}/start")
        request("POST", "/attendance/manual", params={
            "session_id": session_id, "student_id": linked["id"], "status": "PRESENT",
        })
        request("POST", f"/classroom/{section_id}/messages", json={
            "body": "مراجعة الجدول الدراسي — " + "LongMessageWithoutSpaces" * 28,
        })
        request("POST", f"/classroom/{section_id}/attachments", files={
            "file": (FILENAME, b"Synthetic layout fixture.", "text/plain"),
        })
    return session_id


def login(page, base, role, password):
    page.goto(base + "/login")
    page.get_by_label("Username or email").fill("qa_" + role.lower())
    page.get_by_label("Password", exact=True).fill(password)
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.locator("#main-content").wait_for()


def open_group(page, base):
    page.goto(base + "/?page=messages")
    page.get_by_role("complementary", name="Conversations").get_by_role("button", name=CLASS + " Class group").click()
    page.get_by_role("button", name=f"Preview {FILENAME}").wait_for()


def inspect(page, width, label, output, screenshots):
    page.set_viewport_size({"width": width, "height": 900 if width >= 768 else 844})
    page.evaluate("document.fonts.ready")
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    issues = page.evaluate(PROBE, {"touch": width <= 390})
    file_name = None
    if screenshots:
        file_name = re.sub(r"[^a-z0-9-]+", "-", label.lower()).strip("-") + f"-{width}.png"
        page.screenshot(path=output / file_name, animations="disabled")
    return {"view": label, "width": width, "screenshot": file_name, **issues}


def verify_probe(browser):
    with browser.new_context(viewport={"width": 360, "height": 844}) as context:
        page = context.new_page()
        page.set_content("""
            <!doctype html>
            <div style="width:80px; overflow:hidden; white-space:nowrap">This text should be flagged as clipped.</div>
            <div title="Readable through the title" style="width:80px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis">Readable through the title</div>
            <div style="width:80px; overflow:auto; white-space:nowrap">This text is available in a scrolling container.</div>
            <button style="width:28px; height:24px">OK</button>
        """)
        result = page.evaluate(PROBE, {"touch": True})
        assert [issue["text"] for issue in result["clipped"]] == ["This text should be flagged as clipped."]
        assert [issue["label"] for issue in result["smallTargets"]] == ["OK"]
        page.evaluate("document.body.insertAdjacentHTML('beforeend', '<div style=width:500px>Overflow fixture</div>')")
        assert page.evaluate(PROBE, {})["overflow"] > 0


def audit_public_routes(browser, base, output, screenshots, browser_issues):
    rows = []
    with browser.new_context(viewport={"width": 360, "height": 844}, reduced_motion="reduce") as context:
        page = context.new_page()
        page.on("pageerror", lambda error: browser_issues.append(["Public", urlsplit(page.url).path, str(error)]))
        page.on("console", lambda message: browser_issues.append(["Public", urlsplit(page.url).path, message.text]) if message.type == "error" else None)
        for path, title in (("/login", "Sign in"), ("/register", "Create your account"), ("/setup", "Set up the first administrator")):
            page.goto(base + path)
            expect(page.get_by_role("heading", name=title)).to_be_visible()
            for width in WIDTHS:
                rows.append(inspect(page, width, title, output, screenshots))
    return rows


def audit_routes(browser, base, password, output, screenshots, browser_issues):
    rows = audit_public_routes(browser, base, output, screenshots, browser_issues)
    for role in ROLES:
        with browser.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce") as context:
            page = context.new_page()
            current = [role, "sign in"]

            def on_response(response):
                if response.status >= 400:
                    browser_issues.append([*current, response.status, urlsplit(response.url).path])

            page.on("pageerror", lambda error: browser_issues.append([*current, str(error)]))
            page.on("console", lambda message: browser_issues.append([*current, message.text]) if message.type == "error" else None)
            page.on("response", on_response)
            login(page, base, role, password)
            nav = page.get_by_role("navigation", name="Student navigation" if role == "STUDENT" else "Main navigation", exact=True)
            for name in nav.get_by_role("button").all_text_contents():
                current[1] = name
                page.set_viewport_size({"width": 1366, "height": 900})
                button = nav.get_by_role("button", name=name, exact=True)
                button.click()
                expect(button).to_have_attribute("aria-current", "page")
                page.wait_for_load_state("networkidle")
                if (role, name) == ("STUDENT", "My profile"):
                    expect(page.get_by_role("heading", name=STUDENT_NAME + " " + STUDENT_SURNAME)).to_be_visible()
                for width in WIDTHS:
                    rows.append(inspect(page, width, f"{role} {name}", output, screenshots))
    return rows


def audit_stress(browser, base, password, session_id, output, screenshots, browser_issues):
    rows = []
    for role in ("STUDENT", "ADMIN"):
        with browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce") as context:
            page = context.new_page()
            page.on("pageerror", lambda error: browser_issues.append([role, "stress", str(error)]))
            login(page, base, role, password)
            if role == "STUDENT":
                open_group(page, base)
                rows.append(inspect(page, 360, "Student chat long filename", output, screenshots))
                page.get_by_role("button", name=f"Preview {FILENAME}").click()
                expect(page.get_by_text("Synthetic layout fixture.", exact=True)).to_be_visible()
                rows.append(inspect(page, 360, "Student attachment preview", output, screenshots))
                page.keyboard.press("Escape")
                page.evaluate("document.documentElement.dir = 'rtl'")
                rows.append(inspect(page, 390, "Student chat RTL", output, screenshots))

                page.goto(base + "/?page=my-timetable")
                page.get_by_role("button", name="Full week").click()
                table = page.get_by_role("table", name="Weekly class periods")
                expect(table).to_be_visible()
                scroller = table.locator("..")
                assert scroller.evaluate("(el) => el.scrollWidth > el.clientWidth"), "Weekly grid should scroll inside its own panel."
                rows.append(inspect(page, 360, "Student full week grid", output, screenshots))
                page.evaluate("document.documentElement.dir = 'rtl'")
                scroller.evaluate("el => { el.scrollLeft = 0 }")
                rows.append(inspect(page, 390, "Student full week grid RTL", output, screenshots))

                open_group(page, base)
                page.evaluate("""() => {
                    for (const [side, size] of Object.entries({ top: 24, bottom: 22, start: 12, end: 16 })) {
                        document.documentElement.style.setProperty('--safe-' + side, size + 'px');
                    }
                }""")
                rows.append(inspect(page, 390, "Student chat with simulated safe areas", output, screenshots))
                visibility_label = page.get_by_text("Visible to everyone in your class", exact=True)
                assert visibility_label.evaluate("(el) => el.scrollWidth <= el.clientWidth")
                header = page.get_by_role("banner")
                dock_items = page.get_by_role("navigation", name="Student shortcuts").get_by_role("button")
                assert header.bounding_box()["y"] >= 24
                for item in dock_items.all():
                    rect = item.bounding_box()
                    assert rect["x"] >= 12 and rect["x"] + rect["width"] <= 390 - 16
                    assert rect["y"] + rect["height"] <= 844 - 22
                    item.click(trial=True)
                attach = page.get_by_role("button", name="Attach notes or a file", exact=False)
                composer = attach.bounding_box()
                dock = page.get_by_role("navigation", name="Student shortcuts").bounding_box()
                assert composer["y"] + composer["height"] <= dock["y"]
                attach.click(trial=True)

                cdp = context.new_cdp_session(page)
                cdp.send("Network.emulateNetworkConditions", {
                    "offline": False, "latency": 350, "downloadThroughput": 192000, "uploadThroughput": 96000,
                })
                page.goto(base + "/?page=student-overview", wait_until="domcontentloaded")
                expect(page.get_by_role("heading", name="Today’s timetable")).to_be_visible(timeout=30000)
                rows.append(inspect(page, 390, "Student overview slow network", output, screenshots))
            else:
                page.goto(base + f"/?page=attendance&session_id={session_id}")
                page.get_by_role("button", name="Manual roster").click()
                expect(page.get_by_role("heading", name="Class roster (121)")).to_be_visible()
                roster = page.get_by_label("Class roster records")
                rows.append(inspect(page, 360, "Admin roster 121 students", output, screenshots))
                roster.evaluate("el => { el.scrollTop = el.scrollHeight }")
                expect(roster.get_by_text(STUDENT_NAME + " " + STUDENT_SURNAME, exact=True)).to_be_visible()
                rows.append(inspect(page, 390, "Admin roster last row", output, screenshots))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--no-screenshots", action="store_true", help="Speed up local troubleshooting.")
    parser.add_argument("--only", choices=("routes", "stress"), help="Limit the run to one group of checks.")
    options = parser.parse_args()
    options.output.mkdir(parents=True, exist_ok=True)
    password = secrets.token_urlsafe(20) + "a1"
    browser_issues = []
    rows = []
    with isolated_server() as (base, bootstrap, _):
        session_id = seed_records(base, bootstrap, password)
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel=os.getenv("CHROME_CHANNEL") or None)
            try:
                verify_probe(browser)
                if options.only != "stress":
                    rows.extend(audit_routes(browser, base, password, options.output, not options.no_screenshots, browser_issues))
                if options.only != "routes":
                    rows.extend(audit_stress(browser, base, password, session_id, options.output, not options.no_screenshots, browser_issues))
            finally:
                browser.close()
    report = {"widths": WIDTHS, "browserIssues": browser_issues, "checks": rows}
    (options.output / "layout-report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
    failed = [row for row in rows if row["overflow"] or row["clipped"] or row["smallTargets"]]
    print(f"{len(rows)} layout checks, {len(failed)} with findings and {len(browser_issues)} browser errors.")
    return bool(failed or browser_issues)


if __name__ == "__main__":
    raise SystemExit(main())
