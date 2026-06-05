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

async function downloadTextures(meshJson, texDir) {
  const list = parseTextureList(meshJson);
  const textureMap = {};
  const urlToPath = {};

  list.sort((a, b) => {
    return TYPE_PRIORITY.indexOf(a.texType) - TYPE_PRIORITY.indexOf(b.texType);
  });

  for (const { texType, url, matName, ext } of list) {
    const urlBase = url.split('?')[0];

    if (urlToPath[urlBase]) {
      textureMap[texType] = urlToPath[urlBase];
      console.log(`[Texture] ${texType}: same as ${path.basename(urlToPath[urlBase])}, reusing`);
      continue;
    }

    const filename = `${matName}_${texType}${ext}`;
    const texPath = path.join(texDir, filename);
    textureMap[texType] = texPath;
    urlToPath[urlBase] = texPath;

    if (fs.existsSync(texPath)) {
      console.log(`[Texture] ${texType}: cached`);
      continue;
    }

    try {
      process.stdout.write(`[Texture] ${texType}: downloading... `);
      await download(url, texPath);
      const size = (fs.statSync(texPath).size / 1024).toFixed(0);
      console.log(`OK (${size} KB)`);
    } catch (err) {
      console.log(`FAILED (${err.message})`);
    }
  }

  return textureMap;
}

module.exports = { downloadTextures };
