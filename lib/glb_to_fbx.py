"""GLB to FBX converter using the Autodesk FBX SDK.
Handles meshes, materials, textures, skinning, and animations."""

import sys
import os
import struct
import json
import math
import fbx


# --- GLB Parser ---

class GlbParser:
    def __init__(self, path):
        with open(path, 'rb') as f:
            data = f.read()
        json_len = struct.unpack_from('<I', data, 12)[0]
        self.gltf = json.loads(data[20:20 + json_len])
        self.bin = data[20 + json_len + 8:]

    def read_accessor(self, idx):
        acc = self.gltf['accessors'][idx]
        bv = self.gltf['bufferViews'][acc['bufferView']]
        offset = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
        type_size = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[acc['type']]
        comp_size, fmt = {
            5126: (4, '<f'), 5123: (2, '<H'),
            5121: (1, '<B'), 5125: (4, '<I'),
        }.get(acc['componentType'], (4, '<f'))
        stride = bv.get('byteStride', comp_size * type_size)
        result = []
        for i in range(acc['count']):
            base = offset + i * stride
            vals = [struct.unpack_from(fmt, self.bin, base + j * comp_size)[0] for j in range(type_size)]
            result.append(vals[0] if type_size == 1 else vals)
        return result

    def read_indices(self, idx):
        acc = self.gltf['accessors'][idx]
        bv = self.gltf['bufferViews'][acc['bufferView']]
        offset = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
        ct = acc['componentType']
        if ct == 5123:
            return [struct.unpack_from('<H', self.bin, offset + i * 2)[0] for i in range(acc['count'])]
        elif ct == 5125:
            return [struct.unpack_from('<I', self.bin, offset + i * 4)[0] for i in range(acc['count'])]
        elif ct == 5121:
            return [self.bin[offset + i] for i in range(acc['count'])]
        return []


# --- Quaternion Math ---

class QuatMath:
    @staticmethod
    def to_euler(q):
        """Quaternion [x,y,z,w] to Euler XYZ degrees (matches FBX decomposition)."""
        x, y, z, w = q
        x2, y2, z2 = x * x, y * y, z * z
        r00 = 1 - 2 * (y2 + z2)
        r10 = 2 * (x * y + w * z)
        r20 = 2 * (x * z - w * y)
        r21 = 2 * (y * z + w * x)
        r22 = 1 - 2 * (x2 + y2)
        r01 = 2 * (x * y - w * z)
        r11 = 1 - 2 * (x2 + z2)

        ry = math.asin(max(-1.0, min(1.0, -r20)))
        c = math.cos(ry)
        if abs(c) > 1e-6:
            rx = math.atan2(r21 / c, r22 / c)
            rz = math.atan2(r10 / c, r00 / c)
        else:
            rx = 0.0
            rz = math.atan2(r11, -r01)
        return [math.degrees(rx), math.degrees(ry), math.degrees(rz)]

    @staticmethod
    def continuous_euler(quats):
        """Convert quaternion sequence to continuous (unwound) Euler angles."""
        eulers = []
        prev = None
        for q in quats:
            e = QuatMath.to_euler(q)
            if prev is not None:
                for i in range(3):
                    while e[i] - prev[i] > 180: e[i] -= 360
                    while e[i] - prev[i] < -180: e[i] += 360
            eulers.append(e)
            prev = e
        return eulers


# --- Matrix Helpers ---

def mat3_to_quat(m00, m01, m02, m10, m11, m12, m20, m21, m22):
    """Rotation matrix to quaternion [x,y,z,w] (Shepperd's method)."""
    tr = m00 + m11 + m22
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2
        return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]
    elif m00 > m11 and m00 > m22:
        s = math.sqrt(1.0 + m00 - m11 - m22) * 2
        return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]
    elif m11 > m22:
        s = math.sqrt(1.0 + m11 - m00 - m22) * 2
        return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]
    else:
        s = math.sqrt(1.0 + m22 - m00 - m11) * 2
        return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]


