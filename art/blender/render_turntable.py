import math
import os
import subprocess
import sys
import tempfile
import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv
    models_dir = "client/public/assets/models"
    out_dir = "art/renders"
    only = None
    if "--" in argv:
        rest = argv[argv.index("--") + 1 :]
        if "--dir" in rest:
            i = rest.index("--dir")
            if i + 1 < len(rest):
                models_dir = rest[i + 1]
        if "--out" in rest:
            i = rest.index("--out")
            if i + 1 < len(rest):
                out_dir = rest[i + 1]
        if "--only" in rest:
            i = rest.index("--only")
            if i + 1 < len(rest):
                only = rest[i + 1]
    return os.path.abspath(models_dir), os.path.abspath(out_dir), only


def setup_studio(center: Vector, radius: float):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "CYCLES"
    if scene.render.engine == "CYCLES":
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.cycles.use_denoising = False
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.09, 0.14, 0.24, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    def add_sun(name, rot_deg, energy, color):
        ld = bpy.data.lights.new(name, type="SUN")
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        scene.collection.objects.link(lo)

    add_sun("KeyLight", (45, 0, -35), 3.0, (1.0, 0.94, 0.86))
    add_sun("RimLight", (35, 0, 145), 1.8, (0.65, 0.82, 1.0))
    add_sun("FillLight", (-25, 0, 60), 0.9, (0.75, 0.85, 1.0))

    cam_data = bpy.data.cameras.new("TurntableCam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("TurntableCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    pivot = bpy.data.objects.new("CamPivot", None)
    pivot.location = center
    scene.collection.objects.link(pivot)
    cam_obj.parent = pivot

    dist = max(0.38, radius * 2.75)
    cam_obj.location = (0.0, -dist, dist * 0.34)
    direction = (Vector((0.0, 0.0, 0.0)) - cam_obj.location).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return scene, pivot


def compute_bounds():
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    found = False
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        found = True
        eval_obj = obj.evaluated_get(depsgraph)
        for corner in eval_obj.bound_box:
            wc = eval_obj.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x)
            max_v.y = max(max_v.y, wc.y)
            max_v.z = max(max_v.z, wc.z)
    if not found:
        return Vector((0, 0, 0)), 1.0
    center = (min_v + max_v) * 0.5
    radius = max(0.05, (max_v - min_v).length * 0.5)
    return center, radius


def import_glb_any(filepath: str):
    import struct
    with open(filepath, "rb") as f:
        hdr = f.read(20)
        json_len = struct.unpack("<I", hdr[12:16])[0] if len(hdr) >= 20 else 8192
        json_bytes = f.read(min(json_len, 4 * 1024 * 1024))
    if b"EXT_meshopt_compression" in json_bytes:
        tmp = os.path.join(tempfile.gettempdir(), f"ren_{os.getpid()}_{os.path.basename(filepath)}")
        subprocess.run(
            f'npx --yes @gltf-transform/cli copy "{filepath}" "{tmp}"',
            shell=True,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            bpy.ops.import_scene.gltf(filepath=tmp)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
    else:
        bpy.ops.import_scene.gltf(filepath=filepath)


def render_model(glb_path: str, out_dir: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import_glb_any(glb_path)
    # Ensure flat-shaded rendering in Cycles/EEVEE
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            for poly in obj.data.polygons:
                poly.use_smooth = False

    center, radius = compute_bounds()
    scene, pivot = setup_studio(center, radius)

    stem = os.path.splitext(os.path.basename(glb_path))[0]
    angles = [0, 60, 180, 270]
    for deg in angles:
        pivot.rotation_euler = (0.0, 0.0, math.radians(deg))
        out_png = os.path.join(out_dir, f"{stem}_{deg:03d}.png")
        scene.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        print(f"Rendered: {out_png}")


def main():
    models_dir, out_dir, only = parse_args()
    os.makedirs(out_dir, exist_ok=True)
    glb_files = sorted(
        os.path.join(models_dir, f)
        for f in os.listdir(models_dir)
        if f.lower().endswith(".glb") and os.path.isfile(os.path.join(models_dir, f))
    )
    if only:
        glb_files = [p for p in glb_files if os.path.splitext(os.path.basename(p))[0] == only]
    if not glb_files:
        print(f"No matching GLBs in {models_dir} (only={only})", file=sys.stderr)
        sys.exit(1)
    for p in glb_files:
        render_model(p, out_dir)


if __name__ == "__main__":
    main()
