const fs = require('fs');
const path = require('path');

const TEX_TYPE_TO_GLTF = {
  Diffuse: { field: 'pbrMetallicRoughness', prop: 'baseColorTexture' },
  Metallic: { field: 'pbrMetallicRoughness', prop: 'metallicRoughnessTexture' },
  Roughness: { field: 'pbrMetallicRoughness', prop: 'metallicRoughnessTexture' },
  Normal: { field: null, prop: 'normalTexture' },
  Glow: { field: null, prop: 'emissiveTexture' },
  Opacity: { field: 'pbrMetallicRoughness', prop: 'baseColorTexture' },
  AO: { field: null, prop: 'occlusionTexture' },
};

function parseGlb(buffer) {
  const magic = buffer.readUInt32LE(0);
  if (magic !== 0x46546C67) throw new Error('Not a valid GLB file');

  const version = buffer.readUInt32LE(4);
  const totalLength = buffer.readUInt32LE(8);

  let offset = 12;
  let jsonChunk = null;
  let binChunk = null;

  while (offset < totalLength) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.readUInt32LE(offset + 4);
    const chunkData = buffer.slice(offset + 8, offset + 8 + chunkLength);

    if (chunkType === 0x4E4F534A) {
      jsonChunk = JSON.parse(chunkData.toString('utf8'));
    } else if (chunkType === 0x004E4942) {
      binChunk = chunkData;
    }

    offset += 8 + chunkLength;
  }

  return { version, jsonChunk, binChunk };
}

function buildGlb(gltfJson, binBuffer) {
  const jsonStr = JSON.stringify(gltfJson);
  // JSON chunk must be padded to 4-byte boundary with spaces
  const jsonPad = (4 - (jsonStr.length % 4)) % 4;
  const jsonBuf = Buffer.from(jsonStr + ' '.repeat(jsonPad), 'utf8');

  // BIN chunk must be padded to 4-byte boundary with zeros
  const binPad = (4 - (binBuffer.length % 4)) % 4;
  const binBuf = binPad > 0
    ? Buffer.concat([binBuffer, Buffer.alloc(binPad)])
    : binBuffer;

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546C67, 0); // magic
  header.writeUInt32LE(2, 4);           // version
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4E4F534A, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.length, 0);
  binHeader.writeUInt32LE(0x004E4942, 4);

  return Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuf]);
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'image/jpeg';
}

