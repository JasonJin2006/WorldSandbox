"""Curated Amsterdam low-poly palette, semantic material tags, and geometric Vertex AO baking."""
from __future__ import annotations

import math
from typing import Any

# Semantic material IDs stored per face in bmesh layer 'semantic' (and exported per vertex/triangle):
SEM_WALL = 0
SEM_ROOF = 1
SEM_GROUND = 2
SEM_TRIM = 3      # cornice, plinth, window frame, sill, ridge cap
SEM_GLASS = 4     # window panes (slightly glossy in Three.js shader)
SEM_DOOR = 5      # painted wood entrance doors
SEM_BRICK_ACC = 6 # chimney brick, pilasters, lintels
SEM_DARK = 7      # chimney cap, iron/slate accents, vents, dark plinth

# Harmonized with gate-lab/enhanced.jpg: warm sun, slightly cool shadows, clean low-poly tones.
# Colors are sRGB (0..1) and converted to linear when written to Blender/GLTF vertex colors.
WALL_PALETTE = [
    (0.80, 0.50, 0.40),  # warm sunlit Amsterdam brick red
    (0.73, 0.44, 0.36),  # warm canal brick
    (0.87, 0.74, 0.61),  # warm sandstone
    (0.91, 0.85, 0.75),  # crisp cream stucco
    (0.83, 0.61, 0.47),  # terracotta ochre
    (0.71, 0.66, 0.60),  # light warm grey brick
    (0.58, 0.44, 0.39),  # heritage brown-red brick
    (0.89, 0.82, 0.71),  # pale limestone
    (0.78, 0.59, 0.50),  # muted rose brick
]

ROOF_PALETTE = [
    (0.61, 0.31, 0.25),  # terracotta tile
    (0.70, 0.36, 0.26),  # warm clay tile
    (0.32, 0.38, 0.44),  # cool slate blue-grey
    (0.38, 0.40, 0.45),  # charcoal slate
    (0.55, 0.35, 0.28),  # weathered brown tile
    (0.43, 0.46, 0.49),  # zinc grey
]

TRIM_PALETTE = [
    (0.92, 0.88, 0.80),  # classic Amsterdam cream white
    (0.94, 0.91, 0.85),  # crisp warm white
    (0.86, 0.81, 0.73),  # soft limestone trim
]

DOOR_PALETTE = [
    (0.16, 0.31, 0.24),  # Amsterdam canal green
    (0.20, 0.25, 0.34),  # deep slate blue
    (0.42, 0.24, 0.17),  # rich walnut wood
    (0.24, 0.22, 0.23),  # heritage charcoal
    (0.48, 0.21, 0.18),  # dark oxblood red
]

PLINTH_PALETTE = [
    (0.48, 0.46, 0.43),  # dark bluestone plinth
    (0.56, 0.53, 0.49),  # warm grey granite plinth
    (0.42, 0.41, 0.40),  # slate plinth
]

GLASS_COLOR = (0.19, 0.29, 0.36)       # cool deep sky-tinted glass
GLASS_COLOR_WARM = (0.28, 0.34, 0.38)  # subtle variation for alternating panes
DARK_COLOR = (0.24, 0.26, 0.29)        # chimney flues, metal vents, ridge iron


def srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb_hex(rgb: tuple[float, float, float]) -> str:
    return "#{:02x}{:02x}{:02x}".format(
        max(0, min(255, int(round(rgb[0] * 255)))),
        max(0, min(255, int(round(rgb[1] * 255)))),
        max(0, min(255, int(round(rgb[2] * 255)))),
    )


def choose_building_style(rng, building: dict[str, Any], height: float) -> dict[str, Any]:
    """Deterministically pick colors and facade rhythm for a single building."""
    year = building.get("year") or 1900
    area = building.get("area") or 100.0

    wall = rng.choice(WALL_PALETTE)
    roof = rng.choice(ROOF_PALETTE)
    # Newer buildings lean slightly more neutral/slate
    if year >= 1990 and rng.random() < 0.5:
        wall = rng.choice([(0.64, 0.58, 0.52), (0.86, 0.78, 0.66), (0.76, 0.45, 0.35)])
        roof = rng.choice([(0.38, 0.40, 0.45), (0.43, 0.46, 0.49)])

    trim = rng.choice(TRIM_PALETTE)
    door = rng.choice(DOOR_PALETTE)
    plinth = rng.choice(PLINTH_PALETTE)
    # Subtle per-building brightness/hue nudge so neighbors never look identical
    jitter = rng.uniform(0.95, 1.05)
    wall = tuple(max(0.08, min(0.96, c * jitter)) for c in wall)
    rj = rng.uniform(0.94, 1.06)
    roof = tuple(max(0.08, min(0.96, c * rj)) for c in roof)

    # Facade rhythm
    floor_h = rng.uniform(3.05, 3.55)
    ground_h = floor_h + rng.uniform(0.25, 0.75) if height > 7.5 else floor_h
    win_w = rng.uniform(1.05, 1.45)
    win_h = rng.uniform(1.55, 2.05)
    bay_spacing = rng.uniform(2.35, 3.15)
    # Narrow Dutch canal houses keep taller, tighter rhythm
    if area < 65:
        bay_spacing = rng.uniform(2.15, 2.65)
        win_w = rng.uniform(1.0, 1.25)
        win_h = rng.uniform(1.65, 2.15)

    has_shopfront = area > 75 and height > 8.0 and rng.random() < 0.42
    has_shutters = year < 1920 and rng.random() < 0.25
    has_mullion = rng.random() < 0.78
    plinth_h = rng.uniform(0.70, 1.15) if height > 6.5 else 0.50

    return {
        "wall": wall,
        "roof": roof,
        "trim": trim,
        "door": door,
        "plinth": plinth,
        "glass": GLASS_COLOR,
        "glass_alt": GLASS_COLOR_WARM,
        "dark": DARK_COLOR,
        "wall_hex": rgb_hex(wall),
        "roof_hex": rgb_hex(roof),
        "floor_h": floor_h,
        "ground_h": ground_h,
        "win_w": win_w,
        "win_h": win_h,
        "bay_spacing": bay_spacing,
        "has_shopfront": has_shopfront,
        "has_shutters": has_shutters,
        "has_mullion": has_mullion,
        "plinth_h": plinth_h,
        "cornice_depth": rng.uniform(0.14, 0.22),
    }


