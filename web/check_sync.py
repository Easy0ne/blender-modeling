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
pack = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else web.parent/'private/v03'
blender = web.parent/'blender'


def test_save(url, home):
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=shutil.which('chromium'),
                                        args=['--enable-unsafe-swiftshader'])
        tab = browser.new_page(viewport={'width': 1152, 'height': 740}, device_scale_factor=.65)
        errors = []
        tab.on('pageerror', lambda e: errors.append(str(e)))
        tab.set_default_timeout(60000)
        tab.goto(url)
        tab.locator('#list button').first.click()
        field = tab.locator('#px')
        value = int(field.input_value()) + 110
        field.fill(str(value))
        field.blur()
        tab.click('#save')
        tab.fill('#name', 'test')
        assert not list(home.rglob('latest.json'))
        tab.click('#nameForm .solid')
        tab.wait_for_selector('#new', state='hidden')
        file, = home.rglob('latest.json')
        original = file.read_bytes()
        doc = json.loads(original)
        assert doc['name'] == 'test' and doc['groups'][0]['pos'][0] == value
        tab.click('#undo')
        assert file.read_bytes() == original
        tab.reload()
        tab.locator('#list button').first.click()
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
