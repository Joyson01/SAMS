from playwright.sync_api import sync_playwright
import os
from uuid import uuid4

base = os.environ["SAMS_DEMO_URL"].rstrip("/")
name = "Study lab " + uuid4().hex[:8]
api = base + "/api/v1/whatscat/groups"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")

    def login(n, w):
        t = b.new_page(viewport=dict(width=w, height=850))
        t.set_default_timeout(5500)
        auth = t.request.post(
            base + "/api/v1/auth/login",
            data={"username_or_email": n, "password": n + "Preview24"},
        ).json()
        token = auth["access_token"]
        t.add_init_script(f"sessionStorage.setItem('sams_access_token',{token!r})")
        t.goto(base + "/?page=messages")
        return t, {"Authorization": "Bearer " + token}

    a, ha = login("mira", 1280)
    a.get_by_role("button", name="New group").click()
    a.get_by_label("Group name").fill(name)
    a.get_by_role("checkbox", name="Arjun Demo").check()
    a.get_by_role("checkbox", name="Only admins can send messages").check()
    a.get_by_role("button", name="Create group").click()
    a.get_by_text("Mira Demo created the group").first.wait_for()
    t, h = login("arjun", 390)
    t.locator("aside button").filter(has_text=name).first.click()
    t.get_by_text("Only admins can send messages.", exact=False).wait_for()
    assert not t.locator("textarea").count()
    g = next(
        group for group in t.request.get(api, headers=h).json() if group["name"] == name
    )
    url = api + "/" + g["id"]
    assert (
        t.request.post(url + "/messages", headers=h, data={"body": "Denied"}).status
        == 403
    )
    assert (
        t.request.post(url + "/manage", headers=h, data={"action": "open"}).status
        == 403
    )
    uid = next(
        x["id"]
        for x in a.request.get(url + "/members", headers=ha).json()
        if not x["admin"]
    )
    for action in ["promote", "demote", "remove"]:
        assert a.request.post(
            url + "/manage", headers=ha, data={"action": action, "target": uid}
        ).ok
        if action == "promote":
            assert t.request.post(
                url + "/messages", headers=h, data={"body": "Authorized"}
            ).ok
    assert t.request.get(url + "/messages", headers=h).status == 403
    print(
        "Group creation, restricted UI, posting, promotion, demotion and removal passed."
    )
