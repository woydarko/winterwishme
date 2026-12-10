import math
import os
import random
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    bake_vertical_gradient,
    create_bmesh_object,
    export_glb,
    faceted_box,
    faceted_ellipsoid,
    faceted_prism,
    fill_vertex_color,
    join_objects,
    lathe_profile,
    make_material,
    parse_out_arg,
    reset_scene,
    swept_tube,
    unify_vertex_colored_mesh,
)


# Low-poly wood: boards get a gridded top so each face can carry its own grain colour (CORNER-domain vertex colours,
# flat shaded), plus a chamfered top edge, a slight bow, knots and darker end grain. Three board tones alternate.
WOOD_TONES = ((0.50, 0.30, 0.16), (0.44, 0.26, 0.14), (0.55, 0.35, 0.20))


def _face_colours(obj, colour_of):
    mesh = obj.data
    if "Col" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    col = mesh.color_attributes["Col"]
    for poly in mesh.polygons:
        r, g, b = colour_of(poly.center, poly.normal)
        for li in poly.loop_indices:
            col.data[li].color = (r, g, b, 1.0)


def wood_board(name, w, d, h, loc, mat, seed, rot_z=0.0):
    """A board w (x) by d (y) by h, top centred at loc[2] + h/2."""
    rng = random.Random(seed)
    nx, ny = max(3, round(w / 0.2)), max(3, round(d / 0.028))  # long thin faces: streaks run with the grain
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=nx, y_segments=ny, size=1.0)
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    sx, sy = w / (max(xs) - min(xs)), d / (max(ys) - min(ys))
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z = -h / 2
    top = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:], use_keep_orig=True)
    top_verts = [e for e in top["geom"] if isinstance(e, bmesh.types.BMVert)]
    bow, twist = rng.uniform(-0.004, 0.004), rng.uniform(-0.03, 0.03)
    cham = min(0.008, h * 0.2)
    for v in top_verts:
        x, y = v.co.x, v.co.y
        v.co.z = h / 2 + bow * (1 - (2 * x / w) ** 2) + twist * x * y + rng.uniform(-0.0012, 0.0012)
        if abs(abs(x) - w / 2) < 1e-6 or abs(abs(y) - d / 2) < 1e-6:  # chamfer the top rim
            v.co.x -= math.copysign(cham, x) if abs(abs(x) - w / 2) < 1e-6 else 0.0
            v.co.y -= math.copysign(cham, y) if abs(abs(y) - d / 2) < 1e-6 else 0.0
            v.co.z -= cham * 0.6
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = create_bmesh_object(name, bm, mat=mat, clean=False)
    base = WOOD_TONES[seed % len(WOOD_TONES)]
    base = tuple(c * rng.uniform(0.93, 1.06) for c in base)
    knots = [(rng.uniform(-w * 0.4, w * 0.4), rng.uniform(-d * 0.25, d * 0.25), rng.uniform(0.02, 0.035)) for _ in range(rng.randint(0, 2))]
    ph1, ph2, freq = rng.uniform(0, 6.3), rng.uniform(0, 6.3), rng.uniform(5.0, 8.0)

    def colour(c, n):
        u = c.x / w + 0.5
        f = 0.86 + 0.2 * (0.5 + 0.5 * math.sin((c.y / d * freq + 0.3 * math.sin(u * 5 + ph1) + 0.1 * math.sin(u * 13 + ph2)) * math.tau))
        for kx, ky, kr in knots:
            k = math.hypot((c.x - kx) / (kr * 1.7), (c.y - ky) / kr)
            f *= 0.55 + 0.25 * k if k < 1 else (0.9 if k < 1.9 else 1.0)
        if u < 0.03 or u > 0.97:
            f *= 0.8  # end grain
        if n.z < 0.5:
            f *= 0.68 if n.z > -0.5 else 0.5  # sides, underside
        f *= rng.uniform(0.985, 1.015)
        return tuple(ch * f for ch in base)

    _face_colours(obj, colour)
    obj.location = loc
    obj.rotation_euler = (0.0, 0.0, rot_z)
    return obj