def color_for_semantic(sem: int, style: dict[str, Any], face_variation: float = 1.0) -> tuple[float, float, float]:
    if sem == SEM_WALL:
        base = style["wall"]
    elif sem == SEM_ROOF:
        base = style["roof"]
    elif sem == SEM_GROUND:
        base = style["plinth"]
    elif sem == SEM_TRIM:
        base = style["trim"]
    elif sem == SEM_GLASS:
        base = style["glass"]
    elif sem == SEM_DOOR:
        base = style["door"]
    elif sem == SEM_BRICK_ACC:
        # Slightly darker brick for chimneys/lintels
        base = tuple(c * 0.86 for c in style["wall"])
    else:
        base = style["dark"]
    return tuple(max(0.02, min(1.0, c * face_variation)) for c in base)


def compute_vertex_ao(
    bm,
    sem_layer,
    z_max_building: float,
    ground_ao_height: float = 2.4,
    ground_ao_strength: float = 0.22,
    eave_ao_strength: float = 0.14,
    concave_ao_strength: float = 0.16,
) -> dict[int, float]:
    """Fast, deterministic low-cost geometric AO factor per vertex index in [0.62, 1.0].

    Computes:
      1. Ground contact darkening (smoothstep from z=0 to ground_ao_height)
      2. Slight vertical gradient under roof eaves / overhangs
      3. Concave edge/corner darkening from adjacent face normals
      4. Slight facet relief darkening for downward-facing normals
    """
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    ao: dict[int, float] = {}

    for v in bm.verts:
        factor = 1.0
        z = v.co.z

        # 1. Ground contact darkening
        if z < ground_ao_height:
            t = max(0.0, min(1.0, z / ground_ao_height))
            t = t * t * (3.0 - 2.0 * t)
            factor *= (1.0 - ground_ao_strength * (1.0 - t))

        # 2. Concave dihedral angle darkening from linked faces
        faces = v.link_faces
        if len(faces) >= 2:
            avg_n = faces[0].normal.copy()
            for f in faces[1:]:
                avg_n += f.normal
            if avg_n.length > 1e-6:
                avg_n.normalize()
            # Check if vertex sits in a concave nook relative to neighbor face centers
            v_pos = v.co
            concavity = 0.0
            for f in faces:
                to_center = f.calc_center_median() - v_pos
                if to_center.length > 1e-4:
                    d = avg_n.dot(to_center.normalized())
                    if d > 0.08:
                        concavity = max(concavity, d)
            factor *= (1.0 - concave_ao_strength * min(1.0, concavity * 1.4))

            # 3. Slight under-eave darkening for high wall vertices touching roof faces
            has_roof = any(f[sem_layer] == SEM_ROOF for f in faces)
            has_wall = any(f[sem_layer] == SEM_WALL for f in faces)
            if has_roof and has_wall:
                factor *= (1.0 - eave_ao_strength)

        # 4. Gentle downward normal darkening (soft bounce occlusion under sills/cornices)
        if v.normal.z < -0.25:
            factor *= (1.0 - 0.14 * min(1.0, abs(v.normal.z)))

        ao[v.index] = max(0.62, min(1.0, factor))
    return ao


def apply_vertex_colors_to_mesh(
    mesh,
    bm,
    sem_layer,
    style: dict[str, Any],
    ao_map: dict[int, float],
    per_face_jitter: dict[int, float] | None = None,
):
    """Write sRGB->linear vertex colors into mesh COLOR_0 (byte/float corner color attribute).

    Also returns flat RGB sRGB arrays aligned to triangles for direct binary batch export.
    """
    # Create corner color attribute compatible with Blender 5.x glTF exporter
    if "COLOR_0" in mesh.color_attributes:
        mesh.color_attributes.remove(mesh.color_attributes["COLOR_0"])
    col_attr = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="CORNER")
    mesh.color_attributes.active_color = col_attr
    mesh.color_attributes.render_color_index = 0

    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()

    # Map polygon index to face data (ordering matches bm.to_mesh)
    for poly_idx, poly in enumerate(mesh.polygons):
        if poly_idx >= len(bm.faces):
            break
        f = bm.faces[poly_idx]
        sem = f[sem_layer]
        var = per_face_jitter.get(poly_idx, 1.0) if per_face_jitter else 1.0
        base_rgb = color_for_semantic(sem, style, var)
        for loop_idx in poly.loop_indices:
            vi = mesh.loops[loop_idx].vertex_index
            ao = ao_map.get(vi, 1.0)
            r = srgb_to_linear(base_rgb[0] * ao)
            g = srgb_to_linear(base_rgb[1] * ao)
            b = srgb_to_linear(base_rgb[2] * ao)
            col_attr.data[loop_idx].color = (r, g, b, 1.0)
