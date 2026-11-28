"""Hero backup in the real game, desktop and phone (saves lane, 2026-11-28). Real mouse clicks and touch taps.

    PORT=8833 python qa/integrate/backup.py

Desktop: make Ada, level her to 35 with gold and bag items, Options in the world > Back up hero (code, Copy, Save file),
Character select > Heroes (Back up hero, Restore hero) and the automatic copies list. A fresh browser (empty storage):
the welcome screen's Restore hero, a damaged code refused, the good code restored (the stored hero matches field for
field), then the saved .lrhero file restored as a copy under a new name. Phone (844x390, touch): the Home Screen app
notice on a standalone launch, Restore a hero from it with the pasted code, then Back up from the Heroes card with
taps. Screenshots in qa/out/integrate/backup_*.png. Prints BACKUP_DONE: ok=<bool> errors=<n>.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'qa', 'out', 'integrate')
os.makedirs(OUT, exist_ok=True)
BASE = f"http://127.0.0.1:{int(os.environ.get('PORT', '8790'))}/index.html"
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
DRV = open(os.path.join(os.path.dirname(__file__), 'drv.js'), encoding='utf-8').read()
errors, steps = [], []
STANDALONE = """
(() => {
  const mm = window.matchMedia.bind(window);
  window.matchMedia = (q) => (/display-mode:\\s*standalone/.test(q) ? { matches: true, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} } : mm(q));
  try { Object.defineProperty(window.navigator, 'standalone', { get: () => true }); } catch (e) {}
})();
"""


def log(*a):
    print(*a, flush=True)


class G:
    def __init__(self, page, touch=False, tag='desk'):
        self.p, self.touch, self.tag = page, touch, tag

    def ev(self, js, arg=None):
        return self.p.evaluate(js, arg) if arg is not None else self.p.evaluate(js)

    def shot(self, name, note=''):
        time.sleep(0.35)
        self.p.screenshot(path=os.path.join(OUT, f'backup_{name}.png'))
        steps.append((name, note))
        log(f'  shot backup_{name}: {note}')

    def press(self, xy, wait=0.3):
        if self.touch:
            self.p.touchscreen.tap(xy[0], xy[1])
        else:
            self.p.mouse.click(xy[0], xy[1])
        time.sleep(wait)

    def region(self, wait=0.35, **sel):
        xy = self.ev('(s) => __drv.region(s)', sel)
        if not xy:
            raise RuntimeError(f'no region {sel}; labels {self.ev("__drv.labels()")}')
        self.press(xy, wait)

    def dom(self, css, wait=0.3):
        """Press an HTML panel button (a tap on the phone, a click on desktop)."""
        el = self.p.locator(css)
        el.wait_for(state='visible', timeout=8000)
        if self.touch:
            el.tap()
        else:
            el.click()
        time.sleep(wait)

    def boot(self):
        self.p.goto(BASE + '?dev=1', timeout=30000)
        self.p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=30000)
        self.p.evaluate(DRV)
        time.sleep(0.8)

    def make_hero(self, name, cls):
        self.region(label='Begin your tale', wait=0.5) if self.ev('__drv.labels()').count('Begin your tale') else self.region(label='New hero', wait=0.5)
        self.region(kind='name_field', wait=0.3)
        self.p.keyboard.type(name)
        self.region(kind='class', id=cls, wait=0.3)
        if 'start:willowmere' in self.ev('__drv.labels()'):
            self.region(label='start:willowmere', wait=0.2)
        self.region(label='Create', wait=1.5)
        assert self.ev('__drv.mode()') == 'game', 'in the world'
        time.sleep(1.0)

    def open_options(self):
        self.ev("window.__realms.ui.state.open.add('menu')")   # the Options window (Escape or the menu button on a phone)
        time.sleep(0.4)

    def stored(self):
        return self.ev("JSON.parse(localStorage.getItem('lexicon_realms.chars'))")


def code_from_panel(g):
    g.p.wait_for_function("document.querySelector('#bu-code') && document.querySelector('#bu-code').value.startsWith('LR1-')", timeout=10000)
    return g.ev("document.querySelector('#bu-code').value")


def run():
    ok = True
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=GPU)
        # ---------------------------------------------------------------- desktop, the browser the hero lives in
        ctxA = b.new_context(viewport={'width': 1280, 'height': 720}, accept_downloads=True)
        ctxA.grant_permissions(['clipboard-read', 'clipboard-write'], origin=BASE.split('/index.html')[0])
        pa = ctxA.new_page()
        pa.on('pageerror', lambda e: errors.append('A pageerror: ' + str(e)))
        pa.on('console', lambda m: errors.append('A ' + m.text) if m.type == 'error' else None)
        a = G(pa)
        a.boot()
        a.make_hero('Ada', 'warden')
        a.ev('window.__realms.dev.level(35)')
        a.ev('window.__realms.dev.gold(98765)')
        for it in ['minor_potion', 'ether', 'honey_roll', 'antidote']:
            a.ev(f'window.__realms.dev.item("{it}", 5)')
        time.sleep(0.5)
        a.open_options()
        a.shot('01_options', 'Options in the world: Back up hero beside the other title buttons')
        a.region(label='backup_hero', wait=0.6)
        code = code_from_panel(a)
        log('  code letters', len(code))
        a.shot('02_backup_panel', f'Back up Ada: the code ({len(code)} letters), Copy code, Save file')
        a.dom('#bu-copy', 0.5)
        clip = a.ev('navigator.clipboard.readText()')
        assert clip == code, 'Copy code put the whole code on the clipboard'
        with pa.expect_download() as dl:
            a.dom('#bu-file', 0.5)
        fpath = os.path.join(OUT, 'backup_Ada.lrhero')
        dl.value.save_as(fpath)
        log('  file', dl.value.suggested_filename)
        assert dl.value.suggested_filename.startswith('Ada_L35_') and dl.value.suggested_filename.endswith('.lrhero'), dl.value.suggested_filename
        assert open(fpath, encoding='utf-8').read().strip() == code, 'the file holds the code'
        a.shot('03_backup_copied', 'Copied and saved the file')
        a.dom('#bu-close')
        storedA = a.stored()
        adaA = next(c for c in storedA['chars'] if c['name'] == 'Ada')
        assert adaA['state']['level'] == 35, 'the backup saved the hero first (level 35 on record)'
        # back to Heroes: Back up hero on the card, Restore hero beside Back; play again so a day's copy is taken
        a.open_options()
        a.region(label='Character select', wait=0.8)
        assert a.ev('__drv.mode()') == 'select'
        a.region(label='Enter World', wait=1.2)
        a.open_options()
        a.region(label='Character select', wait=0.8)
        a.shot('04_heroes', 'Heroes: Back up hero on the card, Restore hero beside Back')
        a.region(label='Restore hero', wait=0.6)
        n_snaps = a.ev("document.querySelectorAll('#bu-snaps li').length")
        log('  automatic copies listed', n_snaps)
        assert n_snaps >= 1, 'the day of play left an automatic copy'
        a.shot('05_restore_list', 'Restore hero: paste box, Choose file, and the automatic copies by date')
        a.dom('#bu-snap-0', 0.5)
        a.shot('06_restore_snap', 'Use on an automatic copy: Ada is already here, so a copy or Replace (nothing changes yet)')
        assert a.ev("!!document.querySelector('#bu-replace') && !!document.querySelector('#bu-copyin')"), 'same name: copy or replace'
        assert len(a.stored()['chars']) == 1, 'nothing imported by looking'
        a.dom('#bu-close')

        # ---------------------------------------------------------------- desktop, a cleared browser
        ctxB = b.new_context(viewport={'width': 1280, 'height': 720})
        pb = ctxB.new_page()
        pb.on('pageerror', lambda e: errors.append('B pageerror: ' + str(e)))
        pb.on('console', lambda m: errors.append('B ' + m.text) if m.type == 'error' else None)
        bb = G(pb, tag='fresh')
        bb.boot()
        bb.shot('07_fresh_title', 'A cleared browser: the welcome screen offers Restore hero')
        bb.region(label='Restore hero', wait=0.6)
        bad = code[:len(code) // 2] + ('A' if code[len(code) // 2] != 'A' else 'B') + code[len(code) // 2 + 1:]
        pb.fill('#bu-paste', bad)
        bb.dom('#bu-check', 0.6)
        msg = bb.ev("document.querySelector('#bu-restore-status').textContent")
        log('  damaged code:', msg)
        assert 'damaged' in msg, 'a damaged code is refused'
        assert not bb.ev("!!document.querySelector('#bu-import')"), 'no import button for a damaged code'
        bb.shot('08_damaged', 'A code with one letter changed: refused, nothing to import')
        pb.fill('#bu-paste', code)
        bb.dom('#bu-check', 0.6)
        found = bb.ev("document.querySelector('#bu-found').textContent")
        log('  found:', found)
        assert 'Ada, level 35 Warden' in found, found
        bb.shot('09_preview', 'The good code: Ada, level 35 Warden, shown before anything changes')
        bb.dom('#bu-import', 1.0)
        assert bb.ev('__drv.mode()') == 'select', 'Heroes after the restore'
        bb.shot('10_restored', 'Ada restored in the cleared browser')
        adaB = next(c for c in bb.stored()['chars'] if c['name'] == 'Ada')
        drop = lambda c: {k: v for k, v in c.items() if k not in ('createdSeq', 'lastPlayedSeq')}
        inCode = bb.ev("(c) => import('./src/ui/backup.js').then((m) => m.decodeHero(c)).then((r) => r.char)", code)
        assert json.dumps(drop(adaB), sort_keys=True) == json.dumps(drop(inCode), sort_keys=True), 'the restored hero matches the one backed up'
        adaA = inCode
        bb.region(label='Enter World', wait=1.5)
        me = bb.ev('__drv.me()')
        log('  in the world:', me['level'], me['gold'], me['bagN'])
        assert me['level'] == 35 and me['gold'] == adaA['state']['gold'] and me['bagN'] == len(adaA['state']['bag']), 'plays as the same hero'
        bb.shot('11_restored_world', 'The restored Ada in the world: level 35, same gold and bags')
        bb.open_options()
        bb.region(label='Character select', wait=0.8)
        # the file, as a copy under a new name
        bb.region(label='Restore hero', wait=0.6)
        pb.set_input_files('#bu-pick', fpath)
        pb.wait_for_selector('#bu-found', timeout=8000)
        bb.shot('12_file_same_name', 'The .lrhero file: Ada is already here, Restore as a copy or Replace')
        pb.fill('#bu-newname', 'Adacopy')
        bb.dom('#bu-copyin', 1.0)
        names = sorted(c['name'] for c in bb.stored()['chars'])
        log('  heroes now', names)
        assert names == ['Ada', 'Adacopy'], names
        bb.shot('13_copy', 'Restored as a copy: Ada and Adacopy, the first Ada untouched')

        # ---------------------------------------------------------------- phone, the Home Screen app
        ctxC = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=3, is_mobile=True, has_touch=True)
        ctxC.add_init_script(STANDALONE)
        pc = ctxC.new_page()
        pc.on('pageerror', lambda e: errors.append('C pageerror: ' + str(e)))
        pc.on('console', lambda m: errors.append('C ' + m.text) if m.type == 'error' else None)
        c = G(pc, touch=True, tag='phone')
        c.boot()
        assert c.ev('window.__realms.ui.state.metrics.touch'), 'phone HUD'
        pc.wait_for_selector('#bu-home', timeout=8000)
        c.shot('14_phone_home_notice', 'Home Screen app, first launch: its heroes are apart from the browser')
        c.dom('#bu-home-restore', 0.5)
        pc.locator('#bu-paste').tap()
        pc.fill('#bu-paste', code)
        c.dom('#bu-check', 0.8)
        c.shot('15_phone_preview', 'Phone: the pasted code shows Ada before import')
        c.dom('#bu-import', 1.0)
        assert c.ev('__drv.mode()') == 'select', 'phone Heroes after the restore'
        c.shot('16_phone_heroes', 'Phone Heroes: Ada, with Back up hero and Restore hero')
        assert c.ev("localStorage.getItem('lexicon_realms.homeNotice')") == '1', 'the notice is remembered'
        c.region(label='Back up hero', wait=0.8)
        pcode = code_from_panel(c)
        assert pcode.startswith('LR1-')
        c.shot('17_phone_backup', 'Phone: Back up hero from the Heroes card (Copy code, Save file; Share where the phone has it)')
        c.dom('#bu-close', 0.4)
        # in the world on the phone: Options > Back up (short label on a phone)
        c.region(label='Enter World', wait=1.5)
        c.open_options()
        c.shot('17b_phone_options', 'Phone Options in the world: Back up beside Story, Replays, Invite')
        c.region(label='backup_hero', wait=0.8)
        assert code_from_panel(c).startswith('LR1-'), 'phone in-world backup'
        c.dom('#bu-close', 0.4)
        # reload: the notice does not come back
        c.boot()
        time.sleep(0.6)
        assert not c.ev("!!document.querySelector('#bu-home')"), 'the Home Screen notice shows once'
        # a plain browser tab on the phone: no notice
        ctxD = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=3, is_mobile=True, has_touch=True)
        pd = ctxD.new_page()
        d = G(pd, touch=True, tag='phone_browser')
        d.boot()
        assert not d.ev("!!document.querySelector('#bu-home')"), 'no notice in the browser'
        d.shot('18_phone_browser_title', 'Phone browser, no hero: Restore hero on the welcome screen, no Home Screen notice')
        b.close()
    errs = [e for e in errors if 'favicon' not in e]
    for e in errs:
        log('  ERROR', e)
    return ok and not errs, errs


if __name__ == '__main__':
    try:
        ok, errs = run()
    except Exception as e:  # noqa: BLE001
        log('  FAILED', repr(e))
        ok, errs = False, errors
    print(f'BACKUP_DONE: ok={str(ok).lower()} errors={len(errs)}', flush=True)
    sys.exit(0 if ok else 1)
