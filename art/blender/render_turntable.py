"""Turntable inspection renders for hero GLBs (Workbench, flat facets, neutral studio light).

blender --background --factory-startup --python render_turntable.py -- \
    [--dir client/public/assets/models] [--out art/renders] [--only santa] [--action Laugh --frame 10]

Writes <out>/<model>/<model>_{front,34,side,back}.png (768px); santa also gets head_{front,34,side}.
With --action, Santa is posed at that action/frame and files get an _<action>_<frame> suffix.
"""
import math
import os
import subprocess
import sys
import tempfile
import bpy
from mathutils import Vector

RES = 768
ANGLES = (("front", 0.0), ("34", 40.0), ("side", 90.0), ("back", 180.0))


def arg(rest, flag, default=None):
    return rest[rest.index(flag) + 1] if flag in rest and rest.index(flag) + 1 < len(rest) else default


def parse_args():
    rest = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    return (
        os.path.abspath(arg(rest, "--dir", "client/public/assets/models")),
        os.path.abspath(arg(rest, "--out", "art/renders")),
        arg(rest, "--only"),
        arg(rest, "--action"),
        int(arg(rest, "--frame", "1")),
    )


def import_glb_any(filepath: str):
    with open(filepath, "rb") as f:
        head = f.read(4 * 1024 * 1024)
    if b"EXT_meshopt_compression" not in head:
        bpy.ops.import_scene.gltf(filepath=filepath)
        return
    # Blender's importer cannot decode meshopt; decompress to a temp copy first.
    tmp = os.path.join(tempfile.gettempdir(), f"ren_{os.getpid()}_{os.path.basename(filepath)}")
    subprocess.run(f'npx --yes @gltf-transform/cli copy "{filepath}" "{tmp}"', shell=True, check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        bpy.ops.import_scene.gltf(filepath=tmp)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def base_color(mat):
    if mat and mat.use_nodes:
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                return tuple(n.inputs["Base Color"].default_value)
    return (0.8, 0.8, 0.8, 1.0)


def bake_display_colors():
    """Workbench shows one colour source scene-wide, so bake material colour x vertex colour into 'RenderCol'."""
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        me = obj.data
        src = me.color_attributes.active_color if me.color_attributes else None
        mats = [base_color(m) for m in me.materials] or [(0.8, 0.8, 0.8, 1.0)]
        dst = me.color_attributes.new("RenderCol", "FLOAT_COLOR", "CORNER")
        for poly in me.polygons:
            mc = mats[min(poly.material_index, len(mats) - 1)]
            for li in poly.loop_indices:
                if src is None:
                    c = (1, 1, 1, 1)
                elif src.domain == "CORNER":
                    c = src.data[li].color
                else:
                    c = src.data[me.loops[li].vertex_index].color
                dst.data[li].color = (mc[0] * c[0], mc[1] * c[1], mc[2] * c[2], 1.0)
        me.color_attributes.active_color = dst
        for poly in me.polygons:
            poly.use_smooth = False


def bounds():
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,) * 3)
    hi = Vector((-1e9,) * 3)
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.name not in bpy.context.view_layer.objects:
            continue
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            w = ev.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
        ev.to_mesh_clear()
    return (lo + hi) * 0.5, max(0.05, max(hi - lo) * 0.62)


def setup_scene():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "VERTEX"
    sh.show_cavity = False
    sh.show_object_outline = False
    sh.show_specular_highlight = False
    sh.background_type = "VIEWPORT"
    sh.background_color = (0.32, 0.34, 0.38)
    if not scene.world:
        scene.world = bpy.data.worlds.new("W")
    scene.world.color = (0.32, 0.34, 0.38)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = 50
    cam.data.clip_start = 0.005
    scene.collection.objects.link(cam)
    scene.camera = cam
    return scene, cam


def shoot(scene, cam, target: Vector, radius: float, yaw_deg: float, path: str, elev: float = 0.22):
    dist = radius / math.tan(cam.data.angle * 0.5) * 1.08
    yaw = math.radians(yaw_deg)
    # yaw 0 = front: models face -Y in Blender space
    d = Vector((math.sin(yaw), -math.cos(yaw), elev)).normalized()
    cam.location = target + d * dist
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"Rendered: {path}")


def pose_action(action_name: str, frame: int):
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    act = next((a for a in bpy.data.actions if a.name == action_name or a.name.startswith(action_name + "_")), None)
    if arm is None or act is None:
        raise SystemExit(f"action {action_name} not found: {[a.name for a in bpy.data.actions]}")
    arm.animation_data_create()
    arm.animation_data.action = act
    if hasattr(arm.animation_data, "action_slot") and act.slots and arm.animation_data.action_slot is None:
        arm.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)


def head_target():
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm is None or "Head" not in arm.pose.bones:
        return None
    pb = arm.pose.bones["Head"]
    return arm.matrix_world @ (pb.head + (pb.tail - pb.head) * 0.75)


def render_model(glb: str, out_root: str, action, frame):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import_glb_any(glb)
    stem = os.path.splitext(os.path.basename(glb))[0]
    suffix = ""
    if action:
        pose_action(action, frame)
        suffix = f"_{action}_{frame}"
    else:
        # the glTF importer leaves the first clip active; render the true bind pose instead
        for o in bpy.data.objects:
            if o.type == "ARMATURE":
                print(f"rest pose (importer had {o.animation_data.action.name if o.animation_data and o.animation_data.action else None})")
                o.data.pose_position = "REST"
    bake_display_colors()
    scene, cam = setup_scene()
    center, radius = bounds()
    out_dir = os.path.join(out_root, stem)
    os.makedirs(out_dir, exist_ok=True)
    for label, yaw in ANGLES:
        shoot(scene, cam, center, radius, yaw, os.path.join(out_dir, f"{stem}_{label}{suffix}.png"))
    ht = head_target()
    if ht is not None:
        for label, yaw in (("front", 0.0), ("34", 40.0), ("side", 90.0)):
            shoot(scene, cam, ht, 0.40, yaw, os.path.join(out_dir, f"{stem}_head_{label}{suffix}.png"), elev=0.12)


def main():
    models_dir, out_dir, only, action, frame = parse_args()
    glbs = sorted(os.path.join(models_dir, f) for f in os.listdir(models_dir) if f.lower().endswith(".glb"))
    if only:
        glbs = [p for p in glbs if os.path.splitext(os.path.basename(p))[0] == only]
    if not glbs:
        sys.exit(f"No matching GLBs in {models_dir} (only={only})")
    for p in glbs:
        render_model(p, out_dir, action, frame)


if __name__ == "__main__":
    main()
