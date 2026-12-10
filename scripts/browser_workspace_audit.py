"""Audit every role's navigation against a disposable local backend and built frontend.

Run python -m scripts.browser_workspace_audit OUTPUT_DIR. Set AXE_CORE_PATH to
an axe-core browser bundle to include automated WCAG checks. Set CHROME_CHANNEL
to select installed Chrome instead of Playwright's bundled Chromium.
"""

import argparse
import json
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from playwright.sync_api import sync_playwright

from scripts.smoke_test import isolated_server

WIDTHS = (320, 375, 390, 430, 768, 1024, 1280, 1440, 1920)
ROLES = ("ADMIN", "FACULTY", "HOD", "STUDENT", "OPERATOR")
AXE_AUDIT = """async () => (await axe.run(document, {
  runOnly: {type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
})).violations.map(v => ({id:v.id, impact:v.impact, nodes:v.nodes.map(n=>n.target)}))"""


def seed_accounts(base, token, password, *, names=None):
    with httpx.Client(base_url=base + "/api/v1") as client:
        for role in ROLES:
            username = "qa_" + role.lower()
            account = {
                "username": username,
                "full_name": (names or {}).get(role, "Review " + role.title()),
                "email": username + "@example.com",
                "password": password,
                "role": role,
            }
            if role == "ADMIN":
                client.post(
                    "/auth/bootstrap-admin", json={**account, "bootstrap_token": token}
                ).raise_for_status()
                response = client.post(
                    "/auth/login",
                    json={"username_or_email": username, "password": password},
                )
                response.raise_for_status()
                client.headers["Authorization"] = (
                    "Bearer " + response.json()["access_token"]
                )
                response = client.post(
                    "/classes", json={"name": "Review class", "department": "CS"}
                )
                response.raise_for_status()
                section = response.json()
            else:
                if role == "HOD":
                    account["department"] = "CS"
                created = client.post("/auth/users", json=account)
                created.raise_for_status()
                if role == "STUDENT":
                    link = {"student_code": "QA1", "roll_number": "QA1"}
                    client.post(
                        "/students",
                        json={
                            **link,
                            "first_name": "Review",
                            "last_name": "Student",
                            "department": section["department"],
                            "class_name": section["name"],
                            "section": section["section"],
                            "email": account["email"],
                        },
                    ).raise_for_status()
                    client.put(
                        "/auth/users/" + created.json()["id"] + "/student", json=link
                    ).raise_for_status()


def check_session_recovery(page, base):
    """Interrupt session verification on reload, then restore the real API."""
    page.route(
        "**/auth/me", lambda route: route.fulfill(status=503, body="Unavailable")
    )
    page.reload()
    page.get_by_role("heading", name="Couldn’t check your session").wait_for()
    assert page.evaluate("Boolean(sessionStorage.getItem('sams_access_token'))")
    page.unroute("**/auth/me")
    page.get_by_role("button", name="Try again").click()
    page.locator("#main-content").wait_for()
    page.route(
        "**/auth/me",
        lambda route: route.fulfill(status=401, body="Session check required"),
    )
    page.route(
        "**/auth/refresh", lambda route: route.fulfill(status=503, body="Unavailable")
    )
    page.reload()
    page.get_by_role("heading", name="Couldn’t check your session").wait_for()
    assert page.evaluate("Boolean(sessionStorage.getItem('sams_refresh_token'))")
    page.unroute("**/auth/me")
    page.unroute("**/auth/refresh")
    page.get_by_role("button", name="Try again").click()
    page.locator("#main-content").wait_for()
    # Revoke this disposable session using the ordinary sign-out API.
    response = page.evaluate("""async () => (await fetch('/api/v1/auth/logout', {
      method:'POST',headers:{Authorization:'Bearer '+sessionStorage.getItem('sams_access_token')}
    })).status""")
    assert response in (200, 204), response
    page.goto(base)
    page.get_by_text("Your session expired. Please sign in again.").wait_for()
    assert page.evaluate("sessionStorage.getItem('sams_access_token') === null")


