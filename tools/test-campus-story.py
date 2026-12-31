"""Use only the Vite client and a disposable WS_TEST_TRAVEL server at :5291."""
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(__file__).resolve().parents[1]/'apps/web/reports'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='msedge')
    tab=browser.new_page(viewport={'width':1360,'height':820});tab.set_default_timeout(16000)
    tab.route('**/@vite/client',lambda r:r.fulfill(content_type='text/javascript',body='export const createHotContext=()=>({accept(){},prune(){},dispose(){}}),updateStyle=(id,css)=>{const s=document.createElement("style");s.textContent=css;document.head.append(s)},removeStyle=()=>{};'))
    def test_config(route):
        response=route.fetch()
        body=response.text().replace('import.meta.env = {','import.meta.env = {"VITE_API_BASE":"http://127.0.0.1:5291","VITE_WS_URL":"ws://127.0.0.1:5291",',1)
        assert '127.0.0.1:5291' in body
        route.fulfill(response=response,body=body)
    tab.route('**/src/config.ts*',test_config)
    tab.on('pageerror',lambda e:print('page error',str(e)[:160]))
    tab.goto('http://localhost:5192/?skipTitle=1&region=cn-bj-tsinghua',wait_until='domcontentloaded')
    tab.wait_for_function('window.__wsApp?.getState().netConnected && JSON.parse(localStorage.ws_player_life_v1).playerId===__wsApp.getState().selfPlayerId')
    def go(x,z):
        tab.evaluate('([x,z])=>__wsApp.teleportLocal(x,z)',[x,z]);tab.wait_for_timeout(450)
        if not tab.evaluate('__wsApp.getState().walkMode'):
            tab.keyboard.press('v');tab.wait_for_function('__wsApp.getState().walkMode')
    def progress(n):
        tab.wait_for_function('n=>JSON.parse(localStorage.ws_player_life_v1).quests?.some(q=>q.id==="thu-first-day"&&q.step===n)',arg=n)
    def photo(n):
        tab.keyboard.press('p');tab.click('#appCamera');tab.click('#btnCameraShutter');progress(n);tab.click('#btnCameraClose')
    def snap(name):
        tab.wait_for_timeout(300);tab.screenshot(path=out/('campus-'+name+'.jpg'))
    go(0,-22);tab.keyboard.press('p');tab.click('#appQuests');tab.get_by_text('重启清华园 · 第一封回信',exact=True).wait_for();tab.get_by_text('接取委托',exact=True).first.click();progress(0)
    photo(1);go(48,-128);tab.wait_for_selector('#questHint:not([hidden]) kbd');print(tab.locator('#questHint').inner_text());tab.keyboard.press('t');tab.locator('.quest-choice').first.wait_for();snap('quiz')
    for n,choice in enumerate([1,2,0],2):
        tab.locator('.quest-choice').nth(choice).click();progress(n)
    tab.keyboard.press('Escape');go(-2,-269);photo(5);go(22,-340);tab.wait_for_selector('#questHint:not([hidden]) kbd');print(tab.locator('#questHint').inner_text());tab.keyboard.press('t');tab.locator('.quest-choice').first.wait_for();snap('letter');tab.locator('.quest-choice').first.click();progress(6)
    tab.get_by_text('领取报酬',exact=True).click();tab.wait_for_function('JSON.parse(localStorage.ws_player_life_v1).quests.some(q=>q.claimed)&&JSON.parse(localStorage.ws_player_life_v1).inventory.some(i=>i.id==="thu_lamp")');snap('story');print('PASS campus story: both photos, three answers, lamp ending and claim')
