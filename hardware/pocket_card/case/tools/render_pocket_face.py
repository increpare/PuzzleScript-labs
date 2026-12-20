"""Blender 5.2 studio views of the optional Pocket front, using the Rev B assembly.

Launch in background on out/order/pocket_card_complete.blend. Pass the variant
parts directory after --. Only the separate study .blend is ever saved.
"""

import argparse
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pocket_finishes import BUTTONS, IVORY, VIOLET, button_options

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--parts", type=Path, required=True)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--views", nargs="+", default=["hero"])
parser.add_argument("--width", type=int, default=940)
parser.add_argument("--samples", type=int, default=8)
parser.add_argument("--original", action="store_true")
parser.add_argument("--ivory", action="store_true")
parser.add_argument("--buttons", choices=(*BUTTONS, "both"), default="white")
parser.add_argument("--save", action="store_true")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
args.out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
objects = bpy.data.objects


def rgb(code):
    vals = [int(code[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in vals
    )


def resin(name, colour, rough=0.42, metal=0, grain=True):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb(colour), 1)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bs = nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = mat.diffuse_color
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["IOR"].default_value = 1.48
    if grain:
        tex = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        bump = nodes.new("ShaderNodeBump")
        tex.location = (-870, 50)
        noise.location = (-640, 50)
        bump.location = (-380, 50)
        noise.inputs["Scale"].default_value = 10.5
        noise.inputs["Detail"].default_value = 2
        bump.inputs["Strength"].default_value = 0.24
        bump.inputs["Distance"].default_value = 0.00135
        links.new(tex.outputs["Object"], noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    return mat


def replace(part, filename, *, tolerance=0.32):
    before = set(objects)
    bpy.ops.wm.stl_import(filepath=str(args.parts / filename))
    (new,) = set(objects) - before
    obj = objects[part]
    if np.max(np.abs(np.array(new.bound_box) - np.array(obj.bound_box))) > tolerance:
        raise ValueError(f"{part} envelope changed unexpectedly")
    obj.data = new.data
    obj.data.name = part + " study"
    objects.remove(new, do_unlink=True)


def assign(obj, mat, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        obj.data.shade_smooth()
        obj.data.set_sharp_from_angle(angle=math.radians(33))


def controller_finish():
    """Distinguish the four rear headers in the placed Rev D preview mesh."""
    board = objects["pcb"]
    assign(board, resin("Controller mask", "276654", .51, grain=False), smooth=False)
    board.data.materials.append(resin("Header", "eee9df", .50, grain=False))
    # The dielectric mesh ends at depth 6.01. The four bottom-side
    # connectors start at 6.09. This material assignment is illustrative.
    for face in board.data.polygons:
        face.material_index = int(face.center.z < -6.05)


def light(name, pos, size, watt, colour, target=(0, 0, 0.4)):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = watt
    data.color = rgb(colour)
    data.shape = "RECTANGLE"
    data.size, data.size_y = size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (
        (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    )
    return obj


def screw_drive(obj):
    """Illustrative cross recess within the M2 head, for the studio model only."""
    bounds = np.array(obj.bound_box)
    x, y, _ = bounds.mean(axis=0)
    z = bounds[:, 2].min()
    angle = math.radians(int(obj.name[-1]) * 31)
    ca, sa = math.cos(angle), math.sin(angle)
    cross = [
        (-0.30, -1.34),
        (0.30, -1.34),
        (0.30, -0.30),
        (1.34, -0.30),
        (1.34, 0.30),
        (0.30, 0.30),
        (0.30, 1.34),
        (-0.30, 1.34),
        (-0.30, 0.30),
        (-1.34, 0.30),
        (-1.34, -0.30),
        (-0.30, -0.30),
    ]
    verts = [
        (x + k * (u * ca - v * sa), y + k * (u * sa + v * ca), z + dz)
        for dz, k in [(-0.15, 1.08), (0.81, 0.72)]
        for u, v in cross
    ]
    faces = [list(reversed(range(12))), list(range(12, 24))]
    faces += [[i, (i + 1) % 12, 12 + (i + 1) % 12, i + 12] for i in range(12)]
    mesh = bpy.data.meshes.new("Drive cutter")
    mesh.from_pydata(verts, [], faces)
    cutter = objects.new("Drive cutter", mesh)
    scene.collection.objects.link(cutter)
    cutter.matrix_world = obj.matrix_world.copy()
    chamfer = obj.modifiers.new("Pan head", "BEVEL")
    chamfer.width = 0.30
    chamfer.segments = 6
    chamfer.limit_method = "ANGLE"
    chamfer.harden_normals = True
    pocket = obj.modifiers.new("Drive", "BOOLEAN")
    pocket.object = cutter
    pocket.operation = "DIFFERENCE"
    bpy.context.view_layer.update()
    source = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    obj.data = bpy.data.meshes.new_from_object(source)
    obj.modifiers.clear()
    objects.remove(cutter, do_unlink=True)


def studio():
    for obj in list(scene.objects):
        if obj.type in ("LIGHT", "CAMERA", "EMPTY") or obj.name == "Backdrop":
            objects.remove(obj, do_unlink=True)
    world = bpy.data.worlds.new("Softbox surround")
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*rgb("e4e6ff"), 1)
    bg.inputs["Strength"].default_value = 0.23
    scene.world = world
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.003))
    floor = bpy.context.object
    floor.name = "Ground"
    assign(floor, resin("Paper", "f8f6f1", 0.78, grain=False))
    light("Window", (-5.8, 3.9, 5.9), (3.4, 4.1), 940, "fff4e8")
    light("Edge light", (4.4, 4.5, 2.4), (4.5, 1.1), 330, "e6ddff")
    light("Bounce", (4.0, -3.1, 4.2), (4, 5), 132, "e9f4ff")
    light("Low card", (-2.2, -4.8, 1.75), (3.5, 1.1), 47, "ffe2cd")
    data = bpy.data.cameras.new("Product camera")
    cam = bpy.data.objects.new("Product camera", data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    data.clip_start = 0.02
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = args.samples
    scene.cycles.max_bounces = 5
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.026
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.resolution_percentage = 100
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.12
    return cam


def align():
    # Keep the original front as the datum. In the source preview the
    # module sits 0.0148 mm into its four support lands. Seat the study
    # display on the nominal plane while retaining the measured X and Y.
    datum = objects["shell_front_embossed"].matrix_world.inverted()
    relative = {
        o.name: datum @ o.matrix_world.copy()
        for o in scene.objects
        if o.type == "MESH" and o.name != "Backdrop"
    }
    if not args.original:
        from verify_complete_rear_profile import verify_socket, P
        dz = verify_socket() - (P.MODULE_Z + P.MOD_FRONT_STACK)
        relative["es3c28p_3d"].translation.z += dz
    return relative


def finish():
    if not args.original:
        replace("shell_front_embossed", "front.stl")
        replace("shell_back_embossed", "rear.stl")
        for sw in ("mute", "power"):
            replace("tip_" + sw, sw + ".stl")
    violet = resin("Iris", VIOLET)
    ivory = resin("Bone", IVORY, 0.46)
    steel = resin("Nickel", "85817e", 0.36, 0.74, False)
    front = objects["shell_front_embossed"]
    if args.original:
        purple = resin("Original", "b44aa6")
        yellow = resin("Original caps", "f7ba30")
        assign(front, purple)
        for obj in scene.objects:
            if obj.name.startswith(("cap_", "tip_")):
                assign(obj, yellow)
    else:
        # Each printed part uses a single finish. The engraved surfaces
        # catch light naturally, including the bezel and side legends.
        assign(front, ivory if args.ivory else violet)
    assign(objects["shell_back_embossed"], ivory)
    for obj in list(scene.objects):
        if obj.name.startswith("screw_"):
            screw_drive(obj)
        if obj.name.startswith(("screw_", "nut_")):
            assign(obj, steel)
    display = objects["es3c28p_3d"].data.materials[1]
    image = display.node_tree.nodes.get("Image Texture")
    image.interpolation = "Closest"
    if not image.image.packed_file:
        image.image.pack()
    # Keep the original module UVs and packed screen. A restrained reflection
    # gives the glass a surface without obscuring the game.
    tree = display.node_tree
    em = tree.nodes.get("Emission")
    em.inputs["Strength"].default_value = 1.23
    glass = tree.nodes.new("ShaderNodeBsdfPrincipled")
    glass.inputs["Base Color"].default_value = (0.003, 0.003, 0.004, 1)
    glass.inputs["Roughness"].default_value = 0.21
    glass.inputs["Specular IOR Level"].default_value = 0.185
    glass.location = (em.location.x, em.location.y - 200)
    add = tree.nodes.new("ShaderNodeAddShader")
    add.location = (em.location.x + 220, em.location.y)
    out = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
    out.location.x = add.location.x + 220
    tree.links.new(em.outputs[0], add.inputs[0])
    tree.links.new(glass.outputs[0], add.inputs[1])
    tree.links.new(add.outputs[0], out.inputs[0])


def view(cam, name, local):
    seats = name in ("seats", "controller")
    flip = seats or name in ("rear", "underside", "profile")
    # Rotate about the model Y axis to show the back. The rear view has the
    # tallest button supported above the studio floor.
    rot = Matrix.Rotation(math.pi if flip else 0, 4, "Y")
    lift = 1.31 if flip else 15.71
    placement = (
        Matrix.Scale(0.05, 4)
        @ Matrix.Translation((0, 0, lift))
        @ rot
        @ Matrix.Translation((-45, -46.5, 0))
    )
    for label, rel in local.items():
        objects[label].matrix_world = placement @ rel
        objects[label].hide_render = name == "inside" and label != "shell_back_embossed"
        if seats:
            objects[label].hide_render = not (
                label == "shell_front_embossed" or label.startswith(("cap_", "tip_", "nut_"))
                or (name == "controller" and label == "pcb")
            )
    target = Vector((0, 0, 0.49))
    vector = (-0.58, -1, 1.56)
    span, ratio = 7.64, 1.16
    if seats:
        target = Vector((0, -1.27, .23))
        vector = (.095, -1, 2.45)
        span, ratio = 4.93, 1.92
    elif name == "inside":
        vector = (-0.44, -1, 1.65)
        target.z = 0.26
        span, ratio = 7.30, 1.16
    elif name == "front":
        vector = (0, -0.0001, 1)
        span, ratio = 5.44, 1
    elif name == "rear":
        vector = (0.48, -1, 1.42)
        target.z = 0.39
    elif name == "underside":
        vector = (-1, -0.55, 0.41)
        target.z = 0.45
        span, ratio = 7.05, 1.78
    elif name == "profile":
        # Rear uppermost, display toward the left and switch edge at right.
        vector = (-1, 0, 0)
        target.z = 0.44
        span, ratio = 5.28, 4.1
    elif name == "detail":
        vector = (-0.07, -1, 0.87)
        target = Vector((0.12, -1.23, 0.76))
        span, ratio = 5.05, 1.85
    elif name == "switches":
        vector = (0.06, -1, 0.34)
        target = Vector((-0.38, -2.14, 0.59))
        span, ratio = 3.63, 2.4
    elif name != "hero":
        raise ValueError(name)
    data = cam.data
    data.type = "ORTHO" if seats or name in ("front", "profile") else "PERSP"
    data.lens = 72
    data.ortho_scale = span
    cam.location = target + Vector(vector).normalized() * (
        span * data.lens / data.sensor_width
    )
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = args.width
    scene.render.resolution_y = round(args.width / ratio)
    bpy.context.view_layer.update()


def save_studio(prefix):
    view(cam, "hero", local)
    scene.render.filepath = "//" + prefix + "-hero.png"
    bpy.context.preferences.filepaths.save_version = 0
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.overlay.show_overlays = False
                space.region_3d.view_perspective = "CAMERA"
                space.shading.color_type = "MATERIAL"
    bpy.ops.wm.save_as_mainfile(
        filepath=str(args.out / f"Pocket-{prefix}.blend"), compress=True
    )


def compare():
    """Two linked copies on one table with different control finishes."""
    view(cam, "hero", local)
    for label in local:
        right = objects[label]
        left = right.copy()
        scene.collection.objects.link(left)
        if label.startswith(("cap_", "tip_")):
            left.data = right.data.copy()
            assign(left, finishes["white"])
            assign(right, finishes["yellow"])
        left.location.x -= 2.52
        right.location.x += 2.52
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 10.58
    target = Vector((0, 0, 0.45))
    cam.location = target + Vector((0, -6.5, 12))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = args.width * 2
    scene.render.resolution_y = args.width
    scene.render.filepath = str(args.out / "buttons.png")
    bpy.ops.render.render(write_still=True)


local = align()
finish()
cam = studio()
caps = [obj for obj in scene.objects if obj.name.startswith("cap_")]
tips = [obj for obj in scene.objects if obj.name.startswith("tip_")]
if len(caps) != 8 or {obj.name for obj in tips} != {"tip_power", "tip_mute"}:
    raise ValueError("Expected eight button caps and two slide tips")
if {"controller", "seats"} & set(args.views):
    if args.original:
        raise ValueError("Use the seated study meshes for the controller views")
    for obj in caps:
        # The Menu post now projects 0.35 mm beyond the old flat flange.
        replace(obj.name, obj.name + ".stl", tolerance=.36)
    controller_finish()
finishes = {}
for option in (("current",) if args.original else button_options(args.buttons)):
    prefix = ("ivory-" if args.ivory and not args.original else "") + option
    if not args.original:
        finishes[option] = resin(f"Buttons {option}", BUTTONS[option], 0.39)
        for obj in caps + tips:
            assign(obj, finishes[option])
    for name in args.views:
        view(cam, name, local)
        scene.render.filepath = str(args.out / f"{prefix}-{name}.png")
        bpy.ops.render.render(write_still=True)
    if args.save:
        save_studio(prefix)
if len(finishes) == 2:
    compare()
