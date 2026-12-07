import math
import os
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    add_bevel,
    add_displace,
    add_subsurf,
    bake_vertical_gradient,
    create_bmesh_object,
    export_glb,
    join_objects,
    make_material,
    metaball_mesh,
    parse_out_arg,
    reset_scene,
    unify_vertex_colored_mesh,
)


def make_beveled_box(name, w, d, h, loc, mat, rot=(0.0, 0.0, 0.0), bevel_w=0.009):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=1, use_grid_fill=True)
    obj = create_bmesh_object(name, bm, mat=mat)
    obj.location = loc
    obj.rotation_euler = rot
    add_bevel(obj, width=bevel_w, segments=1)
    return obj


def build_table():
    reset_scene()

    mat_wood = make_material("WoodPlanks", PALETTE["wood"], roughness=0.78, use_vertex_color=True)
    mat_dark_wood = make_material("WoodFrame", PALETTE["wood_dark"], roughness=0.82, use_vertex_color=True)
    mat_felt = make_material("TrayFelt", PALETTE["felt"], roughness=0.92)
    mat_snow = make_material("TableSnow", PALETTE["snow"], roughness=0.55)
    mat_iron = make_material("BoltIron", PALETTE["charcoal"], roughness=0.45, metallic=0.7)

    wood_parts = []
    frame_parts = []
    felt_parts = []
    iron_parts = []

    # 7 beveled tabletop planks spanning depth Y in [-1.15, +1.15] (2.30 m long -> 2x original!)
    num_planks = 7
    plank_w = 2.24
    plank_d = 0.305
    plank_h = 0.064
    for i in range(num_planks):
        py = -0.975 + i * 0.325
        p = make_beveled_box(
            f"Plank_{i}",
            plank_w + ((i % 2) * 0.015 - 0.007),
            plank_d,
            plank_h,
            (0.0, py, 0.748),
            mat_wood,
            bevel_w=0.012,
        )
        add_displace(p, strength=0.006, noise_scale=0.35)
        wood_parts.append(p)

    # Under-frame crossbars & longitudinal bench stringers
    for sx in (-0.84, 0.84):
        frame_parts.append(make_beveled_box(f"Apron_{sx}", 0.10, 2.10, 0.085, (sx, 0.0, 0.675), mat_dark_wood, bevel_w=0.01))
        # A-frame angled trestle legs (front & back pairs)
        frame_parts.append(
            make_beveled_box(f"LegF_{sx}", 0.095, 0.11, 0.84, (sx, -0.44, 0.36), mat_dark_wood, rot=(0.40, 0.0, 0.0), bevel_w=0.01)
        )
        frame_parts.append(
            make_beveled_box(f"LegB_{sx}", 0.095, 0.11, 0.84, (sx, 0.44, 0.36), mat_dark_wood, rot=(-0.40, 0.0, 0.0), bevel_w=0.01)
        )
        # Long bench support beams spanning y in [-1.68, +1.68]
        frame_parts.append(make_beveled_box(f"Stringer_{sx}", 0.09, 3.38, 0.09, (sx, 0.0, 0.34), mat_dark_wood, bevel_w=0.01))

    # Diagonal center brace
    frame_parts.append(make_beveled_box("CenterBeam", 1.72, 0.09, 0.08, (0.0, 0.0, 0.34), mat_dark_wood, bevel_w=0.008))

    # Benches at y_blender = -1.55 (player, +Z three) & +1.55 (santa, -Z three), seat top at z = 0.44
    for label, by in (("PlayerBench", -1.55), ("SantaBench", 1.55)):
        for sub, dy in ((0, -0.09), (1, 0.09)):
            bp = make_beveled_box(f"{label}_{sub}", 2.08, 0.165, 0.062, (0.0, by + dy, 0.409), mat_wood, bevel_w=0.011)
            add_displace(bp, strength=0.004, noise_scale=0.35)
            wood_parts.append(bp)

    # Iron carriage bolt heads on bench ends & frame joints
    for sx in (-0.84, 0.84):
        for by in (-1.55, 1.55):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.018)
            b = create_bmesh_object(f"Bolt_{sx}_{by}", bm, mat=mat_iron)
            b.location = (sx, by, 0.444)
            b.scale = (1.0, 1.0, 0.45)
            iron_parts.append(b)

    # 8 Shallow beveled item trays (4 player at y=-0.76, 4 santa at y=+0.80)
    player_xs = (-0.60, -0.20, 0.20, 0.60)
    santa_xs = (-0.70, -0.28, 0.28, 0.70)
    for side_name, xs, sy in (("Player", player_xs, -0.76), ("Santa", santa_xs, 0.80)):
        for idx, sx in enumerate(xs):
            # Recessed dark felt pad
            felt_parts.append(make_beveled_box(f"Felt_{side_name}_{idx}", 0.29, 0.25, 0.012, (sx, sy, 0.784), mat_felt, bevel_w=0.004))
            # 4 mitered raised tray rails
            frame_parts.append(make_beveled_box(f"RailF_{side_name}_{idx}", 0.32, 0.024, 0.026, (sx, sy - 0.13, 0.791), mat_dark_wood, bevel_w=0.006))
            frame_parts.append(make_beveled_box(f"RailB_{side_name}_{idx}", 0.32, 0.024, 0.026, (sx, sy + 0.13, 0.791), mat_dark_wood, bevel_w=0.006))
            frame_parts.append(make_beveled_box(f"RailL_{side_name}_{idx}", 0.024, 0.24, 0.026, (sx - 0.15, sy, 0.791), mat_dark_wood, bevel_w=0.006))
            frame_parts.append(make_beveled_box(f"RailR_{side_name}_{idx}", 0.024, 0.24, 0.026, (sx + 0.15, sy, 0.791), mat_dark_wood, bevel_w=0.006))

    # Sculpted metaball snow pillows clinging to table edges & bench corners
    snow_balls = []
    for side_x in (-1.04, 1.04):
        for k in range(6):
            yy = -0.92 + k * 0.36
            snow_balls.append(((side_x, yy, 0.792), 0.095 + (k % 2) * 0.02, 1.2))
    for bx in (-0.90, 0.90):
        for by in (-1.55, 1.55):
            snow_balls.append(((bx, by, 0.452), 0.10, 1.2))
            snow_balls.append(((bx * 0.85, by + (0.06 if by > 0 else -0.06), 0.448), 0.08, 1.1))
    snow_obj = metaball_mesh("TableSnowDrifts", snow_balls, resolution=0.055, mat=mat_snow)

    wood_joined = join_objects("TablePlanks", wood_parts, mat=mat_wood)
    bake_vertical_gradient(wood_joined, (0.28, 0.16, 0.09, 1.0), (0.50, 0.31, 0.18, 1.0))

    frame_joined = join_objects("TableFrame", frame_parts, mat=mat_dark_wood)
    bake_vertical_gradient(frame_joined, (0.14, 0.08, 0.04, 1.0), (0.30, 0.18, 0.10, 1.0))

    felts_joined = join_objects("TrayFelts", felt_parts, mat=mat_felt)
    bolts_joined = join_objects("TableBolts", iron_parts, mat=mat_iron)

    unify_vertex_colored_mesh("TableMesh", [wood_joined, frame_joined, felts_joined, bolts_joined, snow_obj], mat_name="TableToonVertex", roughness=0.78)

    out_path = parse_out_arg("client/public/assets/models/table.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_table()