def wood_tint(obj, base, dark=0.62):
    """Per-face grain mosaic plus a darker underside for already-joined frame wood (world-space faces)."""
    zs = [v.co.z for v in obj.data.vertices]
    lo, span = min(zs), max(1e-5, max(zs) - min(zs))

    def colour(c, n):
        h = math.sin(c.x * 12.9898 + c.y * 78.233 + c.z * 37.719) * 43758.5453
        f = (0.84 + 0.2 * (h - math.floor(h))) * (dark + (1 - dark) * (c.z - lo) / span)
        f *= 1.0 if n.z > 0.5 else 0.8
        return tuple(ch * f for ch in base)

    _face_colours(obj, colour)


def build_decor(mat):
    """Table dressing on Santa's side: his eggnog mug, a cookie plate, a pine sprig with berries and cones."""
    parts = []
    # Eggnog mug (santa.py's mug, 1.25x), right of Santa's slots
    mx, my, k = 0.50, 1.045, 1.25
    body = lathe_profile("Mug", [(0, 0), (0.068 * k, 0), (0.076 * k, 0.118 * k), (0.064 * k, 0.134 * k), (0.056 * k, 0.110 * k), (0, 0.110 * k)], mat, segments=12)
    body.location = (mx, my, 0.79)
    bake_vertical_gradient(body, (0.08, 0.24, 0.14, 1.0), PALETTE["mug_green"])
    handle = swept_tube("MugHandle", [(mx + 0.066 * k, my, 0.79 + 0.096 * k), (mx + 0.108 * k, my, 0.79 + 0.082 * k), (mx + 0.108 * k, my, 0.79 + 0.040 * k), (mx + 0.066 * k, my, 0.79 + 0.028 * k)], [0.013 * k] * 4, mat, sides=6, subdiv_per_seg=1)
    fill_vertex_color(handle, PALETTE["mug_green"])
    foam = faceted_ellipsoid("Foam", 0.058 * k, (1.0, 1.0, 0.46), (mx, my, 0.79 + 0.122 * k), mat, subdivisions=1)
    fill_vertex_color(foam, PALETTE["eggnog"])
    cinn = faceted_prism("Cinnamon", 6, 0.009, 0.008, 0.09, (mx + 0.025, my - 0.005, 0.79 + 0.15 * k), mat, rot=(0.15, 0.35, 0.0), bevel_w=0.001)
    fill_vertex_color(cinn, (0.40, 0.18, 0.07, 1.0))
    parts += [body, handle, foam, cinn]

    # Cookie plate, left of Santa's slots
    px, py = -0.49, 1.05
    plate = lathe_profile("Plate", [(0, 0), (0.065, 0), (0.1, 0.014), (0.094, 0.018), (0.06, 0.006), (0, 0.006)], mat, segments=16)
    plate.location = (px, py, 0.786)
    _face_colours(plate, lambda c, n: PALETTE["red"][:3] if math.hypot(c.x, c.y) > 0.08 else PALETTE["ceramic"][:3])
    parts.append(plate)
    rng = random.Random(7)
    for i, (cx, cy, cz, tilt) in enumerate(((-0.035, -0.02, 0.80, 0.0), (0.04, 0.015, 0.80, 0.0), (0.0, 0.035, 0.812, 0.12), (-0.01, -0.03, 0.83, 0.55))):
        ck = faceted_prism(f"Cookie_{i}", 9, 0.042, 0.04, 0.014, (px + cx, py + cy, cz), mat, rot=(tilt, 0.0, rng.uniform(0, 3)), bevel_w=0.003)
        fill_vertex_color(ck, (0.70, 0.43, 0.20, 1.0))
        parts.append(ck)
        for j in range(3):  # chocolate chips
            a = rng.uniform(0, math.tau)
            r = rng.uniform(0.008, 0.028)
            chip = faceted_ellipsoid(f"Chip_{i}_{j}", 0.006, (1, 1, 0.6), (px + cx + r * math.cos(a), py + cy + r * math.sin(a) * math.cos(tilt), cz + 0.007 + r * math.sin(a) * math.sin(tilt)), mat, subdivisions=1)
            fill_vertex_color(chip, (0.18, 0.09, 0.05, 1.0))
            parts.append(chip)

    # Pine sprig with holly berries and two cones, on the right end of the table
    sx, sy = 0.82, 0.05
    for i, (ang, ln) in enumerate(((0.0, 0.22), (0.5, 0.16), (-0.45, 0.17), (2.9, 0.14))):
        dx, dy = math.cos(ang) * ln, math.sin(ang) * ln
        stem = swept_tube(f"Twig_{i}", [(sx, sy, 0.79), (sx + dx * 0.5, sy + dy * 0.5, 0.795), (sx + dx, sy + dy, 0.792)], [0.006, 0.005, 0.003], mat, sides=5, subdiv_per_seg=1)
        fill_vertex_color(stem, (0.30, 0.17, 0.08, 1.0))
        parts.append(stem)
        for t in (0.25, 0.45, 0.65, 0.85):  # needle clumps along the twig
            for side in (-1, 1):
                nd = faceted_prism(f"Needles_{i}_{t}_{side}", 4, 0.012, 0.002, 0.06, (sx + dx * t - side * dy * 0.12, sy + dy * t + side * dx * 0.12, 0.80), mat, rot=(math.pi / 2, 0.0, ang + side * 0.9), bevel_w=0.0)
                fill_vertex_color(nd, PALETTE["green"] if (i + side) % 2 else PALETTE["light_green"])
                parts.append(nd)
    for j, (bx, by) in enumerate(((0.0, 0.0), (0.022, 0.012), (0.008, -0.022))):
        berry = faceted_ellipsoid(f"Berry_{j}", 0.014, (1, 1, 1), (sx + bx, sy + by, 0.81), mat, subdivisions=1)
        fill_vertex_color(berry, PALETTE["ruby"])
        parts.append(berry)
    for j, (cx, cy, rz) in enumerate(((-0.10, -0.10, 0.6), (0.09, 0.14, -0.4))):
        cone = faceted_ellipsoid(f"Cone_{j}", 0.035, (0.75, 1.25, 0.75), (sx + cx, sy + cy, 0.815), mat, subdivisions=1, noise_amp=0.18, seed=40 + j)
        cone.rotation_euler = (0.0, 0.0, rz)
        bake_vertical_gradient(cone, (0.24, 0.12, 0.05, 1.0), (0.46, 0.27, 0.12, 1.0))
        parts.append(cone)
    return parts