def audit(base, output, password):
    issues = []
    rows = []
    metrics = {}
    axe_path = os.getenv("AXE_CORE_PATH")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            channel=os.getenv("CHROME_CHANNEL") or None
        )
        for role in ROLES:
            context = browser.new_context(
                viewport={"width": 1440, "height": 900}, reduced_motion="reduce"
            )
            page = context.new_page()
            page.add_init_script("""window.labMetrics={lcp:null,cls:0,longestInteraction:null};
              for(const [type,key] of [['largest-contentful-paint','lcp'],['layout-shift','cls'],['event','longestInteraction']]){
                new PerformanceObserver(list=>{for(const e of list.getEntries()){
                  if(key==='cls'){if(!e.hadRecentInput)labMetrics.cls+=e.value}
                  else if(key==='lcp'){labMetrics.lcp=e.startTime}
                  else if(e.interactionId){labMetrics[key]=Math.max(labMetrics[key]||0,e.duration)}
                }}).observe({type,buffered:true,durationThreshold:16});
              }""")
            current = [role, "Sign in"]
            page.on(
                "pageerror",
                lambda e, current=current: issues.append(
                    [*current, "exception", str(e)]
                ),
            )

            def on_console(msg, current=current):
                if msg.type == "error":
                    issues.append([*current, "console", msg.text])

            def on_response(response, current=current):
                if response.status >= 400:
                    issues.append(
                        [*current, "http", response.status, urlsplit(response.url).path]
                    )

            page.on("console", on_console)
            page.on("response", on_response)
            page.goto(base)
            page.locator("input:not([type=password])").first.fill("qa_" + role.lower())
            page.locator("input[type=password]").fill(password)
            page.locator("form button[type=submit]").click()
            page.locator("#main-content").wait_for()
            nav_name = "Student navigation" if role == "STUDENT" else "Main navigation"
            nav = page.get_by_role("navigation", name=nav_name)
            labels = nav.get_by_role("button").all_text_contents()
            assert labels, role
            if axe_path:
                page.add_script_tag(path=axe_path)
            for idx, label in enumerate(labels):
                current[1] = label
                page.set_viewport_size({"width": 1440, "height": 900})
                button = nav.get_by_role("button", name=label, exact=True)
                # Optional prompts (e.g. the student face-setup reminder) open after data loads;
                # close any open dialog the way a user would before navigating.
                dialog = page.locator(".ui-dialog-viewport")
                if dialog.count():
                    page.keyboard.press("Escape")
                    dialog.first.wait_for(state="detached")
                button.click()
                page.wait_for_load_state("networkidle")
                assert button.get_attribute("aria-current") == "page", (role, label)
                row = {"role": role, "page": label, "widths": {}, "issues": []}
                for width in WIDTHS:
                    page.set_viewport_size(
                        {"width": width, "height": 900 if width >= 768 else 812}
                    )
                    page.evaluate(
                        "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"
                    )
                    row["widths"][width] = page.evaluate(
                        "document.documentElement.scrollWidth - innerWidth"
                    )
                    if idx == 0 and width in (375, 768, 1440):
                        page.screenshot(path=output / f"{role.lower()}-{width}.png")
                if axe_path:
                    row["issues"] = page.evaluate(AXE_AUDIT)
                    page.set_viewport_size({"width": 375, "height": 812})
                    page.get_by_role("button", name="Switch to dark mode").click()
                    row["issues"] += page.evaluate(AXE_AUDIT)
                    page.get_by_role("button", name="Switch to light mode").click()
                rows.append(row)
                metrics[role] = page.evaluate("window.labMetrics")
                (output / "workspace-audit.json").write_text(
                    json.dumps(
                        {
                            "routes": rows,
                            "browserIssues": issues,
                            "labMetrics": metrics,
                        },
                        indent=2,
                    )
                )
            if role == "ADMIN":
                # These two checks deliberately provoke 503/401 responses.
                page.remove_listener("console", on_console)
                page.remove_listener("response", on_response)
                check_session_recovery(page, base)
            context.close()
        browser.close()
    return bool(issues or any(r["issues"] or any(r["widths"].values()) for r in rows))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with isolated_server() as (base, token, _):
        password = secrets.token_urlsafe(20) + "a1"
        seed_accounts(base, token, password)
        return audit(base, args.output, password)


if __name__ == "__main__":
    raise SystemExit(main())
