const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const TYPE_TO_SOCKET = {
  Diffuse:   'Base Color',
  Metallic:  'Metallic',
  Roughness: 'Roughness',
  Normal:    'Normal',
  Glow:      'Emission Color',
  Opacity:   'Alpha',
};

function buildImportAndTextures(glbPath, textureMap) {
  const texEntries = Object.entries(textureMap)
    .filter(([type]) => TYPE_TO_SOCKET[type])
    .map(([type, p]) => `    "${type}": r"${p.replace(/\\/g, '/')}"`)
    .join(',\n');

  const opacitySameAsDiffuse = textureMap.Opacity && textureMap.Diffuse
    && textureMap.Opacity === textureMap.Diffuse;

  return `
import bpy, os

bpy.ops.wm.read_factory_settings(use_empty=True)
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

bpy.ops.import_scene.gltf(filepath=r"${glbPath.replace(/\\/g, '/')}")

TEXTURES = {
${texEntries}
}

SOCKET = {
    "Diffuse": "Base Color",
    "Metallic": "Metallic",
    "Roughness": "Roughness",
    "Normal": "Normal",
    "Glow": "Emission Color",
    "Opacity": "Alpha",
}

NON_COLOR = {"Metallic", "Roughness"}
OPACITY_SAME_AS_DIFFUSE = ${opacitySameAsDiffuse ? 'True' : 'False'}

for obj in bpy.data.objects:
    if obj.type != 'MESH':
        continue
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links

        principled = next((n for n in nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not principled:
            continue

        diffuse_node = None
        for tex_type, tex_path in TEXTURES.items():
            if not os.path.exists(tex_path):
                continue

            # When Opacity uses the same texture as Diffuse, use the Alpha channel
            # from the Diffuse node instead of creating a duplicate
            if tex_type == "Opacity" and OPACITY_SAME_AS_DIFFUSE and diffuse_node:
                links.new(diffuse_node.outputs['Alpha'], principled.inputs['Alpha'])
                continue

            tex_node = nodes.new('ShaderNodeTexImage')
            tex_node.image = bpy.data.images.load(tex_path)

            if tex_type in NON_COLOR:
                tex_node.image.colorspace_settings.name = 'Non-Color'

            if tex_type == "Diffuse":
                diffuse_node = tex_node

            if tex_type == "Normal":
                normal_node = nodes.new('ShaderNodeNormalMap')
                links.new(tex_node.outputs['Color'], normal_node.inputs['Color'])
                links.new(normal_node.outputs['Normal'], principled.inputs['Normal'])
            elif tex_type == "Opacity":
                tex_node.image.colorspace_settings.name = 'Non-Color'
                links.new(tex_node.outputs['Color'], principled.inputs['Alpha'])
            else:
                links.new(tex_node.outputs['Color'], principled.inputs[SOCKET[tex_type]])

for obj in list(bpy.data.objects):
    if obj.name.startswith('Icosphere'):
        bpy.data.objects.remove(obj, do_unlink=True)
for mesh in list(bpy.data.meshes):
    if mesh.name.startswith('Icosphere') and mesh.users == 0:
        bpy.data.meshes.remove(mesh)
`;
}

function buildFbxScript(glbPath, fbxPath, textureMap) {
  return buildImportAndTextures(glbPath, textureMap) + `
bpy.ops.export_scene.fbx(
    filepath=r"${fbxPath.replace(/\\/g, '/')}",
    use_selection=False,
    apply_scale_options='FBX_SCALE_ALL',
    path_mode='RELATIVE',
    embed_textures=False,
    bake_anim=True,
)
print("Export complete")
`;
}

function buildGlbScript(glbPath, outputPath, textureMap) {
  return buildImportAndTextures(glbPath, textureMap) + `
bpy.ops.export_scene.gltf(
    filepath=r"${outputPath.replace(/\\/g, '/')}",
    export_format='GLB',
    export_texcoords=True,
    export_normals=True,
    export_materials='EXPORT',
    export_image_format='AUTO',
)
print("Export complete")
`;
}

function runBlender(blenderPath, scriptContent, outputPath) {
  if (!fs.existsSync(blenderPath)) {
    throw new Error(`Blender not found at: ${blenderPath}`);
  }

  const scriptPath = outputPath.replace(/\.[^.]+$/, '_convert.py');
  fs.writeFileSync(scriptPath, scriptContent);

  try {
    execSync(`"${blenderPath}" --background --python "${scriptPath}"`, {
      stdio: 'pipe',
      timeout: 180000,
    });
  } finally {
    if (fs.existsSync(scriptPath)) fs.unlinkSync(scriptPath);
  }
}

function convertToFbx(blenderPath, glbPath, fbxPath, textureMap) {
  runBlender(blenderPath, buildFbxScript(glbPath, fbxPath, textureMap), fbxPath);
}

function convertToGlb(blenderPath, glbPath, outputPath, textureMap) {
  runBlender(blenderPath, buildGlbScript(glbPath, outputPath, textureMap), outputPath);
}

module.exports = { convertToFbx, convertToGlb };
