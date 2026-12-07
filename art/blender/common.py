import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix


PALETTE = {
    "red": (0.78, 0.08, 0.12, 1.0),
    "dark_red": (0.52, 0.05, 0.08, 1.0),
    "green": (0.09, 0.36, 0.16, 1.0),
    "light_green": (0.18, 0.56, 0.24, 1.0),
    "gold": (0.90, 0.68, 0.20, 1.0),
    "brass": (0.82, 0.56, 0.14, 1.0),
    "snow": (0.91, 0.95, 1.00, 1.0),
    "ice": (0.42, 0.76, 0.96, 1.0),
    "wood": (0.38, 0.22, 0.12, 1.0),
    "wood_dark": (0.24, 0.14, 0.07, 1.0),
    "felt": (0.16, 0.10, 0.07, 1.0),
    "leather": (0.18, 0.10, 0.05, 1.0),
    "skin": (0.95, 0.74, 0.60, 1.0),
    "cheek": (0.92, 0.45, 0.42, 1.0),
    "nose": (0.88, 0.13, 0.16, 1.0),
    "charcoal": (0.09, 0.10, 0.14, 1.0),
    "ceramic": (0.93, 0.96, 0.99, 1.0),
    "cream": (0.95, 0.90, 0.80, 1.0),
    "navy": (0.12, 0.25, 0.46, 1.0),
    "orange": (0.98, 0.42, 0.06, 1.0),
    "teal": (0.16, 0.68, 0.76, 1.0),
    "teal_dark": (0.10, 0.45, 0.52, 1.0),
    "chrome": (0.78, 0.83, 0.89, 1.0),
    "ruby": (0.95, 0.10, 0.10, 1.0),
    "mug_green": (0.14, 0.40, 0.24, 1.0),
    "eggnog": (0.98, 0.93, 0.76, 1.0),
    "rope": (0.76, 0.67, 0.52, 1.0),
    "reindeer": (0.58, 0.31, 0.16, 1.0),
    "antler": (0.86, 0.74, 0.56, 1.0),
}


