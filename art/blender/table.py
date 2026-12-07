import math
import os
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    bake_vertical_gradient,
    export_glb,
    faceted_box,
    faceted_ellipsoid,
    faceted_prism,
    fill_vertex_color,
    join_objects,
    make_material,
    parse_out_arg,
    reset_scene,
    swept_tube,
    unify_vertex_colored_mesh,
)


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
        p = faceted_box(
            f"Plank_{i}",
            plank_w + ((i % 2) * 0.016 - 0.008),
            plank_d,
            plank_h,
            (0.0, py, 0.748),
            mat_wood,
            bevel_w=0.012,
        )
        wood_parts.append(p)
        # Subtle recessed bevelled wood-grain strip along each plank
        grain = faceted_box(
            f"PlankGrain_{i}",
            plank_w * 0.88,
            0.016,
            0.006,
            (0.0, py + ((i % 2) * 0.04 - 0.02), 0.780),
            mat_dark_wood,
            bevel_w=0.002,
        )
        frame_parts.append(grain)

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
            bp = faceted_box(f"{label}_{sub}", 2.08, 0.165, 0.062, (0.0, by + dy, 0.409), mat_wood, bevel_w=0.011)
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
    bake_vertical_gradient(wood_joined, (0.30, 0.17, 0.09, 1.0), (0.54, 0.34, 0.20, 1.0))

    frame_joined = join_objects("TableFrame", frame_parts, mat=mat_dark_wood)
    bake_vertical_gradient(frame_joined, (0.16, 0.09, 0.05, 1.0), (0.32, 0.19, 0.11, 1.0))

    felts_joined = join_objects("TrayFelts", felt_parts, mat=mat_felt)
    bolts_joined = join_objects("TableBolts", iron_parts, mat=mat_iron)
    for sp in snow_parts:
        if "Col" not in sp.data.color_attributes:
            bake_vertical_gradient(sp, PALETTE["snow_shadow"], PALETTE["snow"])
    snow_joined = join_objects("TableSnowDrifts", snow_parts, mat=mat_snow)

    unify_vertex_colored_mesh("TableMesh", [wood_joined, frame_joined, felts_joined, bolts_joined, snow_joined], mat_name="TableToonVertex", roughness=0.78)

    out_path = parse_out_arg("client/public/assets/models/table.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_table()