function embedTextures(glbPath, outputPath, textureMap) {
  const glbBuffer = fs.readFileSync(glbPath);
  const { jsonChunk, binChunk } = parseGlb(glbBuffer);

  const gltf = jsonChunk;
  if (!gltf.buffers) gltf.buffers = [{ byteLength: binChunk.length }];
  if (!gltf.bufferViews) gltf.bufferViews = [];
  if (!gltf.accessors) gltf.accessors = [];
  if (!gltf.images) gltf.images = [];
  if (!gltf.textures) gltf.textures = [];
  if (!gltf.samplers) gltf.samplers = [];
  if (!gltf.materials) gltf.materials = [];

  // Add a default sampler if none exists
  if (gltf.samplers.length === 0) {
    gltf.samplers.push({
      magFilter: 9729, // LINEAR
      minFilter: 9987, // LINEAR_MIPMAP_LINEAR
      wrapS: 10497,    // REPEAT
      wrapT: 10497,    // REPEAT
    });
  }
  const samplerIndex = 0;

  // Append image data to the binary chunk
  const extraBuffers = [];
  let currentOffset = binChunk.length;
  // Align to 4 bytes
  const initialPad = (4 - (currentOffset % 4)) % 4;
  if (initialPad > 0) {
    extraBuffers.push(Buffer.alloc(initialPad));
    currentOffset += initialPad;
  }

  const addedTextures = {}; // texType -> textureIndex
  const opacitySameAsDiffuse = textureMap.Opacity && textureMap.Diffuse
    && textureMap.Opacity === textureMap.Diffuse;

  // Process in order: Diffuse first so we can reuse for Opacity
  const order = ['Diffuse', 'Normal', 'Metallic', 'Roughness', 'AO', 'Glow', 'Opacity'];
  for (const texType of order) {
    const texPath = textureMap[texType];
    if (!texPath || !fs.existsSync(texPath)) continue;

    // Skip Opacity if same as Diffuse - will use baseColorTexture's alpha
    if (texType === 'Opacity' && opacitySameAsDiffuse) continue;

    // Skip if same file already added (dedup)
    const existingType = Object.keys(addedTextures).find(
      t => textureMap[t] === texPath
    );
    if (existingType) {
      addedTextures[texType] = addedTextures[existingType];
      continue;
    }

    const imageData = fs.readFileSync(texPath);
    const mimeType = getMimeType(texPath);

    // Pad to 4-byte alignment
    const pad = (4 - (currentOffset % 4)) % 4;
    if (pad > 0) {
      extraBuffers.push(Buffer.alloc(pad));
      currentOffset += pad;
    }

    const bufferViewIndex = gltf.bufferViews.length;
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: currentOffset,
      byteLength: imageData.length,
    });

    const imageIndex = gltf.images.length;
    gltf.images.push({
      mimeType,
      bufferView: bufferViewIndex,
    });

    const textureIndex = gltf.textures.length;
    gltf.textures.push({
      sampler: samplerIndex,
      source: imageIndex,
    });

    addedTextures[texType] = textureIndex;
    extraBuffers.push(imageData);
    currentOffset += imageData.length;
  }

  // Update materials with texture references
  for (const mat of gltf.materials) {
    if (!mat.pbrMetallicRoughness) mat.pbrMetallicRoughness = {};
    const pbr = mat.pbrMetallicRoughness;

    if (addedTextures.Diffuse !== undefined) {
      pbr.baseColorTexture = { index: addedTextures.Diffuse };
      // If opacity uses same texture, enable alpha mode
      if (opacitySameAsDiffuse) {
        mat.alphaMode = 'MASK';
        mat.alphaCutoff = 0.5;
      }
    }

    if (addedTextures.Metallic !== undefined || addedTextures.Roughness !== undefined) {
      const idx = addedTextures.Metallic ?? addedTextures.Roughness;
      pbr.metallicRoughnessTexture = { index: idx };
    }

    if (addedTextures.Normal !== undefined) {
      mat.normalTexture = { index: addedTextures.Normal };
    }

    if (addedTextures.AO !== undefined) {
      mat.occlusionTexture = { index: addedTextures.AO };
    }

    if (addedTextures.Glow !== undefined) {
      mat.emissiveTexture = { index: addedTextures.Glow };
      mat.emissiveFactor = mat.emissiveFactor || [1, 1, 1];
    }

    if (addedTextures.Opacity !== undefined && !opacitySameAsDiffuse) {
      // Separate opacity texture - glTF doesn't natively support this,
      // use KHR extension or fall back to alpha mode
      mat.alphaMode = 'MASK';
      mat.alphaCutoff = 0.5;
    }
  }

  // Update buffer total size
  const newBin = Buffer.concat([binChunk, ...extraBuffers]);
  gltf.buffers[0].byteLength = newBin.length;

  const outputBuffer = buildGlb(gltf, newBin);
  fs.writeFileSync(outputPath, outputBuffer);
}