def parse_out_arg(default_path: str) -> str:
    argv = sys.argv
    if "--" in argv:
        idx = argv.index("--")
        rest = argv[idx + 1 :]
        if "--out" in rest:
            o_idx = rest.index("--out")
            if o_idx + 1 < len(rest):
                return os.path.abspath(rest[o_idx + 1])
    return os.path.abspath(default_path)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def get_or_create_collection(name: str):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def make_material(
    name: str,
    rgba,
    roughness: float = 0.65,
    metallic: float = 0.0,
    emission=None,
    emission_strength: float = 0.0,
    use_vertex_color: bool = False,
):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if use_vertex_color:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def set_active(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def shade_smooth(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def apply_modifiers(obj):
    set_active(obj)
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def add_subsurf(obj, levels: int = 2, apply_now: bool = True):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    if apply_now:
        apply_modifiers(obj)
    shade_smooth(obj)
    return obj


def add_bevel(obj, width: float = 0.008, segments: int = 2, angle_limit_deg: float = 35.0, apply_now: bool = True):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_limit_deg)
    if apply_now:
        apply_modifiers(obj)
    shade_smooth(obj)
    return obj


def add_displace(obj, strength: float = 0.015, noise_scale: float = 0.25, apply_now: bool = True):
    tex = bpy.data.textures.new(name=f"{obj.name}_Noise", type="CLOUDS")
    tex.noise_scale = noise_scale
    tex.noise_depth = 2
    mod = obj.modifiers.new(name="Displace", type="DISPLACE")
    mod.texture = tex
    mod.strength = strength
    mod.mid_level = 0.5
    if apply_now:
        apply_modifiers(obj)
    shade_smooth(obj)
    return obj


def fill_vertex_color(obj, rgba):
    if obj.type != "MESH":
        return
    mesh = obj.data
    if "Col" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    col_attr = mesh.color_attributes["Col"]
    r, g, b = float(rgba[0]), float(rgba[1]), float(rgba[2])
    a = float(rgba[3]) if len(rgba) > 3 else 1.0
    for d in col_attr.data:
        d.color = (r, g, b, a)


def _get_object_base_rgba(obj):
    if obj.type == "MESH" and obj.data.materials:
        mat = obj.data.materials[0]
        if mat and mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    c = node.inputs["Base Color"].default_value
                    return (c[0], c[1], c[2], c[3])
    return (1.0, 1.0, 1.0, 1.0)


def bake_vertical_gradient(obj, bottom_rgba, top_rgba, power: float = 1.0):
    mesh = obj.data
    if "Col" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    col_attr = mesh.color_attributes["Col"]
    zs = [v.co.z for v in mesh.vertices]
    min_z = min(zs) if zs else 0.0
    max_z = max(zs) if zs else 1.0
    span = max(1e-5, max_z - min_z)
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            t = max(0.0, min(1.0, (mesh.vertices[v_idx].co.z - min_z) / span))
            t = pow(t, power)
            col_attr.data[loop_idx].color = (
                bottom_rgba[0] + (top_rgba[0] - bottom_rgba[0]) * t,
                bottom_rgba[1] + (top_rgba[1] - bottom_rgba[1]) * t,
                bottom_rgba[2] + (top_rgba[2] - bottom_rgba[2]) * t,
                1.0,
            )


def create_bmesh_object(name: str, bm, mat=None, collection=None):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    if collection is None:
        bpy.context.scene.collection.objects.link(obj)
    else:
        collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    shade_smooth(obj)
    return obj


def curve_tube(name: str, points, radii, mat, bevel_res: int = 4, res_u: int = 12, closed: bool = False, fill_caps: bool = True):
    curve_data = bpy.data.curves.new(name=f"{name}_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.resolution_u = res_u
    curve_data.bevel_depth = 1.0
    curve_data.bevel_resolution = bevel_res
    curve_data.use_fill_caps = fill_caps

    spline = curve_data.splines.new("NURBS" if len(points) >= 4 else "POLY")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
        spline.points[i].radius = radii[i] if i < len(radii) else radii[-1]
    if spline.type == "NURBS":
        spline.use_endpoint_u = not closed
        spline.use_cyclic_u = closed
        spline.order_u = min(4, len(points))

    curve_obj = bpy.data.objects.new(name, curve_data)
    bpy.context.scene.collection.objects.link(curve_obj)
    set_active(curve_obj)
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.name = name
    if mat is not None:
        mesh_obj.data.materials.append(mat)
    shade_smooth(mesh_obj)
    return mesh_obj


def lathe_profile(name: str, rz_points, mat, segments: int = 24, axis: str = "Z"):
    bm = bmesh.new()
    ring_verts = []
    for s in range(segments):
        ang = (s / segments) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        col = []
        for r, z in rz_points:
            if axis == "Z":
                v = bm.verts.new((r * ca, r * sa, z))
            else:
                v = bm.verts.new((r * ca, z, r * sa))
            col.append(v)
        ring_verts.append(col)

    n_pts = len(rz_points)
    for s in range(segments):
        s_next = (s + 1) % segments
        for p in range(n_pts - 1):
            v1 = ring_verts[s][p]
            v2 = ring_verts[s_next][p]
            v3 = ring_verts[s_next][p + 1]
            v4 = ring_verts[s][p + 1]
            if rz_points[p][0] < 1e-5 and rz_points[p + 1][0] < 1e-5:
                continue
            try:
                bm.faces.new((v1, v2, v3, v4))
            except ValueError:
                pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return create_bmesh_object(name, bm, mat=mat)


def metaball_mesh(name: str, balls, resolution: float = 0.04, mat=None):
    mball = bpy.data.metaballs.new(f"{name}_MB")
    mball.resolution = resolution
    mball.render_resolution = resolution
    mball.threshold = 0.6
    for pos, radius, stiffness in balls:
        el = mball.elements.new(type="BALL")
        el.co = pos
        el.radius = radius
        el.stiffness = stiffness
    mb_obj = bpy.data.objects.new(f"{name}_MB", mball)
    bpy.context.scene.collection.objects.link(mb_obj)
    set_active(mb_obj)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = name
    if mat is not None:
        obj.data.materials.append(mat)
    shade_smooth(obj)
    return obj


def join_objects(name: str, objs, mat=None):
    if not objs:
        return None
    has_col = any(o.type == "MESH" and "Col" in o.data.color_attributes for o in objs)
    if has_col:
        for o in objs:
            if o.type == "MESH" and "Col" not in o.data.color_attributes:
                fill_vertex_color(o, _get_object_base_rgba(o))
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    if mat is not None and len(joined.data.materials) == 0:
        joined.data.materials.append(mat)
    shade_smooth(joined)
    return joined


def unify_vertex_colored_mesh(name: str, objs, mat_name: str = "ToonVertex", roughness: float = 0.68, metallic: float = 0.0):
    if not objs:
        return None
    shared_mat = make_material(mat_name, (1.0, 1.0, 1.0, 1.0), roughness=roughness, metallic=metallic, use_vertex_color=True)
    for o in objs:
        if o.type != "MESH":
            continue
        if "Col" not in o.data.color_attributes:
            fill_vertex_color(o, _get_object_base_rgba(o))
        o.data.materials.clear()
        o.data.materials.append(shared_mat)
    return join_objects(name, objs, mat=shared_mat)


def make_empty(name: str, loc=(0.0, 0.0, 0.0), parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.08
    emp.location = loc
    bpy.context.scene.collection.objects.link(emp)
    if parent is not None:
        emp.parent = parent
    return emp


def apply_transforms(obj):
    if obj.type != "MESH":
        return
    set_active(obj)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def export_glb(out_path: str, animated: bool = False):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    kwargs = dict(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=not animated,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="MATERIAL",
        export_all_vertex_colors=True,
        export_cameras=False,
        export_lights=False,
    )
    if animated:
        kwargs.update(
            export_animations=True,
            export_animation_mode="ACTIONS",
            export_nla_strips=False,
            export_skins=True,
            export_def_bones=True,
            export_bake_animation=True,
            export_force_sampling=True,
        )
    else:
        kwargs.update(export_animations=False)
    bpy.ops.export_scene.gltf(**kwargs)
    print(f"Exported: {out_path} ({os.path.getsize(out_path)} bytes)")
