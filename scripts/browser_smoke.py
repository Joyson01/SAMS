"""Optional Playwright test using a file-backed fake camera, never real hardware.
Install test-only tooling: uv pip install --python .venv-verify/bin/python playwright
Then: .venv-verify/bin/python -m playwright install chromium
Run: .venv-verify/bin/python -m scripts.browser_smoke
"""
from argparse import ArgumentParser
import json
import os
from pathlib import Path
import re
import subprocess
from playwright.sync_api import sync_playwright
import httpx
from scripts.smoke_test import ROOT,isolated_server

def fill_account(page,username,email,name,password,token=None):
    page.get_by_label(re.compile('^username',re.I)).fill(username)
    page.get_by_label(re.compile('^email',re.I)).fill(email)
    page.get_by_label(re.compile('^full name',re.I)).fill(name)
    page.locator('#auth-password').fill(password)
    if token:page.get_by_label(re.compile('^bootstrap token',re.I)).fill(token)
    page.get_by_role('button',name='Create account',exact=True).click()

def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "docs")
    args = parser.parse_args()
    screenshots=args.output_dir/'screenshots';screenshots.mkdir(parents=True,exist_ok=True)
    with isolated_server() as (base,token,tmp):
        video=tmp/'face.y4m'
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-loop','1','-i',str(ROOT/'tests/fixtures/synthetic_face_front.jpg'),'-vf','scale=640:480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2','-r','5','-t','4','-pix_fmt','yuv420p',str(video)],check=True)
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,channel=os.environ.get('PLAYWRIGHT_CHANNEL'),args=['--use-fake-device-for-media-stream',f'--use-file-for-fake-video-capture={video}'])
            context=browser.new_context(viewport={'width':1440,'height':1000},permissions=['camera'])
            page=context.new_page();page.set_default_timeout(30000)
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('dialog',lambda d:d.accept())
            page.goto(base+'/register')
            fill_account(page,'browser_student','browser-student@example.com','Browser Student','BrowserPass123')
            page.get_by_role('heading',name='Student overview',exact=True).wait_for()
            page.goto(base+'/?page=student-profile')
            page.get_by_role('heading',name='My profile',exact=True).wait_for()
            page.get_by_label(re.compile('profile menu', re.I)).click()
            page.locator('header details[open]').get_by_role('button',name='Sign out',exact=True).click()
            page.get_by_role('dialog').get_by_role('button',name='Sign out',exact=True).click()
            page.get_by_role('heading',name='Sign in',exact=True).wait_for()
            page.goto(base+'/setup')
            fill_account(page,'browser_admin','browser-admin@example.com','Browser Administrator','BrowserPass123',token)
            page.get_by_role('heading',name='Admin dashboard',exact=True).wait_for()
            access=page.evaluate("sessionStorage.getItem('sams_access_token')")
            with httpx.Client(base_url=base+'/api/v1',headers={'Authorization':'Bearer '+access},timeout=30) as c:
                r=c.post('/classes',json={'name':'BROWSER-A','department':'CS'});assert r.status_code==201,r.text
                r=c.post('/students',json=dict(student_code='BROWSER1',roll_number='BROWSER1',first_name='Browser',last_name='Face',email='browser-face@example.com',department='CS',class_name='BROWSER-A'));assert r.status_code==201,r.text
                sid=r.json()['id']
                r=c.post('/students',json=dict(student_code='BROWSER2',roll_number='BROWSER2',first_name='Other',last_name='Student',email='browser-other@example.com',department='CS',class_name='BROWSER-A'));assert r.status_code==201,r.text
                other_id=r.json()['id']
                account=next(u for u in c.get('/auth/users').json() if u['username']=='browser_student')
                assert c.put(f"/auth/users/{account['id']}/student",json={'roll_number':'BROWSER1','student_code':'BROWSER1'}).status_code==200
                for fixture_id in (sid, other_id):
                    assert c.post(f'/student-profiles/{fixture_id}/consent',json={'accepted':True}).status_code==200
            page.goto(base+f'/mobile-enrollment?student_id={sid}')
            page.get_by_role('heading',name='Face enrollment').wait_for()
            page.get_by_label('Auto-capture after 1 second of valid pose').uncheck()
            page.get_by_role('button',name='Start camera',exact=True).click()
            page.get_by_role('status').filter(has_text='Hold still').wait_for()
            page.locator('select').first.select_option(other_id)
            page.get_by_text('0/1',exact=True).wait_for()
            page.get_by_role('button',name='Capture / retake current pose',exact=True).click()
            page.wait_for_timeout(700)
            with httpx.Client(base_url=base+'/api/v1',headers={'Authorization':'Bearer '+access}) as c:
                assert c.get(f'/students/{other_id}/enroll/status').json()['sample_count']==0, 'Previous student frame was incorrectly saved for new student'
            page.locator('select').first.select_option(sid)
            page.get_by_label('Auto-capture after 1 second of valid pose').check()
            page.get_by_role('button',name='Start camera',exact=True).click()
            page.get_by_role('button',name='Open Recognition Test',exact=True).wait_for(timeout=60000)
            page.screenshot(path=str(screenshots/'enrollment.png'),full_page=True)
            page.get_by_role('button',name='Open Recognition Test',exact=True).click()
            page.get_by_role('heading',name='Recognition test',exact=True).wait_for()
            page.get_by_role('button',name='Start camera',exact=True).click()
            page.get_by_text('1 matched out of 1 detected',exact=True).wait_for(timeout=60000)
            page.get_by_text('Browser Face',exact=True).wait_for()
            page.screenshot(path=str(screenshots/'recognition.png'),full_page=True)
            page.get_by_role('button',name='Stop camera',exact=True).click()
            assert page.locator('video').evaluate('(v) => v.srcObject === null')
            cdp=context.new_cdp_session(page)
            cdp.send('Browser.setPermission',{'permission':{'name':'camera'},'setting':'denied','origin':base,'browserContextId':cdp.send('Target.getTargetInfo')['targetInfo']['browserContextId']})
            page.get_by_role('button',name='Start camera',exact=True).click()
            page.get_by_text('Camera permission denied. Allow camera access in your browser settings.',exact=True).wait_for()
            assert page.locator('video').evaluate('(v) => v.srcObject === null')
            page.get_by_role('button',name='Retry camera',exact=True).wait_for()
            cdp.send('Browser.setPermission',{'permission':{'name':'camera'},'setting':'granted','origin':base,'browserContextId':cdp.send('Target.getTargetInfo')['targetInfo']['browserContextId']})
            page.get_by_role('button',name='Retry camera',exact=True).click()
            page.get_by_role('button',name='Stop camera',exact=True).wait_for()
            page.get_by_text('1 matched out of 1 detected',exact=True).wait_for(timeout=60000)
            page.get_by_text('Browser Face',exact=True).wait_for()
            page.get_by_role('button',name='Stop camera',exact=True).click()
            page.set_viewport_size({'width':390,'height':844})
            page.screenshot(path=str(screenshots/'recognition-mobile.png'),full_page=True)
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
            student_context=browser.new_context(viewport={'width':390,'height':844})
            student_page=student_context.new_page()
            student_page.on('pageerror',lambda e:errors.append(str(e)))
            student_page.goto(base+'/login')
            student_page.get_by_label('Username or email').fill('browser_student')
            student_page.locator('#auth-password').fill('BrowserPass123')
            student_page.get_by_role('button',name='Sign in',exact=True).click()
            student_page.get_by_role('button',name='Open navigation',exact=True).click()
            student_page.get_by_role('button',name='My profile',exact=True).click()
            student_page.get_by_role('button',name='Edit profile',exact=True).click()
            student_page.get_by_label('Alternate email',exact=True).fill('alternate@example.edu')
            student_page.get_by_role('button',name='Save changes',exact=True).click()
            student_page.get_by_text('Profile saved.',exact=True).wait_for()
            student_page.reload()
            student_page.get_by_text('alternate@example.edu',exact=True).wait_for()
            student_page.screenshot(path=str(screenshots/'student-profile-mobile.png'),full_page=True)
            assert student_page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            student_page.get_by_role('button',name='Test recognition',exact=True).click()
            student_page.get_by_role('dialog').wait_for()
            student_page.keyboard.press('Escape')
            student_page.get_by_role('button',name='Remove face data',exact=True).click()
            student_page.get_by_role('dialog').get_by_role('button',name='Remove face data',exact=True).click()
            student_page.get_by_role('button',name='Register face',exact=True).wait_for()
            student_context.close()
            assert not errors,errors
            browser.close()
    result={'result':'PASS','checks':['student registration','student login/profile','logout','admin bootstrap/login','synthetic-image fake webcam enrollment','live matched name','switching student clears captured frame','camera stop releases stream','denied camera permission shows recovery instructions and Retry; permission grant restores verified recognition','390px viewport has no horizontal overflow','linked student profile edit survives reload','student recognition dialog closes with Escape','student withdrawal removes saved face data','no browser JS errors'], 'enrollment_poses_tested':['FRONT'],'camera':'Chromium fake camera file; no physical webcam used'}
    (args.output_dir/'BROWSER_RESULT.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2))

if __name__=='__main__':main()
