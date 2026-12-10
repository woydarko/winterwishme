import math
import os
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    apply_transforms,
    bake_vertical_gradient,
    create_bmesh_object,
    export_glb,
    faceted_box,
    faceted_ellipsoid,
    faceted_tuft,
    fill_vertex_color,
    join_objects,
    lathe_profile,
    make_empty,
    make_material,
    parse_out_arg,
    reset_scene,
    unify_vertex_colored_mesh,
)


def make_knit_bump_material(name: str, rgba, use_vertex_color: bool = False):
    """Creates a Principled BSDF material with a procedural woven-knit bump texture."""
    mat = make_material(name, rgba, roughness=0.82, use_vertex_color=use_vertex_color)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    wave1 = nt.nodes.new("ShaderNodeTexWave")
    wave1.wave_type = "BANDS"
    wave1.bands_direction = "X"
    wave1.wave_profile = "SIN"
    wave1.inputs["Scale"].default_value = 28.0
    wave1.inputs["Distortion"].default_value = 3.5

    wave2 = nt.nodes.new("ShaderNodeTexWave")
    wave2.wave_type = "BANDS"
    wave2.bands_direction = "Y"
    wave2.wave_profile = "SIN"
    wave2.inputs["Scale"].default_value = 28.0
    wave2.inputs["Distortion"].default_value = 3.5

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "FLOAT"
    mix.inputs["Factor"].default_value = 0.5

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.008

    nt.links.new(tex_coord.outputs["Object"], wave1.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], wave2.inputs["Vector"])
    nt.links.new(wave1.outputs["Fac"], mix.inputs["A"])
    nt.links.new(wave2.outputs["Fac"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def build_single_mitten(side: str, mirror_x: float, mat_red, mat_cream, mat_navy, sleeve_and_cuff: bool = True):
    """The player's mitten (mirror_x 1.0: left hand). santa_meshy.py reuses it without the knit cuff and the sleeve."""
    root = make_empty(f"Mitten_{side}", loc=(0.0, 0.0, 0.0))

    # Mitten points forward along +Y_blender (-Z_three in first-person camera space)
    # 1. Chunky faceted palm (full proportions, overlaps inside cuff cleanly so zero wrist gap!)
    # Mitten body lofted along +Y: flat-ish wide hand that swells then rounds off at the fingertips
    palm = faceted_tuft(
        f"Palm_{side}",
        [(0.0, -0.010, 0.002), (0.0, 0.040, 0.004), (0.0, 0.090, 0.006), (0.0, 0.128, 0.006), (0.0, 0.156, 0.004), (0.0, 0.170, 0.002)],
        [0.052, 0.062, 0.065, 0.060, 0.044, 0.016],
        [0.032, 0.038, 0.040, 0.037, 0.029, 0.011],
        mat_red,
        sides=12,
    )
    bake_vertical_gradient(palm, PALETTE["dark_red"], PALETTE["red"])

    # Separate articulated faceted thumb projecting medially
    thumb = faceted_tuft(
        f"Thumb_{side}",
        [
            (0.036 * mirror_x, 0.022, 0.004),
            (0.064 * mirror_x, 0.048, 0.010),
            (0.078 * mirror_x, 0.082, 0.015),
            (0.072 * mirror_x, 0.102, 0.014),
        ],
        [0.026, 0.028, 0.024, 0.012],
        [0.020, 0.022, 0.018, 0.010],
        mat_red,
        sides=8,
    )
    bake_vertical_gradient(thumb, PALETTE["dark_red"], PALETTE["red"])

    # Back-of-hand stitched cream diamond motif
    # Snowflake motif knitted on the back of the hand (3 crossed bars + centre stud), seated on the surface
    motif = []
    for k in range(3):
        bar = faceted_box(f"Flake_{side}_{k}", 0.046, 0.008, 0.010, (0.0, 0.088, 0.042), mat_cream, rot=(0.0, 0.0, k * math.pi / 3), bevel_w=0.0015)
        fill_vertex_color(bar, PALETTE["cream"])
        motif.append(bar)
    stud = faceted_ellipsoid(f"FlakeStud_{side}", 0.009, (1.0, 1.0, 0.6), (0.0, 0.088, 0.047), mat_cream, subdivisions=1)
    fill_vertex_color(stud, PALETTE["snow"])
    motif.append(stud)
    # Cream knit stripe just above the cuff
    stripe = lathe_profile(f"Stripe_{side}", [(0.056, 0.020), (0.068, 0.025), (0.068, 0.043), (0.056, 0.048)], mat_cream, segments=16, axis="Y", closed_loop=True)
    stripe.scale = (1.06, 1.0, 0.66)
    apply_transforms(stripe)
    fill_vertex_color(stripe, PALETTE["cream"])
    motif.append(stripe)

    # 2. Chunky scalloped knitted ribbed cuff (watertight solid collar wrapping wrist with zero gaps)
    cuff_segs = 28  # 14 crisp vertical knit ribs
    cuff_prof = [
        (0.0, -0.052),
        (0.064, -0.050),
        (0.072, -0.040),
        (0.074, -0.018),
        (0.071, 0.004),
        (0.063, 0.016),
        (0.0, 0.018),
    ]
    bm_c = bmesh.new()
    bp = bm_c.verts.new((0.0, -0.052, 0.0))
    tp = bm_c.verts.new((0.0, 0.018, 0.0))
    c_rings = []
    for s in range(cuff_segs):
        ang = (s / cuff_segs) * math.tau
        rib = 1.0 + (0.065 if s % 2 == 0 else -0.035)
        ring = []
        for r, yy in cuff_prof[1:-1]:
            rr = r * rib
            ring.append(bm_c.verts.new((math.cos(ang) * rr * 1.04, yy, math.sin(ang) * rr * 0.72)))
        c_rings.append(ring)
    for s in range(cuff_segs):
        sn = (s + 1) % cuff_segs
        bm_c.faces.new((bp, c_rings[sn][0], c_rings[s][0]))
        for p in range(len(c_rings[0]) - 1):
            bm_c.faces.new((c_rings[s][p], c_rings[sn][p], c_rings[sn][p + 1], c_rings[s][p + 1]))
        bm_c.faces.new((c_rings[s][-1], c_rings[sn][-1], tp))
    cuff_ring = create_bmesh_object(f"Cuff_{side}", bm_c, mat=mat_cream)
    fill_vertex_color(cuff_ring, PALETTE["cream"])

    # 3. Solid closed navy sweater sleeve overlapping deeply inside the cuff (ZERO gap at wrist!)
    sleeve_rz = [
        (0.0, -0.22),
        (0.056, -0.22),
        (0.062, -0.14),
        (0.058, -0.025),
        (0.048, 0.005),
        (0.0, 0.005),
    ]
    sleeve = lathe_profile(f"Sleeve_{side}", sleeve_rz, mat_navy, segments=14)
    sleeve.rotation_euler = (-math.pi / 2, 0.0, 0.0)
    sleeve.scale = (1.04, 1.0, 0.74)
    apply_transforms(sleeve)
    bake_vertical_gradient(sleeve, (0.08, 0.16, 0.30, 1.0), PALETTE["navy"])
    # Rolled sweater seam ring so the sleeve is not a bare tube
    seam = lathe_profile(f"SleeveSeam_{side}", [(0.058, -0.150), (0.067, -0.142), (0.067, -0.118), (0.058, -0.110)], mat_navy, segments=14, axis="Y", closed_loop=True)
    seam.scale = (1.04, 1.0, 0.74)
    apply_transforms(seam)
    fill_vertex_color(seam, (0.09, 0.19, 0.36, 1.0))

    joined = unify_vertex_colored_mesh(
        f"MittenMesh_{side}",
        [palm, thumb] + ([cuff_ring, sleeve, seam] if sleeve_and_cuff else []) + motif,
        mat_name=f"MittenKnitVertex_{side}",
        roughness=0.80,
    )
    if not sleeve_and_cuff:
        for o in (cuff_ring, sleeve, seam):
            bpy.data.objects.remove(o, do_unlink=True)
    joined.parent = root
    make_empty(f"HeldItemAnchor_{side}", loc=(-0.02 * mirror_x, 0.08, 0.045), parent=root)
    return root


def build_mittens():
    reset_scene()
    mat_red = make_knit_bump_material("MittenKnitRed", PALETTE["red"], use_vertex_color=True)
    mat_cream = make_knit_bump_material("MittenKnitCream", PALETTE["cream"], use_vertex_color=True)
    mat_navy = make_knit_bump_material("MittenSleeveNavy", PALETTE["navy"], use_vertex_color=True)

    build_single_mitten("L", 1.0, mat_red, mat_cream, mat_navy)
    build_single_mitten("R", -1.0, mat_red, mat_cream, mat_navy)

    out_path = parse_out_arg("client/public/assets/models/mittens.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_mittens()
