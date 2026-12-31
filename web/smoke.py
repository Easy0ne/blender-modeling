"""Run a single-file browser test using Chromium with fully intercepted requests."""
import json
from pathlib import Path
import shutil
import sys

from playwright.sync_api import sync_playwright

page_path = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'private/v14/home.html')
errors, requests = [], []


def intercept(route):
    requests.append(route.request.url)
    if route.request.url == 'http://127.0.0.1/':
        route.fulfill(path=page_path)
    else:
        route.abort()


with sync_playwright() as runner:
    browser = runner.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=['--enable-unsafe-swiftshader'],
    )
    tab = browser.new_page(viewport={'width': 1120, 'height': 740}, accept_downloads=True, device_scale_factor=.75)
    tab.set_default_timeout(60000)
    tab.set_default_navigation_timeout(180000)
    tab.on("pageerror", lambda err: errors.append(str(err)))
    tab.route("**/*", intercept)
    tab.goto('http://127.0.0.1/')
    assert tab.evaluate("getComputedStyle(document.body).display === 'flex'")
    assert tab.locator('#stage canvas').evaluate("e => getComputedStyle(e).position === 'absolute'")
    data = json.loads(tab.locator('#data').text_content())
    furniture = [g for g in data['groups'] if g['kind'] == 'furniture']
    assert tab.locator('#list button:visible').count() == len(furniture) > 0
    tab.click('#settings')
    tab.select_option('#quality', 'fast')
    if data.get('balcony'):
        assert not tab.is_checked('#balcony')
        tab.click('#balcony')
        tab.locator('#depth').fill('150')
        assert '150 cm' in tab.inner_text('#studyNote')
        tab.click('#balcony')
        assert not tab.is_visible('#studyNote')
    tab.click('#viewDone')
    detail = next((v for v in data.get('views', []) if v.get('follow')), None)
    if detail:
        owner = next(i for i, g in enumerate(furniture) if g['id'] == detail['follow'])
        tab.locator('#list button:visible').nth(owner).click()
        tab.locator('#detailViews button:visible').first.click()
        assert tab.locator('#viewpoint option:checked').inner_text() == detail['name']
        tab.click('#settings')
        assert tab.is_hidden('#calibration') and tab.is_disabled('#undo')
        tab.click('#viewDone')
        tab.click('#clear')
        assert tab.is_hidden('#detailViews')
    if any(view.get('anchor') for view in data.get('views', [])):
        tab.click('[data-view=seat]')
        tab.click('#settings')
        tab.locator('#seatHeight').fill('118')
        assert tab.inner_text('#eyeText') == '118 cm'
        tab.locator('#fov').fill('47')
        assert tab.inner_text('#fovText') == '47°'
        tab.keyboard.press('Escape')
        assert not tab.is_visible('#lookPanel') and tab.is_disabled('#undo')
    if data['room'].get('orientation'):
        tab.click('[data-view=inside]')
        if len(data.get('views',[]))>1:
            index = str(len(data['views'])-1)
            tab.select_option('#viewpoint', index)
        for preset in ('sunLeft', 'sunFront', 'sunRight'):
            tab.select_option('#illumination', preset)
            assert tab.is_visible('#sunInfo')
            if len(data.get('views',[]))>1:
                assert tab.input_value('#viewpoint') == index
        original_angle=tab.input_value('#altitude')
        tab.locator('#altitude').fill('19')
        assert tab.inner_text('#sunAngle') == '19°'
        tab.fill('#diffusion','65')
        assert tab.inner_text('#softAmount') == '65%'
        tab.fill('#diffusion','100')
        assert '仅漫射' in tab.inner_text('#sunInfo')
        tab.click('#sunReset')
        assert tab.input_value('#diffusion') == '0'
        assert tab.input_value('#altitude') == original_angle
        tab.click('[data-view=overview]')
    for preset in ('day','warm','evening'):
        tab.select_option('#illumination', preset)
        assert tab.get_attribute('#stage','data-light') == preset
    tab.click('[data-view=roam]')
    assert tab.is_visible('#roamMap') and not tab.is_visible('aside')
    pos = tab.locator('#bearing')
    start = pos.get_attribute('style')
    tab.keyboard.press('e')
    tab.wait_for_function("s=>document.getElementById('bearing').getAttribute('style')!==s",arg=start)
    tab.select_option('#eyeLevel','1130')
    tab.keyboard.press('Escape')
    assert tab.is_visible('aside') and tab.is_disabled('#undo')
    assert not tab.is_visible('#padMove') and not tab.is_visible('#roamMap')
    if data.get('checks'):
        tab.click('#survey')
        for i, item in enumerate(data['checks']):
            if 'measured' in item:
                tab.locator('#targets button').nth(i).click()
                assert float(tab.input_value('#actual')) == item['measured']
        tab.locator('#targets button').first.click()
        tab.select_option('#units', '10')
        tab.fill('#actual', '42.5')
        tab.click('#record')
        tab.select_option('#units','1')
        assert tab.input_value('#actual') == '425'
        assert tab.locator('#diagram svg circle').count() == 2
        tab.keyboard.press('Escape')
    assert tab.is_disabled('#undo')
    if data.get('finishBook'):
        tab.click('#decorate')
        tab.locator('#styles button').first.click()
        tab.click('#finishBase')
        assert tab.is_disabled('#applyFinish')
        tab.click('#finishTrial')
        tab.click('#applyFinish')
        assert tab.locator('#decorate.active').count() == 1
        tab.click('#undo')
        assert tab.is_disabled('#undo') and tab.locator('#decorate.active').count() == 0
    tab.locator('[data-view=plan]').click()
    if data.get('demo') and data.get('axes'):
        tab.locator('#list button:visible').nth(1).click()
        tab.click('#position')
        assert tab.is_disabled('#applyPosition')
        tab.fill('#offsetY', '123')
        tab.fill('#offsetX', '100')
        assert tab.is_disabled('#applyPosition') and '重叠' in tab.inner_text('#positionFeedback')
        tab.fill('#offsetY', '1750')
        tab.select_option('#positionUnits', '10')
        assert float(tab.input_value('#offsetX')) == 10
        tab.click('#applyPosition')
        assert tab.input_value('#px') == '750' and tab.input_value('#py') == '2100'
        tab.click('#undo')
        assert tab.input_value('#px') == '2100' and tab.is_disabled('#undo')
        tab.click('#arrange')
        assert tab.is_checked('#members input[value="demo-table"]')
        tab.fill('#moveX', '110')
        tab.click('#applyGroup')
        assert tab.input_value('#px') == '2210'
        tab.click('#undo')
        assert tab.input_value('#px') == '2100' and tab.is_disabled('#undo')
        tab.click('#audit')
        assert tab.locator('#auditList button').count() == 1
        assert '可全开' in tab.inner_text('#auditList')
        tab.keyboard.press('Escape')
    tab.click('#walk')
    assert tab.is_visible('#passage')
    tab.select_option('#width', '900')
    if data.get('demo') and data.get('routes'):
        tab.click('#routes')
        assert tab.is_visible('#routeDialog') and tab.input_value('#routeWidth') == '90'
        assert tab.locator('#routeOptions button').count() == 3
        box = tab.locator('#routePlan').bounding_box()
        assert abs(box['width'] / box['height'] - data['room']['width'] / data['room']['length']) < .01
        tab.locator('#routeOptions button').last.click()
        tab.click('#tryRoute')
        assert tab.input_value('#px') == '3420'
        tab.click('#undo')
        assert tab.input_value('#px') == '2100' and tab.is_disabled('#undo')
    tab.click('#walk')
    assert not tab.is_visible('#passage')
    tab.click('#magnet')
    assert tab.get_attribute('#magnet', 'aria-pressed') == 'true'
    tab.click('#magnet')
    if tab.is_visible('#bed'):
        tab.click('#bed')
        assert tab.is_visible('#check')
        before = [tab.input_value(i) for i in ('#px', '#py')]
        if data.get('demo'):
            assert tab.is_visible('#resolve')
        if tab.is_visible('#resolve'):
            tab.click('#resolve')
            assert [tab.input_value(i) for i in ('#px', '#py')] != before
            assert tab.is_visible('#range') and tab.locator('#steps strong').count() == 4
            assert tab.locator('button.active.conflict').count() == 0
            tab.click('#undo')
            assert [tab.input_value(i) for i in ('#px', '#py')] == before
            assert tab.is_visible('#resolve')
        tab.click('#bed')
        assert tab.get_attribute('#bed', 'aria-pressed') == 'false'
    for kind in ('prop', 'joint'):
        members = [g for g in data['groups'] if g['kind'] == kind]
        if not members:
            continue
        tab.click(f'[data-kind={kind}]')
        options = tab.locator('#list button:visible')
        assert options.count() == len(members)
        if kind == 'prop':
            for i, prop in enumerate(members):
                if prop.get('parent'):
                    options.nth(i).click()
                    assert tab.input_value('#surface') == prop['parent']
                    tab.click('#detach')
                    assert tab.is_disabled('#detach')
                    tab.click('#undo')
                    assert tab.input_value('#surface') == prop['parent']
                    break
        else:
            options.first.click()
            tab.click('[data-open=".5"]')
            assert tab.input_value('#openAmount') == '50'
            tab.click('#undo')
            assert tab.input_value('#openAmount') == '0'
        tab.click('[data-kind=furniture]')
    tab.locator('#list button:visible').first.click()
    field = tab.locator('#px')
    origin = float(field.input_value())
    field.fill('-5000')
    field.blur()
    assert tab.is_visible('#check.warning') and tab.is_visible('#list .conflict')
    tab.click('#undo')
    assert float(field.input_value()) == origin
    field.fill(str(origin + 110))
    field.blur()
    tab.click('#undo')
    assert float(field.input_value()) == origin
    tab.click('#redo')
    assert float(field.input_value()) == origin + 110
    tab.click('#ccw')
    tab.click('#save')
    tab.fill('#name', 'Test')
    tab.click('#nameForm .solid')
    tab.click('#plans')
    with tab.expect_download() as download:
        tab.click('#export')
    exported = download.value.path()
    layout = json.loads(exported.read_text())
    assert layout['scene'] == tab.get_attribute('#data', 'data-key')
    rows = layout['groups']
    assert [r['id'] for r in rows] == [r['id'] for r in data['groups'] if r['kind'] in ('furniture','joint','prop')]
    assert abs(rows[0]['yaw'] - furniture[0]['yaw'] - 90) < 0.001
    tab.keyboard.press('Escape')
    tab.click('#restore')
    assert float(field.input_value()) == origin
    tab.click('#plans')
    tab.set_input_files('#file', exported)
    tab.wait_for_function("x=>+document.querySelector('#px').value===x", arg=round(rows[0]['pos'][0]))
    tab.reload()
    tab.click('#plans')
    tab.click('#slots div button:first-child')
    tab.locator('#list button:visible').first.click()
    assert abs(float(field.input_value()) - rows[0]['pos'][0]) <= .5
    tab.click('#reset')
    assert float(field.input_value()) == origin
    for view in ('inside', 'seat', 'overview'):
        tab.click(f'[data-view={view}]')
        tab.wait_for_timeout(300)
        tab.locator('#stage canvas').screenshot()
    assert not errors, errors
    assert not set(requests) - {'http://127.0.0.1/'}, requests
    browser.close()
    print('OK: CSS, scene, views, layout checks, transformations, history, save, reload, export, import, no external requests')
