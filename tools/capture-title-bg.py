#!/usr/bin/env python3
"""Capture a clean 1920x1080 (16:9) HUD-free Amsterdam canal street screenshot for main menu design."""
import os
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 2582
BASE_URL = f"http://127.0.0.1:{PORT}"
OUT_PATH = ROOT / "design/visual/title-bg-amsterdam-1920x1080.png"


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


def main():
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
    try:
        assert wait_health(), "Server failed to start"
        with sync_playwright() as p:
            browser = p.chromium.launch(
                channel="msedge",
                headless=True,
                args=["--enable-webgl", "--ignore-gpu-blocklist"],
            )
            ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
            page = ctx.new_page()
            page.goto(f"{BASE_URL}/?skipTitle=1&region=nl-amsterdam", wait_until="domcontentloaded")
            page.wait_for_function("() => window.__wsApp && window.__wsApp.getAmsBuildingCount() === 114", timeout=15000)

            # Frame Singel canal + bridge + Dutch gabled houses center-right, leaving open water/sky on the left
            # Camera positioned over the west/south canal looking slightly northeast-north along the facades
            page.evaluate("() => window.__wsApp.setCamera([-103.5, 5.2, 86.0], [-70.0, 7.2, 34.0], 46)")
            # Wait for high-LOD near tiles + canal reflection to finish streaming and settle
            page.wait_for_timeout(3500)

            # Hide ALL UI/HUD/overlays/labels/cursor cleanly
            page.evaluate("""() => {
                for (const el of document.querySelectorAll('body > *:not(canvas#app)')) {
                    el.style.display = 'none';
                }
                document.body.style.cursor = 'none';
            }""")
            page.wait_for_timeout(400)
            OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(OUT_PATH))
            print(f"Saved clean 1920x1080 screenshot to {OUT_PATH} ({OUT_PATH.stat().st_size} bytes)")
            browser.close()
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:
            srv.kill()


if __name__ == "__main__":
    main()
