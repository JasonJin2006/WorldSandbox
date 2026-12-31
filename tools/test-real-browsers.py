"""
Real Chromium 2-Browser E2E & Rendering Performance Verification (Playwright).
Tests real WebGL rendering, invite link rendezvous across two isolated browser contexts,
remote map browsing isolation, refresh persistence, and collects real client FPS / frame intervals.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
PORT = 2669
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_health(timeout_s=15):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/health", timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(0.25)
    raise RuntimeError("Server failed to start")


def wait_pred(page, js_expr, timeout_s=12):
    t0 = time.time()
    last = None
    while time.time() - t0 < timeout_s:
        last = page.evaluate(js_expr)
        if last:
            return last
        time.sleep(0.2)
    raise AssertionError(f"Timeout waiting for {js_expr}, last={last}")


def main():
    tmp_dir = tempfile.mkdtemp(prefix="ws-browser-e2e-")
    env = os.environ.copy()
    env.update(
        {
            "PORT": str(PORT),
            "HOST": "127.0.0.1",
            "WS_DATA_DIR": tmp_dir,
            "WS_DB_PATH": str(Path(tmp_dir) / "browser_e2e.sqlite"),
            "WS_ADMIN_TOKEN": "browser-e2e-admin",
            "WS_MAX_SHARD_CLIENTS": "120",
        }
    )
    server = subprocess.Popen(
        ["node", str(REPO_ROOT / "apps/server/dist/index.js")],
        cwd=str(REPO_ROOT / "apps/server"),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    report = {"tests": [], "metrics": {}}
    try:
        wait_health()
        with sync_playwright() as p:
            launch_args = [
                "--use-gl=angle",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
            ]
            browser = None
            for channel in ("msedge", "chrome", None):
                try:
                    kwargs = {"headless": True, "args": launch_args}
                    if channel:
                        kwargs["channel"] = channel
                    browser = p.chromium.launch(**kwargs)
                    report["metrics"]["browserChannel"] = channel or "chromium"
                    break
                except Exception:
                    continue
            if browser is None:
                raise RuntimeError("No Chromium/Edge/Chrome executable found for Playwright")
            ctx_a = browser.new_context(viewport={"width": 1280, "height": 720})
            ctx_b = browser.new_context(viewport={"width": 1280, "height": 720})
            page_a = ctx_a.new_page()
            page_b = ctx_b.new_page()

            if os.environ.get('WS_PHASE3_TEST')=='1':
                missing=ctx_a.request.get(BASE_URL+'/regions/missing-phase3.json')
                assert missing.status==404 and 'no-store' in missing.headers['cache-control']
            errors = []
            for tab in (page_a,page_b):
                tab.on('pageerror',lambda e: errors.append(str(e)))
            # 1. Browser A opens app directly (same-origin prod server)
            page_a.goto(f"{BASE_URL}/?skipTitle=1", wait_until="domcontentloaded")
            wait_pred(page_a, "window.__wsApp && window.__wsApp.getState().netConnected === true")
            state_a0 = page_a.evaluate("window.__wsApp.getState()")
            assert state_a0["selfPlayerId"].startswith("pl_"), state_a0
            assert state_a0["canReview"] is False, "Normal guest must not have reviewer UI"
            report["tests"].append({"name": "Browser A auto-guest & same-origin prod connect", "passed": True})

            # 2. Browser A generates a real server-backed invite link
            invite_url = page_a.evaluate(
                """async () => {
                    await window.__wsApp.copyInviteLink();
                    return window.__wsApp.getState().shareUrl;
                }"""
            )
            assert "?invite=" in invite_url, f"Expected ?invite= link, got {invite_url}"
            report["tests"].append({"name": "Browser A creates ?invite= link", "passed": True, "inviteUrl": invite_url})

            # 3. Independent Browser B opens the invite link -> same shard & mutually visible
            sep = "&" if "?" in invite_url else "?"
            page_b.goto(f"{invite_url}{sep}skipTitle=1", wait_until="domcontentloaded")
            wait_pred(page_b, "window.__wsApp && window.__wsApp.getState().netConnected === true")
            wait_pred(page_a, "window.__wsApp.getState().remoteVisibleCount >= 1")
            wait_pred(page_b, "window.__wsApp.getState().remoteVisibleCount >= 1")
            state_a1 = page_a.evaluate("window.__wsApp.getState()")
            state_b1 = page_b.evaluate("window.__wsApp.getState()")
            assert state_a1["netRoomId"] == state_b1["netRoomId"], "Must be in same shard"
            assert state_a1["selfPlayerId"] != state_b1["selfPlayerId"], "Must have distinct playerIds"
            report["tests"].append(
                {
                    "name": "Two independent browsers meet via invite link and see each other in 3D",
                    "passed": True,
                    "shardId": state_a1["netRoomId"],
                    "aVisible": state_a1["remoteVisibleCount"],
                    "bVisible": state_b1["remoteVisibleCount"],
                }
            )

            if os.environ.get('WS_PHASE3_TEST') == '1':
                for label,x,z in [('incline',-21,36), ('bridge',-91,59)]:
                    page_a.evaluate('([x,z])=>window.__wsApp.teleportLocal(x,z)',[x,z])
                    page_b.evaluate('([x,z])=>window.__wsApp.teleportLocal(x+1,z)',[x,z])
                    for viewer,other in [(page_a,page_b),(page_b,page_a)]:
                        feet = other.evaluate('window.__wsApp.getGeoPos()')
                        assert abs(feet['y']) > .05, feet
                        viewer.wait_for_timeout(850)
                        print(label,feet,viewer.evaluate('window.__wsApp.remoteFeet()'))
                        viewer.wait_for_function('p=>window.__wsApp.remoteFeet().some(([x,y,z])=>Math.hypot(x-p.x,y-p.y,z-p.z)<.03)',arg=feet,timeout=10000)
                    report['tests'].append(dict(name=label+' mutual feet within 3cm',passed=True,feet=feet))

            # 4. Remote browsing Tsinghua on Browser A must NOT move A's actual player geo position
            geo_before = page_a.evaluate("window.__wsApp.getGeoPos()")
            page_a.evaluate("window.__wsApp.showRegionInViewport('cn-bj-tsinghua', false)")
            wait_pred(page_a, "window.__wsApp.getState().remoteBrowsing === true")
            geo_during = page_a.evaluate("window.__wsApp.getGeoPos()")
            assert abs(geo_during["lon"] - geo_before["lon"]) < 1e-6
            assert abs(geo_during["lat"] - geo_before["lat"]) < 1e-6
            assert page_a.evaluate("window.__wsApp.getState().playerRegionId") == "nl-amsterdam"
            page_a.evaluate("window.__wsApp.showRegionInViewport('nl-amsterdam', false)")
            wait_pred(page_a, "window.__wsApp.getState().remoteBrowsing === false")
            report["tests"].append({"name": "Remote 3D map browsing does not change player actual position", "passed": True})

            # 5. Browser A renames & refreshes -> identity & nickname restored
            page_a.evaluate("window.__wsApp.rename('真实浏览器A')")
            time.sleep(0.4)
            id_before_reload = state_a1["selfPlayerId"]
            page_a.reload(wait_until="domcontentloaded")
            wait_pred(page_a, "window.__wsApp && window.__wsApp.getState().netConnected === true")
            state_a_reload = page_a.evaluate("window.__wsApp.getState()")
            assert state_a_reload["selfPlayerId"] == id_before_reload
            assert state_a_reload["displayName"] == "真实浏览器A"
            report["tests"].append({"name": "Browser refresh preserves playerId and displayName", "passed": True})

            # 6. Sample real WebGL rendering metrics for 3 seconds on Browser A (with Browser B visible)
            time.sleep(3.0)
            perf = page_a.evaluate("window.__wsApp.getState()")
            p50 = perf.get("frameIntervalP50Ms")
            p95 = perf.get("frameIntervalP95Ms")
            report["metrics"] = {
                "browser": "Headless Chromium (Playwright ANGLE WebGL)",
                "viewport": "1280x720",
                "remoteVisibleCount": perf.get("remoteVisibleCount"),
                "drawCalls": perf.get("calls"),
                "triangles": perf.get("triangles"),
                "frameIntervalP50Ms": round(p50, 2) if p50 else None,
                "frameIntervalP95Ms": round(p95, 2) if p95 else None,
                "estFpsFromP50": round(1000.0 / p50, 1) if p50 else None,
            }

            if os.environ.get('WS_PHASE3_TEST')=='1':
                # Separate cold reload costs from a measured steady window, without dropping outliers.
                report['steady'] = page_a.evaluate("""async () => {
                    const durations=[];
                    let previous=await new Promise(requestAnimationFrame);
                    for(let i=0;i<120;i++){
                        const now=await new Promise(requestAnimationFrame);
                        durations.push(now-previous); previous=now;
                    }
                    const sorted=durations.slice().sort((a,b)=>a-b);
                    return {durations,p50:sorted[59],p95:sorted[113],p99:sorted[118],max:sorted[119]};
                }""")
                report['pageErrors']=errors
                assert not errors, errors
            browser.close()

        out_path = REPO_ROOT / ("docs/runs/phase3-feet.json" if os.environ.get("WS_PHASE3_TEST")=="1" else "docs/runs/real-browser-test-results.json")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        print(json.dumps(report, indent=2, ensure_ascii=False))
        print("\n✅ All real-browser Playwright E2E checks PASSED!")
    finally:
        server.terminate()
        try:
            server.wait(timeout=4)
        except subprocess.TimeoutExpired:
            server.kill()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
