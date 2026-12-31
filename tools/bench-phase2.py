"""
Phase 2 Rendering & Tile Loading Benchmark + 6-View Visual Regression Capture.
Runs against the built production server (same-origin) using real Edge/Chrome via Playwright.
Usage:
  python tools/bench-phase2.py --out docs/runs/phase2-baseline --label baseline
  python tools/bench-phase2.py --out docs/runs/phase2-after --label after --extended
"""
import argparse
import json
import os
import platform
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent

VIEWS = {
    "window": ([-24.8, 1.65, 4], [-28.2, 1.15, 0.55], 57),
    "oblique": ([-24.9, 1.65, 7], [-28.1, 1.03, 0.4], 58),
    "road": ([-18.6, 1.65, 5.3], [-28.2, 0.28, -0.9], 60),
    "street": ([-21, 1.65, 29], [-20.92, 1.79, 28], 65),
    "canal": ([-101, 5.6, 85], [-79, 5, 48], 50),
    "aerial": ([-139, 146, 173], [-5, 7, 10], 42),
}


def wait_health(base_url, timeout_s=15):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        try:
            with urllib.request.urlopen(f"{base_url}/health", timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(0.25)
    raise RuntimeError("Server did not start in time")


def sample_frames(page, count=36):
    return page.evaluate(
        """(count) => new Promise((resolve) => {
            const deltas = [];
            let prev = performance.now();
            let i = 0;
            function step(now) {
                if (i > 0) deltas.push(now - prev);
                prev = now;
                i++;
                if (i <= count) requestAnimationFrame(step);
                else {
                    deltas.sort((a, b) => a - b);
                    const q = (p) => deltas[Math.min(deltas.length - 1, Math.floor(p * deltas.length))] || 0;
                    const s = window.__wsApp ? window.__wsApp.getState() : {};
                    resolve({
                        samples: deltas.length,
                        p50Ms: Number(q(0.5).toFixed(2)),
                        p95Ms: Number(q(0.95).toFixed(2)),
                        p99Ms: Number(q(0.99).toFixed(2)),
                        estFpsP50: Number((1000 / Math.max(1, q(0.5))).toFixed(1)),
                        calls: s.calls ?? null,
                        triangles: s.triangles ?? null,
                        tiles: s.tiles ?? null,
                        earthTiles: s.earthTiles ?? null,
                    });
                }
            }
            requestAnimationFrame(step);
        })""",
        count,
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--label", default="run")
    ap.add_argument("--port", type=int, default=2671)
    ap.add_argument("--extended", action="store_true")
    args = ap.parse_args()

    out_dir = REPO_ROOT / args.out
    shot_dir = out_dir / "screenshots"
    shot_dir.mkdir(parents=True, exist_ok=True)
    json_path = REPO_ROOT / f"{args.out}.json"

    base_url = f"http://127.0.0.1:{args.port}"
    tmp_dir = tempfile.mkdtemp(prefix=f"ws-bench-{args.label}-")
    env = os.environ.copy()
    env.update(
        {
            "PORT": str(args.port),
            "HOST": "127.0.0.1",
            "WS_DATA_DIR": tmp_dir,
            "WS_DB_PATH": str(Path(tmp_dir) / "bench.sqlite"),
            "WS_ADMIN_TOKEN": "bench-admin-token",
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

    report = {
        "label": args.label,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "platform": platform.platform(),
        "viewport": "1440x850",
        "browser": {},
        "boot": {},
        "views": {},
        "extended": {},
        "errors": [],
    }

    try:
        wait_health(base_url)
        with sync_playwright() as pw:
            launch_args = ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist"]
            browser = None
            chosen_channel = "chromium"
            for ch in ("msedge", "chrome", None):
                try:
                    kw = {"headless": True, "args": launch_args}
                    if ch:
                        kw["channel"] = ch
                    browser = pw.chromium.launch(**kw)
                    chosen_channel = ch or "chromium"
                    break
                except Exception:
                    continue
            if browser is None:
                raise RuntimeError("No Chromium/Edge/Chrome browser available")

            context = browser.new_context(viewport={"width": 1440, "height": 850}, device_scale_factor=1)
            page = context.new_page()

            net_bytes = {"total": 0, "regionData": 0, "tiles": 0, "requests": 0}
            region_urls = []

            def on_response(resp):
                try:
                    url = resp.url
                    cl = resp.headers.get("content-length")
                    size = int(cl) if cl and cl.isdigit() else 0
                    if size == 0 and resp.status == 200 and not url.startswith("data:"):
                        try:
                            size = len(resp.body())
                        except Exception:
                            size = 0
                    net_bytes["total"] += size
                    net_bytes["requests"] += 1
                    if "/regions/" in url or "/data/amsterdam-tiles/" in url:
                        net_bytes["regionData"] += size
                        region_urls.append({"url": url.replace(base_url, ""), "bytes": size})
                    if "/tiles/" in url or "pmtiles" in url:
                        net_bytes["tiles"] += size
                except Exception:
                    pass

            page.on("response", on_response)
            page.on("pageerror", lambda e: report["errors"].append(str(e)))

            t_nav = time.perf_counter()
            page.goto(f"{base_url}/?region=nl-amsterdam&skipTitle=1", wait_until="domcontentloaded")
            page.wait_for_function("window.__wsApp && window.__wsApp.getState().triangles > 50000", timeout=25000)
            t_visible = (time.perf_counter() - t_nav) * 1000
            page.wait_for_function("window.__wsApp.getState().netConnected === true", timeout=15000)
            t_ready = (time.perf_counter() - t_nav) * 1000
            page.wait_for_timeout(800)

            gl_info = page.evaluate(
                """() => {
                    const c = document.getElementById('app');
                    const gl = c ? c.getContext('webgl2') || c.getContext('webgl') : null;
                    if (!gl) return {};
                    const ext = gl.getExtension('WEBGL_debug_renderer_info');
                    return {
                        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
                        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
                        version: gl.getParameter(gl.VERSION),
                    };
                }"""
            )
            report["browser"] = {"channel": chosen_channel, "headless": True, "webgl": gl_info}
            report["boot"] = {
                "firstVisibleMs": round(t_visible, 1),
                "interactiveNetReadyMs": round(t_ready, 1),
                "initialTotalBytes": net_bytes["total"],
                "initialRegionDataBytes": net_bytes["regionData"],
                "initialRegionRequests": len(region_urls),
                "regionFilesLoaded": region_urls,
            }

            # Hide HUD for clean 6-view comparison screenshots
            page.keyboard.press("h")
            page.wait_for_timeout(200)

            for name, (pos, target, fov) in VIEWS.items():
                has_cam_hook = page.evaluate("typeof window.__wsApp.setCamera === 'function'")
                if has_cam_hook:
                    page.evaluate("([p, t, f]) => window.__wsApp.setCamera(p, t, f)", [pos, target, fov])
                else:
                    # Baseline fallback: use existing aerial/street presets or OrbitControls if exposed
                    if name == "aerial":
                        page.evaluate("window.__wsApp.showRegionInViewport('nl-amsterdam', false)")
                    elif name == "street":
                        page.evaluate("window.__wsApp.showRegionInViewport('nl-amsterdam', true)")
                page.wait_for_timeout(700)
                perf = sample_frames(page, 36)
                report["views"][name] = perf
                page.screenshot(path=str(shot_dir / f"{name}.png"))
                print(
                    f"[{args.label}] {name:8s}: calls={perf['calls']} tris={perf['triangles']} "
                    f"P50={perf['p50Ms']}ms P95={perf['p95Ms']}ms P99={perf['p99Ms']}ms (~{perf['estFpsP50']} FPS)",
                    flush=True,
                )

            if args.extended:
                # Extended Scenario A: Region switching & memory growth check
                bytes_before_switch = net_bytes["regionData"]
                for r in ("cn-bj-tsinghua", "cn-hk-mongkok", "nl-amsterdam", "cn-bj-tsinghua", "nl-amsterdam"):
                    page.evaluate("(id) => window.__wsApp.travelToRegion(id)", r)
                    page.wait_for_timeout(900)
                state_after_switch = page.evaluate("window.__wsApp.getState()")
                report["extended"]["regionSwitch"] = {
                    "passed": state_after_switch["playerRegionId"] == "nl-amsterdam",
                    "incrementalRegionBytes": net_bytes["regionData"] - bytes_before_switch,
                    "state": state_after_switch.get("tiles"),
                }

                # Extended Scenario B: Remote browse & return
                geo_before = page.evaluate("window.__wsApp.getGeoPos()")
                page.evaluate("window.__wsApp.showRegionInViewport('cn-bj-tsinghua', false)")
                page.wait_for_timeout(600)
                geo_during = page.evaluate("window.__wsApp.getGeoPos()")
                page.evaluate("window.__wsApp.showRegionInViewport('nl-amsterdam', false)")
                page.wait_for_timeout(600)
                report["extended"]["remoteBrowse"] = {
                    "passed": abs(geo_during["lon"] - geo_before["lon"]) < 1e-6
                    and abs(geo_during["lat"] - geo_before["lat"]) < 1e-6,
                }

                # Extended Scenario C: Walk out of curated Amsterdam into global whitebox & return
                page.evaluate("window.__wsApp.teleportLocal(1650, 0)")
                page.wait_for_timeout(1200)
                state_global = page.evaluate("window.__wsApp.getState()")
                page.evaluate("window.__wsApp.travelToRegion('nl-amsterdam')")
                page.wait_for_timeout(1000)
                state_back = page.evaluate("window.__wsApp.getState()")
                report["extended"]["curatedToGlobalRoundtrip"] = {
                    "enteredGlobal": state_global["playerRegionId"] == "global-whitebox",
                    "returnedAmsterdam": state_back["playerRegionId"] == "nl-amsterdam",
                    "earthTilesInGlobal": state_global.get("earthTiles"),
                }

                # Extended Scenario D: Single building co-creation merge & revert localized rebuild
                has_rebuild_stats = page.evaluate("typeof window.__wsApp.getRebuildStats === 'function'")
                if has_rebuild_stats:
                    before_stats = page.evaluate("window.__wsApp.getRebuildStats()")
                    # Submit + merge a single building calibration PR via API with admin token
                    bid = page.evaluate("window.__wsApp.getFirstBuildingId()")
                    req = urllib.request.Request(
                        f"{base_url}/api/revisions/glb",
                        data=json.dumps(
                            {
                                "regionId": "nl-amsterdam",
                                "buildingId": bid,
                                "author": "BenchTester",
                                "heightScale": 110,
                                "roofColor": "#c95d3e",
                                "note": "Phase2 局部更新测试",
                            }
                        ).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    with urllib.request.urlopen(req) as resp:
                        rec = json.loads(resp.read().decode("utf-8"))
                    mreq = urllib.request.Request(
                        f"{base_url}/api/revisions/{rec['revisionId']}/merge",
                        headers={"X-Admin-Token": "bench-admin-token"},
                        method="POST",
                    )
                    with urllib.request.urlopen(mreq):
                        pass
                    page.wait_for_timeout(700)
                    after_merge = page.evaluate("window.__wsApp.getRebuildStats()")
                    rreq = urllib.request.Request(
                        f"{base_url}/api/revisions/{rec['revisionId']}/revert",
                        headers={"X-Admin-Token": "bench-admin-token"},
                        method="POST",
                    )
                    with urllib.request.urlopen(rreq):
                        pass
                    page.wait_for_timeout(700)
                    after_revert = page.evaluate("window.__wsApp.getRebuildStats()")
                    report["extended"]["localCoCreationRebuild"] = {
                        "buildingId": bid,
                        "before": before_stats,
                        "afterMerge": after_merge,
                        "afterRevert": after_revert,
                        "tilesRebuiltOnMerge": after_merge.get("lastAffectedTiles"),
                        "tilesRebuiltOnRevert": after_revert.get("lastAffectedTiles"),
                        "totalRebuildCallsDelta": after_revert.get("totalRebuilds", 0) - before_stats.get("totalRebuilds", 0),
                    }

            browser.close()

        json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"\nSaved benchmark report to {json_path}")
    finally:
        server.terminate()
        try:
            server.wait(timeout=4)
        except subprocess.TimeoutExpired:
            server.kill()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