function exportGltfWithTexturePaths(glbPath, outputDir, textureMap) {
  const glbBuffer = fs.readFileSync(glbPath);
  const { jsonChunk, binChunk } = parseGlb(glbBuffer);

  const gltf = jsonChunk;
  if (!gltf.images) gltf.images = [];
  if (!gltf.textures) gltf.textures = [];
  if (!gltf.samplers) gltf.samplers = [];
  if (!gltf.materials) gltf.materials = [];

  if (gltf.samplers.length === 0) {
    gltf.samplers.push({
      magFilter: 9729,
      minFilter: 9987,
      wrapS: 10497,
      wrapT: 10497,
    });
  }

  const addedTextures = {};
  const opacitySameAsDiffuse = textureMap.Opacity && textureMap.Diffuse
    && textureMap.Opacity === textureMap.Diffuse;

  const order = ['Diffuse', 'Normal', 'Metallic', 'Roughness', 'AO', 'Glow', 'Opacity'];
  for (const texType of order) {
    const texPath = textureMap[texType];
    if (!texPath || !fs.existsSync(texPath)) continue;
    if (texType === 'Opacity' && opacitySameAsDiffuse) continue;

    const existingType = Object.keys(addedTextures).find(t => textureMap[t] === texPath);
    if (existingType) {
      addedTextures[texType] = addedTextures[existingType];
      continue;
    }

    const imageIndex = gltf.images.length;
    gltf.images.push({
      uri: 'textures/' + path.basename(texPath),
      mimeType: getMimeType(texPath),
    });

    const textureIndex = gltf.textures.length;
    gltf.textures.push({ sampler: 0, source: imageIndex });

    addedTextures[texType] = textureIndex;
  }

  for (const mat of gltf.materials) {
    if (!mat.pbrMetallicRoughness) mat.pbrMetallicRoughness = {};
    const pbr = mat.pbrMetallicRoughness;

    if (addedTextures.Diffuse !== undefined) {
      pbr.baseColorTexture = { index: addedTextures.Diffuse };
      if (opacitySameAsDiffuse) {
        mat.alphaMode = 'MASK';
        mat.alphaCutoff = 0.5;
      }
    }
    if (addedTextures.Metallic !== undefined || addedTextures.Roughness !== undefined) {
      pbr.metallicRoughnessTexture = { index: addedTextures.Metallic ?? addedTextures.Roughness };
    }
    if (addedTextures.Normal !== undefined) mat.normalTexture = { index: addedTextures.Normal };
    if (addedTextures.AO !== undefined) mat.occlusionTexture = { index: addedTextures.AO };
    if (addedTextures.Glow !== undefined) {
      mat.emissiveTexture = { index: addedTextures.Glow };
      mat.emissiveFactor = mat.emissiveFactor || [1, 1, 1];
    }
  }

  // Write .bin file (geometry data, unchanged)
  const binPath = path.join(outputDir, '_temp.bin');
  fs.writeFileSync(binPath, binChunk);
  gltf.buffers = [{ uri: '_temp.bin', byteLength: binChunk.length }];

  // Write .gltf file
  const gltfPath = path.join(outputDir, '_temp.gltf');
  fs.writeFileSync(gltfPath, JSON.stringify(gltf));

  return { gltfPath, binPath };
}

function extractTexturesFromGlb(glbPath, outputDir) {
  const glbBuffer = fs.readFileSync(glbPath);
  const { jsonChunk, binChunk } = parseGlb(glbBuffer);
  const gltf = jsonChunk;

  if (!gltf.images || !gltf.materials) return;

  // Map texture index to material slot name
  const texSlotNames = {};
  for (const mat of gltf.materials) {
    const pbr = mat.pbrMetallicRoughness || {};
    if (pbr.baseColorTexture) texSlotNames[pbr.baseColorTexture.index] = 'Diffuse';
    if (pbr.metallicRoughnessTexture) texSlotNames[pbr.metallicRoughnessTexture.index] = 'Metallic';
    if (mat.normalTexture) texSlotNames[mat.normalTexture.index] = 'Normal';
    if (mat.occlusionTexture) texSlotNames[mat.occlusionTexture.index] = 'AO';
    if (mat.emissiveTexture) texSlotNames[mat.emissiveTexture.index] = 'Glow';
  }

  const textures = gltf.textures || [];
  for (let ti = 0; ti < textures.length; ti++) {
    const tex = textures[ti];
    const imgIdx = tex.source;
    if (imgIdx === undefined || imgIdx >= gltf.images.length) continue;

    const img = gltf.images[imgIdx];
    if (img.bufferView === undefined) continue;

    const bv = gltf.bufferViews[img.bufferView];
    const offset = bv.byteOffset || 0;
    const data = binChunk.slice(offset, offset + bv.byteLength);

    const ext = img.mimeType === 'image/png' ? '.png' : '.jpg';
    const slotName = texSlotNames[ti] || `Texture_${ti}`;
    const matName = gltf.materials[0]?.name || 'Material';
    const filename = `${matName}_${slotName}${ext}`;

    fs.writeFileSync(path.join(outputDir, filename), data);
  }
}

module.exports = { embedTextures, exportGltfWithTexturePaths, extractTexturesFromGlb };
