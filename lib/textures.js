const fs = require('fs');
const path = require('path');
const { download } = require('./download');

// Priority order for dedup - first match for a given URL wins the filename
const TYPE_PRIORITY = [
  'Diffuse', 'Normal', 'Metallic', 'Roughness', 'AO', 'Glow', 'Opacity'
];

function parseTextureList(meshJson) {
  const meshData = typeof meshJson === 'string' ? JSON.parse(meshJson) : meshJson;
  const textures = [];

  for (const meshName of Object.keys(meshData)) {
    const materials = meshData[meshName].Materials;
    for (const matName of Object.keys(materials)) {
      const mat = materials[matName];
      if (!mat.Textures) continue;

      for (const texType of Object.keys(mat.Textures)) {
        const url = mat.Textures[texType]['Texture Path'];
        if (!url) continue;
        const ext = path.extname(url.split('?')[0]) || '.jpg';
        textures.push({ texType, url, matName, ext });
      }
    }
  }

  return textures;
}

async function downloadTextures(meshJson, texDir, onProgress) {
  const list = parseTextureList(meshJson);
  const textureMap = {};
  const urlToPath = {};

  list.sort((a, b) => {
    return TYPE_PRIORITY.indexOf(a.texType) - TYPE_PRIORITY.indexOf(b.texType);
  });

  const toDownload = [];

  for (const item of list) {
    const urlBase = item.url.split('?')[0];

    if (urlToPath[urlBase]) {
      textureMap[item.texType] = urlToPath[urlBase];
      continue;
    }

    const filename = `${item.matName}_${item.texType}${item.ext}`;
    const texPath = path.join(texDir, filename);
    textureMap[item.texType] = texPath;
    urlToPath[urlBase] = texPath;

    if (!fs.existsSync(texPath)) {
      toDownload.push({ ...item, texPath });
    }
  }

  for (let i = 0; i < toDownload.length; i++) {
    const { texType, url, texPath } = toDownload[i];

    try {
      await download(url, texPath, (received, total) => {
        if (onProgress) {
          const pct = total ? Math.round((received / total) * 100) : 0;
          onProgress(i, toDownload.length, texType, pct);
        }
      });
    } catch (err) {
      console.error(`[Texture] ${texType}: FAILED (${err.message})`);
    }
  }

  return textureMap;
}

module.exports = { downloadTextures };