def build_table():
    reset_scene()

    mat_wood = make_material("WoodPlanks", PALETTE["wood"], roughness=0.78, use_vertex_color=True)
    mat_dark_wood = make_material("WoodFrame", PALETTE["wood_dark"], roughness=0.82, use_vertex_color=True)
    mat_felt = make_material("TrayFelt", PALETTE["felt"], roughness=0.92)
    mat_snow = make_material("TableSnow", PALETTE["snow"], roughness=0.55, use_vertex_color=True)
    mat_iron = make_material("BoltIron", PALETTE["charcoal"], roughness=0.45, metallic=0.7)
    mat_brass = make_material("TrayPin", PALETTE["gold"], roughness=0.30, metallic=0.8)

    wood_parts = []
    frame_parts = []
    felt_parts = []
    iron_parts = []

    # 7 beveled tabletop planks spanning depth Y in [-1.15, +1.15] (2.30 m long -> 2x original)
    num_planks = 7
    plank_w = 2.24
    plank_d = 0.302
    plank_h = 0.064
    for i in range(num_planks):
        py = -0.975 + i * 0.325
        wobble = random.Random(i).uniform(-0.02, 0.02)
        p = wood_board(f"Plank_{i}", plank_w + wobble, plank_d, plank_h, (wobble * 0.5, py, 0.748), mat_wood, seed=i, rot_z=random.Random(50 + i).uniform(-0.004, 0.004))
        wood_parts.append(p)
        for nx in (-0.84, 0.84):  # nail heads over the aprons
            for ny in (-0.09, 0.09):
                nail = faceted_prism(f"Nail_{i}_{nx}_{ny}", 6, 0.009, 0.008, 0.004, (nx, py + ny, 0.781), mat_iron, bevel_w=0.0)
                iron_parts.append(nail)

    # Under-frame aprons, A-frame trestle legs & longitudinal bench stringers
    for sx in (-0.84, 0.84):
        frame_parts.append(faceted_box(f"Apron_{sx}", 0.10, 2.10, 0.085, (sx, 0.0, 0.675), mat_dark_wood, bevel_w=0.009))
        frame_parts.append(
            faceted_box(f"LegF_{sx}", 0.095, 0.11, 0.84, (sx, -0.44, 0.36), mat_dark_wood, rot=(0.40, 0.0, 0.0), bevel_w=0.009)
        )
        frame_parts.append(
            faceted_box(f"LegB_{sx}", 0.095, 0.11, 0.84, (sx, 0.44, 0.36), mat_dark_wood, rot=(-0.40, 0.0, 0.0), bevel_w=0.009)
        )
        frame_parts.append(faceted_box(f"Stringer_{sx}", 0.09, 3.38, 0.09, (sx, 0.0, 0.34), mat_dark_wood, bevel_w=0.009))

    frame_parts.append(faceted_box("CenterBeam", 1.72, 0.09, 0.08, (0.0, 0.0, 0.34), mat_dark_wood, bevel_w=0.008))

    # Benches at y_blender = -1.55 (player) & +1.55 (santa), seat top at z = 0.44
    for label, by in (("PlayerBench", -1.55), ("SantaBench", 1.55)):
        for sub, dy in ((0, -0.09), (1, 0.09)):
            bp = wood_board(f"{label}_{sub}", 2.08, 0.165, 0.062, (0.0, by + dy, 0.409), mat_wood, seed=20 + sub + (2 if by > 0 else 0))
            wood_parts.append(bp)

    # Hex iron carriage bolt heads + washers on bench ends & leg joints
    for sx in (-0.84, 0.84):
        for by in (-1.55, 1.55):
            washer = faceted_prism(f"Washer_{sx}_{by}", 8, 0.026, 0.026, 0.006, (sx, by, 0.443), mat_iron, bevel_w=0.001)
            bolt = faceted_prism(f"Bolt_{sx}_{by}", 6, 0.016, 0.015, 0.014, (sx, by, 0.451), mat_iron, bevel_w=0.002)
            iron_parts.extend([washer, bolt])

    # 8 Detailed Recessed Beveled Item Trays (4 player at y=-0.76, 4 santa at y=+0.80)
    player_xs = (-0.60, -0.20, 0.20, 0.60)
    santa_xs = (-0.70, -0.28, 0.28, 0.70)
    for side_name, xs, sy in (("Player", player_xs, -0.76), ("Santa", santa_xs, 0.80)):
        for idx, sx in enumerate(xs):
            # Wood base rim slab cleanly above plank top (z = 0.780..0.786)
            frame_parts.append(faceted_box(f"TrayBase_{side_name}_{idx}", 0.33, 0.28, 0.010, (sx, sy, 0.783), mat_dark_wood, bevel_w=0.003))
            # Recessed dark felt pad clearly offset above TrayBase (top at z = 0.793 -> zero z-fighting!)
            felt_parts.append(faceted_box(f"Felt_{side_name}_{idx}", 0.28, 0.23, 0.010, (sx, sy, 0.788), mat_felt, bevel_w=0.003))
            # 4 mitered raised tray rails with wood-grain bevel
            frame_parts.append(faceted_box(f"RailF_{side_name}_{idx}", 0.33, 0.028, 0.026, (sx, sy - 0.13, 0.796), mat_dark_wood, bevel_w=0.006))
            frame_parts.append(faceted_box(f"RailB_{side_name}_{idx}", 0.33, 0.028, 0.026, (sx, sy + 0.13, 0.796), mat_dark_wood, bevel_w=0.006))
            frame_parts.append(faceted_box(f"RailL_{side_name}_{idx}", 0.028, 0.24, 0.026, (sx - 0.15, sy, 0.796), mat_dark_wood, bevel_w=0.006))
            frame_parts.append(faceted_box(f"RailR_{side_name}_{idx}", 0.028, 0.24, 0.026, (sx + 0.15, sy, 0.796), mat_dark_wood, bevel_w=0.006))
            # Brass corner pins on tray rails
            for cx in (-0.15, 0.15):
                for cy in (-0.13, 0.13):
                    pin = faceted_prism(f"Pin_{side_name}_{idx}_{cx}_{cy}", 6, 0.006, 0.006, 0.008, (sx + cx, sy + cy, 0.810), mat_brass, bevel_w=0.001)
                    fill_vertex_color(pin, PALETTE["gold"])
                    iron_parts.append(pin)

    # Continuous lumpy snow drift draped along each table end (one swept roll, no bead gaps) + icicles
    snow_parts = []
    for side_x in (-1.0, 1.0):
        pts, rads = [], []
        for k in range(9):
            yy = -1.02 + k * 0.255
            pts.append((side_x * (1.02 + 0.02 * math.sin(k * 1.7)), yy, 0.79))
            rads.append(0.075 + 0.028 * ((k * 5) % 3) / 2.0)
        drift = swept_tube(f"SnowDrift_{side_x}", pts, rads, mat_snow, sides=8, subdiv_per_seg=2, aspect_xy=(1.55, 0.55))
        snow_parts.append(drift)
        for k in range(7):
            yy = -0.90 + k * 0.30 + 0.05 * math.sin(k * 2.3)
            length = 0.05 + 0.035 * ((k * 3) % 4) / 3.0
            ice = faceted_prism(f"Icicle_{side_x}_{k}", 5, 0.016, 0.002, length, (side_x * 1.105, yy, 0.716 - length * 0.5), mat_snow, bevel_w=0.0)
            fill_vertex_color(ice, PALETTE["ice"])
            snow_parts.append(ice)
    for bx in (-0.92, 0.92):
        for by in (-1.55, 1.55):
            sb = faceted_ellipsoid(f"BenchSnow_{bx}_{by}", 0.125, (1.25, 1.15, 0.46), (bx, by, 0.446), mat_snow, subdivisions=2, noise_amp=0.10, seed=120 + int(bx * 10 + by * 10))
            snow_parts.append(sb)

    # Diagonal braces from the centre beam up to each apron (classic picnic-table bracing)
    for sx in (-1.0, 1.0):
        brace = faceted_box(f"Brace_{sx}", 0.07, 0.07, 0.62, (sx * 0.56, 0.0, 0.50), mat_dark_wood, rot=(0.0, -sx * 0.95, 0.0), bevel_w=0.008)
        frame_parts.append(brace)
    # Carriage bolts where legs meet aprons and stringers
    for sx in (-0.84, 0.84):
        for by, bz in ((-0.18, 0.66), (0.18, 0.66), (-0.62, 0.34), (0.62, 0.34)):
            bolt = faceted_prism(f"LegBolt_{sx}_{by}", 6, 0.017, 0.015, 0.012, (sx + (0.054 if sx > 0 else -0.054), by, bz), mat_iron, rot=(0.0, math.pi / 2, 0.0), bevel_w=0.002)
            iron_parts.append(bolt)

    wood_joined = join_objects("TablePlanks", wood_parts, mat=mat_wood)

    frame_joined = join_objects("TableFrame", frame_parts, mat=mat_dark_wood)
    wood_tint(frame_joined, (0.33, 0.20, 0.11))
    decor_joined = join_objects("TableDecor", build_decor(mat_wood), mat=mat_wood)

    felts_joined = join_objects("TrayFelts", felt_parts, mat=mat_felt)
    bolts_joined = join_objects("TableBolts", iron_parts, mat=mat_iron)
    for sp in snow_parts:
        if "Col" not in sp.data.color_attributes:
            bake_vertical_gradient(sp, PALETTE["snow_shadow"], PALETTE["snow"])
    snow_joined = join_objects("TableSnowDrifts", snow_parts, mat=mat_snow)

    unify_vertex_colored_mesh("TableMesh", [wood_joined, frame_joined, felts_joined, bolts_joined, snow_joined, decor_joined], mat_name="TableToonVertex", roughness=0.78)

    out_path = parse_out_arg("client/public/assets/models/table.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_table()