def col_major_to_fbx_matrix(m16):
    """Convert 16-float column-major matrix to FbxAMatrix.
    Extracts T and Q (rotation as quaternion). Scale forced to 1 for rigid bind poses."""
    tx, ty, tz = m16[12], m16[13], m16[14]
    sx = math.sqrt(m16[0] ** 2 + m16[1] ** 2 + m16[2] ** 2)
    sy = math.sqrt(m16[4] ** 2 + m16[5] ** 2 + m16[6] ** 2)
    sz = math.sqrt(m16[8] ** 2 + m16[9] ** 2 + m16[10] ** 2)
    if sx > 1e-10 and sy > 1e-10 and sz > 1e-10:
        r00, r10, r20 = m16[0] / sx, m16[1] / sx, m16[2] / sx
        r01, r11, r21 = m16[4] / sy, m16[5] / sy, m16[6] / sy
        r02, r12, r22 = m16[8] / sz, m16[9] / sz, m16[10] / sz
    else:
        r00 = r11 = r22 = 1.0
        r01 = r02 = r10 = r12 = r20 = r21 = 0.0
    q = mat3_to_quat(r00, r01, r02, r10, r11, r12, r20, r21, r22)
    m = fbx.FbxAMatrix()
    m.SetTQS(
        fbx.FbxVector4(tx, ty, tz),
        fbx.FbxQuaternion(q[0], q[1], q[2], q[3]),
        fbx.FbxVector4(1, 1, 1),
    )
    return m


# --- FBX Scene Builder ---

