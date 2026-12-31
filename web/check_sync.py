"""Exercise release page -> local save -> Blender in a disposable home directory."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


web = Path(__file__).resolve().parent
pack = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else web.parent/'private/v14'
blender = web.parent/'blender'


def test_save(url, home):
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=shutil.which('chromium'),
                                        args=['--enable-unsafe-swiftshader'])
        tab = browser.new_page(viewport={'width': 1152, 'height': 740}, device_scale_factor=.65)
        errors = []
        tab.on('pageerror', lambda e: errors.append(str(e)))
        tab.set_default_timeout(60000)
        tab.set_default_navigation_timeout(180000)
        tab.goto(url)
        tab.locator('#list button:visible').first.click()
        field = tab.locator('#px')
        value = int(field.input_value()) + 110
        field.fill(str(value))
        field.blur()
        groups = json.loads(tab.locator('#data').text_content())['groups']
        props = [g for g in groups if g['kind'] == 'prop']
        linked = next((i for i, g in enumerate(props) if g.get('parent')), None)
        joint = next((g for g in groups if g['kind'] == 'joint'), None)
        if linked is not None:
            tab.click('[data-kind=prop]')
            tab.locator('#list button:visible').nth(linked).click()
            tab.click('#detach')
        if joint:
            tab.click('[data-kind=joint]')
            tab.locator('#list button:visible').first.click()
            tab.click('[data-open=".5"]')
        preset = None
        if tab.is_visible('#decorate'):
            book = json.loads(tab.locator('#data').text_content())['finishBook']
            preset = next(iter(book['presets'].values()))['finishes']
            tab.click('#decorate')
            tab.locator('#styles button').first.click()
            tab.click('#applyFinish')
        tab.click('#save')
        tab.fill('#name', 'test')
        assert not list(home.rglob('latest.json'))
        tab.click('#nameForm .solid')
        tab.wait_for_selector('#new', state='hidden')
        file, = home.rglob('latest.json')
        original = file.read_bytes()
        doc = json.loads(original)
        assert doc['name'] == 'test' and doc['groups'][0]['pos'][0] == value
        assert doc.get('finishes') == preset
        by_id = {g['id']: g for g in doc['groups']}
        if linked is not None:
            assert by_id[props[linked]['id']]['parent'] is None
        if joint:
            assert by_id[joint['id']]['open'] == .5
        tab.click('#undo')
        assert file.read_bytes() == original
        tab.reload()
        if preset:
            assert tab.locator('#decorate.active').count() == 1
        if linked is not None:
            tab.click('[data-kind=prop]')
            tab.locator('#list button:visible').nth(linked).click()
            assert tab.is_disabled('#detach')
        if joint:
            tab.click('[data-kind=joint]')
            tab.locator('#list button:visible').first.click()
            assert tab.input_value('#openAmount') == '50'
        if linked is not None or joint:
            tab.click('[data-kind=furniture]')
        tab.locator('#list button:visible').first.click()
        assert int(field.input_value()) == value
        tab.click('#plans')
        tab.click('#baseline')
        assert int(field.input_value()) != value
        tab.click('#current')
        assert int(field.input_value()) == value
        tab.click('#endCompare')
        assert file.read_bytes() == original
        assert not errors, errors
        browser.close()
    return file


with TemporaryDirectory() as tmp:
    home = Path(tmp).resolve()
    env = dict(os.environ, HOME=str(home))
    launch = """import {layoutServer} from './start.mjs'
import {readFileSync} from 'node:fs'
const app=layoutServer(readFileSync(process.argv[1],'utf8'))
app.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+app.address().port))
"""
    with subprocess.Popen(['node', '--input-type=module', '-e', launch, str(pack/'home.html')],
                          cwd=web, stdout=subprocess.PIPE, text=True, env=env) as service:
        try:
            file = test_save(service.stdout.readline().strip(), home)
        finally:
            service.terminate()
    subprocess.run(['blender', '-b', str(pack/'living.blend'), '--python-exit-code', '1',
                    '-P', str(blender/'verify_sync.py'), '--', str(file)], env=env, check=True)
