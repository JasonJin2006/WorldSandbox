"""Automated visual QA, interactive smoke test, and same-viewpoint benchmark
comparing Original 3DBAG vs Blender-refined Amsterdam 114 buildings.

Outputs screenshots & benchmark.json under experiments/world-pipeline/reports/.
"""
from __future__ import annotations

import json
import pathlib
import time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent
REPORTS = ROOT / "reports"
SHOTS = REPORTS / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)

URL = "http://localhost:5199/"

# (name, position, target, street_mode, force_lod)
VIEWS = [
    ("overview", [-139, 146, 173], [-5, 7, 10], False, 1),
    ("birdseye", [-58, 72, 92], [-2, 8, 22], False, 1),
    ("street", [-21.0, 1.65, 29.0], [-20.855, 1.825, 28.011], True, 1),
    ("canal", [-76, 11, 78], [-62, 7, 25], False, 1),
    ("narrow", [12, 3.2, 42], [18, 5.5, 12], False, 1),
    ("facade", [-30, 8.5, 36], [-12, 9.5, 26], False, 1),
    ("roof", [-32, 36, 54], [-6, 16, 26], False, 1),
    ("lod12", [-220, 190, 250], [-5, 7, 10], False, 2),
]


def sample_perf(page, warmup_ms=1000, sample_ms=3500):
    page.wait_for_timeout(warmup_ms)
    page.evaluate("() => window.__wsDebug.resetPerf()")
    t0 = time.perf_counter()
    page.wait_for_timeout(sample_ms)
    elapsed = time.perf_counter() - t0
    stats = page.evaluate("() => window.__wsDebug.stats()")
    stats["sample_elapsed_s"] = round(elapsed, 2)
    if stats["frameMedMs"] and stats["frameMedMs"] > 0:
        stats["fps_median"] = round(1000.0 / stats["frameMedMs"], 1)
    else:
        stats["fps_median"] = None
    return stats


def main():
    errors = []
    bench = {"url": URL, "views": {}, "smoke": {}}

    with sync_playwright() as p:
        browser = p.chromium.launch(
            channel="chrome",
            headless=False,
            args=["--use-gl=angle", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: print(f"[console.{m.type}] {m.text[:300]}") if m.type == "error" else None)
        page.set_default_timeout(15000)

        page.goto(URL)
        page.wait_for_selector("canvas")
        page.wait_for_function("() => Boolean(window.__wsDebug)")
        page.wait_for_timeout(1200)

        # Verify play mode starts clean
        assert page.is_hidden("#debug") and page.is_hidden("aside"), "Play mode must start clean"
        init_stats = page.evaluate("() => window.__wsDebug.stats()")
        print("Init stats:", json.dumps(init_stats, ensure_ascii=False))
        bench["init"] = init_stats
        assert init_stats["hasBlender"], "Blender pack failed to load!"

        # Capture paired screenshots for both variants
        for variant in ("orig", "blender"):
            page.evaluate(f"() => window.__wsDebug.setVariant('{variant}')")
            page.wait_for_timeout(400)
            for name, pos, tgt, street, lod in VIEWS:
                page.evaluate(
                    "([pos, tgt, street, lod]) => { window.__wsDebug.setLodMode(lod); window.__wsDebug.setView(pos, tgt, street); }",
                    [pos, tgt, street, lod],
                )
                page.wait_for_timeout(550)
                out_path = SHOTS / f"{name}_{variant}.jpg"
                page.screenshot(path=str(out_path), quality=92)
                print(f"  captured {out_path.name}")

        # Capture debug panel screenshot on Blender variant
        page.evaluate("() => { window.__wsDebug.setVariant('blender'); window.__wsDebug.setLodMode(0); window.__wsDebug.setView([-139,146,173],[-5,7,10],false); }")
        page.keyboard.press("F3")
        page.wait_for_timeout(900)
        page.screenshot(path=str(SHOTS / "debug_blender.jpg"), quality=92)
        page.keyboard.press("Escape")

        # Interactive smoke test on Blender variant: F2 pick -> export -> import -> save -> reload -> rollback
        page.evaluate("() => window.__wsDebug.setView([-139,146,173],[-5,7,10],false)")
        page.keyboard.press("F2")
        picked = False
        for x, y in [(620, 410), (540, 380), (690, 330), (680, 480)]:
            page.mouse.click(x, y)
            page.wait_for_timeout(150)
            if page.is_visible("aside"):
                picked = (x, y)
                break
        assert picked, "Could not pick a building in F2 edit mode"
        bid = page.inner_text("#name")
        meta = page.inner_text("#meta")
        status_before = page.inner_text("#status")
        page.screenshot(path=str(SHOTS / "editor_blender.jpg"), quality=92)
        with page.expect_download() as dl_info:
            page.click("#export")
        dl = dl_info.value
        page.set_input_files(
            "#file",
            dict(name="roundtrip.glb", mimeType="model/gltf-binary", buffer=dl.path().read_bytes()),
        )
        page.wait_for_timeout(350)
        status_import = page.inner_text("#status")
        assert "通过" in status_import, f"GLB re-import failed: {status_import}"
        page.click("#save")
        page.wait_for_timeout(200)
        page.click("#back")
        page.wait_for_timeout(200)
        status_rollback = page.inner_text("#status")
        assert "0 版" in status_rollback, f"Rollback failed: {status_rollback}"
        page.keyboard.press("Escape")
        bench["smoke"] = {
            "picked_id": bid,
            "meta": meta,
            "status_before": status_before,
            "status_import": status_import,
            "status_rollback": status_rollback,
            "passed": True,
        }
        print("Smoke test passed:", bid, "|", status_before)

        # Same-viewpoint performance benchmark (overview & street)
        for view_name, pos, tgt, street in [
            ("overview", [-139, 146, 173], [-5, 7, 10], False),
            ("street", [-21.0, 1.65, 29.0], [-20.855, 1.825, 28.011], True),
        ]:
            bench["views"][view_name] = {}
            for variant in ("orig", "blender"):
                page.evaluate(
                    "([v, pos, tgt, street]) => { window.__wsDebug.setVariant(v); window.__wsDebug.setLodMode(1); window.__wsDebug.setView(pos, tgt, street); }",
                    [variant, pos, tgt, street],
                )
                st = sample_perf(page, warmup_ms=1000, sample_ms=4000)
                bench["views"][view_name][variant] = st
                print(
                    f"  bench {view_name:8s} {variant:7s}: calls={st['calls']} tris={st['triangles']} "
                    f"fps_med={st['fps_median']} frame_med={st['frameMedMs']} frame_p95={st['frameP95Ms']} "
                    f"gpu_med={st['gpuMedMs']} gpu_p95={st['gpuP95Ms']}"
                )

        browser.close()

    assert not errors, f"Page errors: {errors}"
    (REPORTS / "benchmark.json").write_text(json.dumps(bench, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Benchmark saved to {REPORTS / 'benchmark.json'}")


if __name__ == "__main__":
    main()
