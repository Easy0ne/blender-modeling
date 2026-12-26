"""Run a single-file browser test using Chromium with fully intercepted requests."""
import json
from pathlib import Path
import shutil
import sys

from playwright.sync_api import sync_playwright

page_path = Path(sys.argv[1] if len(sys.argv) > 1 else '../private/v01/home.html')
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
    tab = browser.new_page(viewport={'width': 1120, 'height': 740}, accept_downloads=True)
    tab.on("pageerror", lambda err: errors.append(str(err)))
    tab.route("**/*", intercept)
    tab.goto('http://127.0.0.1/')
    data = json.loads(tab.locator('#data').text_content())
    furniture = [g for g in data['groups'] if g['kind'] == 'furniture']
    assert tab.locator('#list button').count() == len(furniture) > 0
    tab.locator('[data-view=plan]').click()
    tab.locator('#list button').first.click()
    field = tab.locator('#px')
    origin = float(field.input_value())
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
    rows = json.loads(exported.read_text())['groups']
    assert [r['id'] for r in rows] == [r['id'] for r in furniture]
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
    tab.locator('#list button').first.click()
    assert abs(float(field.input_value()) - rows[0]['pos'][0]) <= .5
    tab.click('#reset')
    assert float(field.input_value()) == origin
    for view in ('inside', 'seat', 'overview'):
        tab.click(f'[data-view={view}]')
        tab.wait_for_timeout(300)
        tab.locator('canvas').screenshot()
    assert not errors, errors
    assert not set(requests) - {'http://127.0.0.1/'}, requests
    browser.close()
    print('OK: scene, views, transformations, history, save, reload, export, import, no external requests')