class FbxBuilder:
    def __init__(self):
        self.manager = fbx.FbxManager.Create()
        self.manager.SetIOSettings(fbx.FbxIOSettings.Create(self.manager, "IOSRoot"))
        self.scene = fbx.FbxScene.Create(self.manager, "Scene")
        self.scene.GetGlobalSettings().SetAxisSystem(fbx.FbxAxisSystem.MayaYUp)
        self.scene.GetGlobalSettings().SetSystemUnit(fbx.FbxSystemUnit.m)
        self.nodes = {}
        self.materials = {}

    # --- Materials & Textures ---

    def build_materials(self, gltf, textures_dir):
        for i, mat_data in enumerate(gltf.get('materials', [])):
            name = mat_data.get('name', f'Material_{i}')
            mat = fbx.FbxSurfacePhong.Create(self.scene, name)
            pbr = mat_data.get('pbrMetallicRoughness', {})
            bc = pbr.get('baseColorFactor', [1, 1, 1, 1])
            mat.Diffuse.Set(fbx.FbxDouble3(bc[0], bc[1], bc[2]))
            self.materials[i] = mat

        if textures_dir and os.path.isdir(textures_dir):
            self._apply_textures(textures_dir)

    def _apply_textures(self, textures_dir):
        type_map = {
            '_diffuse.': 'Diffuse', '_normal.': 'NormalMap', '_bump.': 'NormalMap',
            '_metallic.': 'Specular', '_roughness.': 'Shininess',
            '_ao.': 'Ambient', '_glow.': 'Emissive', '_emissive.': 'Emissive',
            '_opacity.': 'TransparentColor',
        }
        prop_map = {
            'Diffuse': lambda m: m.Diffuse,
            'NormalMap': lambda m: m.NormalMap,
            'Specular': lambda m: m.Specular,
            'Shininess': lambda m: m.Shininess,
            'Ambient': lambda m: m.Ambient,
            'Emissive': lambda m: m.Emissive,
            'TransparentColor': lambda m: m.TransparentColor,
        }

        tex_slots = {}
        for f in os.listdir(textures_dir):
            lower = f.lower()
            for pattern, slot in type_map.items():
                if pattern in lower:
                    tex_slots[slot] = os.path.join(textures_dir, f)
                    break

        for mat in self.materials.values():
            for slot, path in tex_slots.items():
                if slot in prop_map:
                    self._connect_texture(prop_map[slot](mat), path)

    def _connect_texture(self, prop, tex_path):
        ftex = fbx.FbxFileTexture.Create(self.scene, "")
        ftex.SetFileName(os.path.abspath(tex_path))
        ftex.SetRelativeFileName(os.path.join('textures', os.path.basename(tex_path)))
        ftex.SetTextureUse(fbx.FbxTexture.ETextureUse.eStandard)
        ftex.SetMappingType(fbx.FbxTexture.EMappingType.eUV)
        ftex.SetMaterialUse(fbx.FbxFileTexture.EMaterialUse.eModelMaterial)
        ftex.UseMaterial.Set(True)
        prop.ConnectSrcObject(ftex)

    # --- Nodes & Hierarchy ---

    def build_nodes(self, gltf):
        for i, nd in enumerate(gltf.get('nodes', [])):
            name = nd.get('name', f'Node_{i}')
            node = fbx.FbxNode.Create(self.scene, name)
            self.nodes[i] = node

            t = nd.get('translation', [0, 0, 0])
            r = nd.get('rotation', [0, 0, 0, 1])
            s = nd.get('scale', [1, 1, 1])

            node.LclTranslation.Set(fbx.FbxDouble3(t[0], t[1], t[2]))
            node.LclRotation.Set(fbx.FbxDouble3(*QuatMath.to_euler(r)))
            node.LclScaling.Set(fbx.FbxDouble3(s[0], s[1], s[2]))

            if 'mesh' not in nd:
                skel = fbx.FbxSkeleton.Create(self.scene, name)
                skel.SetSkeletonType(
                    fbx.FbxSkeleton.EType.eRoot if name in ('RootNode', 'BoneRoot')
                    else fbx.FbxSkeleton.EType.eLimbNode
                )
                node.SetNodeAttribute(skel)

    def build_hierarchy(self, gltf):
        all_children = set()
        for nd in gltf.get('nodes', []):
            for c in nd.get('children', []):
                all_children.add(c)
                self.nodes[gltf['nodes'].index(nd)].AddChild(self.nodes[c])

        root = self.scene.GetRootNode()
        for i in range(len(gltf.get('nodes', []))):
            if i not in all_children:
                root.AddChild(self.nodes[i])

    # --- Meshes & Skinning ---

    def build_meshes(self, glb, gltf):
        for node_idx, nd in enumerate(gltf.get('nodes', [])):
            if 'mesh' not in nd:
                continue

            mesh_data = gltf['meshes'][nd['mesh']]
            node = self.nodes[node_idx]
            fbx_mesh = fbx.FbxMesh.Create(self.scene, mesh_data.get('name', 'Mesh'))
            node.SetNodeAttribute(fbx_mesh)

            all_pos, all_norm, all_uv, all_idx = [], [], [], []
            all_joints, all_weights = [], []
            v_offset = 0

            for prim in mesh_data.get('primitives', []):
                attrs = prim.get('attributes', {})
                positions = glb.read_accessor(attrs['POSITION']) if 'POSITION' in attrs else []
                normals = glb.read_accessor(attrs['NORMAL']) if 'NORMAL' in attrs else []
                uvs = glb.read_accessor(attrs['TEXCOORD_0']) if 'TEXCOORD_0' in attrs else []
                joints = glb.read_accessor(attrs['JOINTS_0']) if 'JOINTS_0' in attrs else []
                weights = glb.read_accessor(attrs['WEIGHTS_0']) if 'WEIGHTS_0' in attrs else []
                indices = glb.read_indices(prim['indices']) if 'indices' in prim else list(range(len(positions)))

                all_pos.extend(positions)
                all_norm.extend(normals)
                all_uv.extend(uvs)
                all_joints.extend(joints)
                all_weights.extend(weights)
                all_idx.extend([idx + v_offset for idx in indices])
                v_offset += len(positions)

            # Assign material
            mat_idx = mesh_data['primitives'][0].get('material', 0) if mesh_data.get('primitives') else 0
            if mat_idx in self.materials:
                node.AddMaterial(self.materials[mat_idx])

            # Geometry
            fbx_mesh.InitControlPoints(len(all_pos))
            for vi, pos in enumerate(all_pos):
                fbx_mesh.SetControlPointAt(fbx.FbxVector4(pos[0], pos[1], pos[2]), vi)

            for i in range(0, len(all_idx), 3):
                fbx_mesh.BeginPolygon(0)
                fbx_mesh.AddPolygon(all_idx[i])
                fbx_mesh.AddPolygon(all_idx[i + 1])
                fbx_mesh.AddPolygon(all_idx[i + 2])
                fbx_mesh.EndPolygon()

            # Layer: material
            fbx_mesh.CreateLayer()
            layer = fbx_mesh.GetLayer(0)
            mat_elem = fbx.FbxLayerElementMaterial.Create(fbx_mesh, "")
            mat_elem.SetMappingMode(fbx.FbxLayerElement.EMappingMode.eAllSame)
            mat_elem.SetReferenceMode(fbx.FbxLayerElement.EReferenceMode.eIndexToDirect)
            mat_elem.GetIndexArray().Add(0)
            layer.SetMaterials(mat_elem)

            # Layer: normals
            if all_norm:
                ne = fbx.FbxLayerElementNormal.Create(fbx_mesh, "")
                ne.SetMappingMode(fbx.FbxLayerElement.EMappingMode.eByControlPoint)
                ne.SetReferenceMode(fbx.FbxLayerElement.EReferenceMode.eDirect)
                for n in all_norm:
                    ne.GetDirectArray().Add(fbx.FbxVector4(n[0], n[1], n[2]))
                layer.SetNormals(ne)

            # Layer: UVs
            if all_uv:
                ue = fbx.FbxLayerElementUV.Create(fbx_mesh, "UVMap")
                ue.SetMappingMode(fbx.FbxLayerElement.EMappingMode.eByControlPoint)
                ue.SetReferenceMode(fbx.FbxLayerElement.EReferenceMode.eDirect)
                for uv in all_uv:
                    ue.GetDirectArray().Add(fbx.FbxVector2(uv[0], 1.0 - uv[1]))
                layer.SetUVs(ue)

            # Skinning (glTF spec: mesh node transform MUST be ignored)
            # TransformMatrix = identity, TransformLinkMatrix = IBM^-1
            if all_joints and all_weights and 'skin' in nd:
                self._build_skin(fbx_mesh, glb, gltf, nd, all_joints, all_weights)

            # Blend shapes / morph targets
            targets = mesh_data['primitives'][0].get('targets', []) if mesh_data.get('primitives') else []
            if targets:
                target_names = mesh_data.get('extras', {}).get('targetNames', [])
                self._build_blend_shapes(fbx_mesh, glb, gltf, targets, target_names, len(all_pos))

    def _build_skin(self, fbx_mesh, glb, gltf, nd, all_joints, all_weights):
        skin_data = gltf['skins'][nd['skin']]
        joint_nodes = skin_data['joints']
        ibms = glb.read_accessor(skin_data['inverseBindMatrices']) if 'inverseBindMatrices' in skin_data else None

        skin = fbx.FbxSkin.Create(self.scene, "")
        mesh_xform = fbx.FbxAMatrix()

        for ji, joint_idx in enumerate(joint_nodes):
            cluster = fbx.FbxCluster.Create(self.scene, "")
            cluster.SetLink(self.nodes[joint_idx])
            cluster.SetLinkMode(fbx.FbxCluster.ELinkMode.eNormalize)

            for vi in range(len(all_joints)):
                for wi in range(4):
                    if int(all_joints[vi][wi]) == ji and all_weights[vi][wi] > 0:
                        cluster.AddControlPointIndex(vi, all_weights[vi][wi])

            cluster.SetTransformMatrix(mesh_xform)
            if ibms:
                cluster.SetTransformLinkMatrix(col_major_to_fbx_matrix(ibms[ji]).Inverse())
            skin.AddCluster(cluster)

        fbx_mesh.AddDeformer(skin)

    def _build_blend_shapes(self, fbx_mesh, glb, gltf, targets, target_names, vertex_count):
        blend_shape = fbx.FbxBlendShape.Create(self.scene, "BlendShape")

        for ti, target in enumerate(targets):
            name = target_names[ti] if ti < len(target_names) else f'Target_{ti}'
            channel = fbx.FbxBlendShapeChannel.Create(self.scene, name)
            shape = fbx.FbxShape.Create(self.scene, name)

            shape.InitControlPoints(vertex_count)

            # Get base positions from the mesh
            base_points = [fbx_mesh.GetControlPointAt(i) for i in range(vertex_count)]

            # Read position deltas
            if 'POSITION' in target:
                deltas = glb.read_accessor(target['POSITION'])
                for vi in range(min(len(deltas), vertex_count)):
                    bx = base_points[vi][0] + deltas[vi][0]
                    by = base_points[vi][1] + deltas[vi][1]
                    bz = base_points[vi][2] + deltas[vi][2]
                    shape.SetControlPointAt(fbx.FbxVector4(bx, by, bz), vi)
            else:
                for vi in range(vertex_count):
                    shape.SetControlPointAt(base_points[vi], vi)

            # Read normal deltas
            if 'NORMAL' in target:
                normal_layer = shape.CreateLayer()
                ne = fbx.FbxLayerElementNormal.Create(shape, "")
                ne.SetMappingMode(fbx.FbxLayerElement.EMappingMode.eByControlPoint)
                ne.SetReferenceMode(fbx.FbxLayerElement.EReferenceMode.eDirect)
                base_normals_layer = fbx_mesh.GetLayer(0).GetNormals()
                normal_deltas = glb.read_accessor(target['NORMAL'])
                for vi in range(min(len(normal_deltas), vertex_count)):
                    if base_normals_layer:
                        bn = base_normals_layer.GetDirectArray().GetAt(vi)
                        ne.GetDirectArray().Add(fbx.FbxVector4(
                            bn[0] + normal_deltas[vi][0],
                            bn[1] + normal_deltas[vi][1],
                            bn[2] + normal_deltas[vi][2],
                        ))
                    else:
                        ne.GetDirectArray().Add(fbx.FbxVector4(*normal_deltas[vi]))
                shape.GetLayer(0).SetNormals(ne)

            channel.AddTargetShape(shape, 100.0)
            blend_shape.AddBlendShapeChannel(channel)

        fbx_mesh.AddDeformer(blend_shape)

    # --- Animation ---

    def build_animations(self, glb, gltf):
        if not gltf.get('animations'):
            return

        anim_data = gltf['animations'][0]
        stack = fbx.FbxAnimStack.Create(self.scene, "Take 001")
        layer = fbx.FbxAnimLayer.Create(self.scene, "BaseLayer")
        stack.AddMember(layer)

        for channel in anim_data['channels']:
            node = self.nodes[channel['target']['node']]
            path = channel['target']['path']
            sampler = anim_data['samplers'][channel['sampler']]
            times = glb.read_accessor(sampler['input'])
            values = glb.read_accessor(sampler['output'])

            if path == 'translation':
                self._write_curves(node.LclTranslation, layer, times, values)
            elif path == 'rotation':
                self._write_curves(node.LclRotation, layer, times, QuatMath.continuous_euler(values))
            elif path == 'scale':
                self._write_curves(node.LclScaling, layer, times, values)

    def _write_curves(self, prop, layer, times, values):
        for axis in range(3):
            curve = prop.GetCurve(layer, ['X', 'Y', 'Z'][axis], True)
            curve.KeyModifyBegin()
            for k in range(len(times)):
                t = fbx.FbxTime()
                t.SetSecondDouble(times[k])
                idx = curve.KeyAdd(t)[0]
                curve.KeySetValue(idx, values[k][axis])
                curve.KeySetInterpolation(idx, fbx.FbxAnimCurveDef.EInterpolationType.eInterpolationCubic)
            curve.KeyModifyEnd()

    # --- Export ---

    def export(self, fbx_path):
        exporter = fbx.FbxExporter.Create(self.manager, "")
        fmt = self.manager.GetIOPluginRegistry().GetNativeWriterFormat()
        if not exporter.Initialize(fbx_path, fmt, self.manager.GetIOSettings()):
            raise RuntimeError(f"Export failed: {exporter.GetStatus().GetErrorString()}")
        exporter.Export(self.scene)
        exporter.Destroy()
        self.manager.Destroy()


# --- Entry Point ---

def convert(glb_path, fbx_path, textures_dir=None):
    glb = GlbParser(glb_path)
    gltf = glb.gltf

    builder = FbxBuilder()
    builder.build_materials(gltf, textures_dir)
    builder.build_nodes(gltf)
    builder.build_hierarchy(gltf)
    builder.build_meshes(glb, gltf)
    builder.build_animations(glb, gltf)
    builder.export(fbx_path)
    print(f"Exported: {fbx_path}")


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python glb_to_fbx.py <input.glb> <output.fbx> [textures_dir]")
        sys.exit(1)
    convert(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
