import math
import os
import sys
import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    PALETTE,
    add_displace,
    add_subsurf,
    apply_transforms,
    bake_vertical_gradient,
    create_bmesh_object,
    export_glb,
    join_objects,
    lathe_profile,
    make_empty,
    make_material,
    metaball_mesh,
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


def build_single_mitten(side: str, mirror_x: float, mat_red, mat_cream, mat_navy):
    root = make_empty(f"Mitten_{side}", loc=(0.0, 0.0, 0.0))

    # Mitten points forward along +Y_blender (-Z_three in first-person camera space)
    # Sculpted metaball palm + separate thumb curve
    balls = [
        ((0.0, 0.02, 0.0), 0.056, 1.3),
        ((0.0, 0.065, 0.004), 0.054, 1.3),
        ((0.0, 0.105, 0.005), 0.044, 1.2),
        # Thumb projecting medially (inward)
        ((0.045 * mirror_x, 0.032, 0.015), 0.030, 1.15),
        ((0.068 * mirror_x, 0.062, 0.020), 0.025, 1.1),
    ]
    palm = metaball_mesh(f"Palm_{side}", balls, resolution=0.013, mat=mat_red)
    palm.scale = (1.0, 1.0, 0.68)
    apply_transforms(palm)
    add_subsurf(palm, levels=1)
    bake_vertical_gradient(palm, PALETTE["dark_red"], PALETTE["red"])

    # Ribbed cream cuff (revolved profile with knitted ribs)
    cuff_rz = [
        (0.056, -0.048),
        (0.064, -0.042),
        (0.060, -0.030),
        (0.066, -0.018),
        (0.061, -0.006),
        (0.065, 0.006),
        (0.055, 0.014),
    ]
    cuff = lathe_profile(f"Cuff_{side}", cuff_rz, mat_cream, segments=22)
    cuff.rotation_euler = (-math.pi / 2, 0.0, 0.0)
    cuff.scale = (1.08, 1.0, 0.72)
    apply_transforms(cuff)
    add_displace(cuff, strength=0.003, noise_scale=0.08)

    # Navy sweater sleeve extending backward (-Y_blender = +Z_three)
    sleeve_rz = [
        (0.052, -0.22),
        (0.058, -0.14),
        (0.055, -0.045),
    ]
    sleeve = lathe_profile(f"Sleeve_{side}", sleeve_rz, mat_navy, segments=18)
    sleeve.rotation_euler = (-math.pi / 2, 0.0, 0.0)
    sleeve.scale = (1.02, 1.0, 0.80)
    apply_transforms(sleeve)
    bake_vertical_gradient(sleeve, (0.08, 0.16, 0.30, 1.0), PALETTE["navy"])

    joined = unify_vertex_colored_mesh(f"MittenMesh_{side}", [palm, cuff, sleeve], mat_name=f"MittenKnitVertex_{side}", roughness=0.80)
    joined.parent = root
    make_empty(f"HeldItemAnchor_{side}", loc=(-0.02 * mirror_x, 0.08, 0.045), parent=root)
    return root


def build_mittens():
    reset_scene()
    mat_red = make_knit_bump_material("MittenKnitRed", PALETTE["red"], use_vertex_color=True)
    mat_cream = make_knit_bump_material("MittenKnitCream", PALETTE["cream"], use_vertex_color=False)
    mat_navy = make_knit_bump_material("MittenSleeveNavy", PALETTE["navy"], use_vertex_color=True)

    # Right hand thumb points left (-X), Left hand thumb points right (+X)
    build_single_mitten("L", 1.0, mat_red, mat_cream, mat_navy)
    build_single_mitten("R", -1.0, mat_red, mat_cream, mat_navy)

    out_path = parse_out_arg("client/public/assets/models/mittens.glb")
    export_glb(out_path, animated=False)


if __name__ == "__main__":
    build_mittens()
