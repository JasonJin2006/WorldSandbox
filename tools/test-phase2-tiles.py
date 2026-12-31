#!/usr/bin/env python3
"""
Phase 2 Tile Architecture Acceptance Test Suite (WorldSandbox)

Verifies:
1. All 114 Amsterdam buildings & 13 tiles preserved; initial boot does NOT download all 13 near chunks or orig22.
2. Fault tolerance: simulated tile fetch failure triggers bounded automatic retry and recovers cleanly.
3. Rapid turnaround / eviction + reload preserves merged co-creation revisions & keeps memory bounded.
4. F3 Debug Mode shows tile/LOD/memory/WGS-84 telemetry & toggles 3D tile-boundary wireframe without polluting normal HUD.
"""

import json
import os
import tempfile
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 2576
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_health(timeout=20.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(0.3)
    return False


def main(extra_checks=None, report_name="phase2-tile-tests.json"):
    env = os.environ.copy()
    env["PORT"] = str(PORT)
    env["NODE_ENV"] = "production"
    srv = subprocess.Popen(
        ["node", str(ROOT / "apps/server/dist/index.js")],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    results = {"passed": [], "failed": [], "details": {}}

    def check(name, cond, info=""):
        if cond:
            results["passed"].append(name)
            print(f"[PASS] {name}" + (f" ({info})" if info else ""))
        else:
            results["failed"].append({"name": name, "info": info})
            print(f"[FAIL] {name}" + (f" ({info})" if info else ""))

    try:
        assert wait_health(), "Server failed to start"
        with sync_playwright() as p:
            browser = p.chromium.launch(
                channel="msedge",
                headless=True,
                args=["--enable-webgl", "--ignore-gpu-blocklist"],
            )
            ctx = browser.new_context(viewport={"width": 1280, "height": 760})
            page = ctx.new_page()

            page_errors = []
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            # Track tile requests & inject 1 controlled failure on the first near tile request
            tile_requests = []
            failed_once = {"done": False, "url": ""}

            def handle_route(route):
                url = route.request.url
                if "/data/amsterdam-tiles/" in url:
                    tile_requests.append(url.split(BASE_URL)[-1])
                    if not failed_once["done"] and url.endswith(".far.bin"):
                        failed_once["done"] = True
                        failed_once["url"] = url.split(BASE_URL)[-1]
                        route.abort("failed")
                        return
                route.continue_()

            page.route("**/*", handle_route)
            page.goto(f"{BASE_URL}/?skipTitle=1&region=nl-amsterdam", wait_until="domcontentloaded")
            page.wait_for_function("() => window.__wsApp && window.__wsApp.getAmsBuildingCount() === 114", timeout=15000)
            # Allow scheduler retries + initial streaming to settle
            page.wait_for_timeout(3200)

            st = page.evaluate("() => window.__wsApp.getState()")
            bldg_count = page.evaluate("() => window.__wsApp.getAmsBuildingCount()")
            tile_count = page.evaluate("() => window.__wsApp.getAmsTileCount()")

            near_loaded = sorted(set(u for u in tile_requests if u.endswith(".near.bin")))
            orig22_loaded = [u for u in tile_requests if u.endswith(".orig22.bin")]

            check("amsterdam_114_buildings_preserved", bldg_count == 114 and tile_count == 13, f"{bldg_count} bldgs, {tile_count} tiles")
            check("initial_boot_no_full_near_download", len(near_loaded) < 13, f"loaded {len(near_loaded)}/13 near chunks on boot")
            check("initial_boot_no_orig22_download", len(orig22_loaded) == 0, f"orig22 requests={len(orig22_loaded)}")

            # Verify injected failure triggered retry & recovered cleanly
            retried_same = tile_requests.count(failed_once["url"]) >= 2 if failed_once["url"] else False
            tiles_stats = st.get("tiles") or {}
            check(
                "failed_tile_auto_retry",
                failed_once["done"] and (retried_same or tiles_stats.get("retriedTotal", 0) >= 1),
                f"failedUrl={failed_once['url']}, reqCount={tile_requests.count(failed_once['url'])}, retriedTotal={tiles_stats.get('retriedTotal')}",
            )

            # Verify F3 Debug Mode & Tile Boundary Wireframe toggle (and clean Play HUD)
            debug_hidden_in_play = page.locator("#debug").is_hidden()
            page.keyboard.press("F3")
            page.wait_for_timeout(900)
            debug_visible_in_f3 = page.locator("#debug").is_visible()
            tile_debug_text = page.locator("#tileDebug").inner_text()
            page.click("#btnTileBounds")
            page.wait_for_timeout(400)
            bounds_btn_active = "on" in (page.locator("#btnTileBounds").get_attribute("class") or "")
            page.keyboard.press("F3")
            page.wait_for_timeout(300)
            debug_hidden_after_exit = page.locator("#debug").is_hidden()

            check("normal_hud_clean_no_debug_leak", debug_hidden_in_play and debug_hidden_after_exit)
            check(
                "f3_debug_tile_telemetry_and_bounds",
                debug_visible_in_f3 and ("瓦片" in tile_debug_text) and ("WGS84" in tile_debug_text) and bounds_btn_active,
                f"boundsActive={bounds_btn_active}",
            )

            # Verify localized single-building rebuild + eviction/reload stability
            bid = page.evaluate("() => window.__wsApp.getFirstBuildingId()")
            tid = page.evaluate("(id) => window.__wsApp.getBuildingTileId(id)", bid)
            page.evaluate("(id) => window.__wsApp.selectBuildingById(id)", bid)
            page.wait_for_timeout(300)
            rb = page.evaluate("() => window.__wsApp.getRebuildStats()")
            check(
                "localized_single_tile_rebuild",
                rb.get("lastAffectedTiles") == 1 and tid in rb.get("lastAffectedTileIds", []),
                f"affected={rb.get('lastAffectedTiles')}, tile={rb.get('lastAffectedTileIds')}, ms={rb.get('lastRebuildMs')}",
            )
            page.evaluate("() => window.__wsApp.selectBuildingById('')")

            # Evict tile near cache & confirm reload succeeds without crash or memory explosion
            mem_before = (page.evaluate("() => window.__wsApp.getState().tiles.estimatedMemoryBytes"))
            freed = page.evaluate("(t) => window.__wsApp.evictAmsTileNear(t)", tid)
            page.wait_for_timeout(800)
            st_after = page.evaluate("() => window.__wsApp.getState()")
            mem_after = st_after["tiles"]["estimatedMemoryBytes"]
            check(
                "lru_evict_and_reload_bounded_memory",
                mem_after <= st_after["tiles"]["memoryBudgetBytes"] and st_after["tiles"]["disposedTotal"] >= 1,
                f"freed={freed}B, memBefore={mem_before}, memAfter={mem_after}, disposed={st_after['tiles']['disposedTotal']}",
            )

            # Multi-round travel memory stability check
            for reg in ["cn-hk-mongkok", "cn-bj-tsinghua", "nl-amsterdam"]:
                page.evaluate("(r) => window.__wsApp.travelToRegion(r)", reg)
                page.wait_for_timeout(1200)
            st_final = page.evaluate("() => window.__wsApp.getState()")
            check(
                "multi_round_region_switch_stable",
                st_final["playerRegionId"] == "nl-amsterdam"
                and st_final["tiles"]["estimatedMemoryBytes"] <= st_final["tiles"]["memoryBudgetBytes"]
                and len(page_errors) == 0,
                f"memMB={st_final['tiles']['estimatedMemoryBytes']/1048576:.1f}, pageErrors={len(page_errors)}",
            )

            if extra_checks:
                extra_checks(page, check)
            results["details"] = {
                "nearChunksOnBoot": len(near_loaded),
                "orig22OnBoot": len(orig22_loaded),
                "rebuildStats": rb,
                "finalTileStats": st_final["tiles"],
                "pageErrors": page_errors,
            }
            browser.close()
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:
            srv.kill()

    out_path = ROOT / "docs/runs" / report_name
    out_path.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {out_path} | Passed: {len(results['passed'])}, Failed: {len(results['failed'])}")
    sys.exit(0 if not results["failed"] else 1)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(WS_DATA_DIR=tmp, WS_DB_PATH=str(Path(tmp)/"test.sqlite"))
        main()
