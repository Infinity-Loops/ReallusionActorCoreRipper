const fs = require('fs');
const path = require('path');
const { download } = require('./lib/download');
const { decryptBuffer } = require('./lib/decrypt');
const { downloadTextures } = require('./lib/textures');
const { convertGlbToFbx } = require('./lib/assimp-convert');
const { embedTextures, exportGltfWithTexturePaths } = require('./lib/glb-embed');


async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes('--glb') ? 'glb' : 'fbx';
  const jsonPath = args.find(a => !a.startsWith('--'));

  if (!jsonPath) {
    console.error('Usage: node main.js [--fbx|--glb] <path-to-json>');
    process.exit(1);
  }

  const json = JSON.parse(fs.readFileSync(path.resolve(jsonPath), 'utf8'));
  const data = json.ReturnData || json;
  const name = data.Name || data.UrlName || path.basename(jsonPath, '.json');

  console.log(`\n=== ${name} (${mode.toUpperCase()}) ===\n`);

  const outDir = path.resolve(path.dirname(jsonPath), name);
  fs.mkdirSync(outDir, { recursive: true });

  // --- GLB source ---
  const encGlbPath = path.join(outDir, '_encrypted.glb');
  const localGlb = path.resolve(path.dirname(jsonPath), `${(data.UrlName || name).toLowerCase()}.glb`);

  if (fs.existsSync(localGlb)) {
    console.log(`[GLB] Local: ${path.basename(localGlb)}`);
    fs.copyFileSync(localGlb, encGlbPath);
  } else if (data.Url) {
    console.log('[GLB] Downloading...');
    await download(data.Url, encGlbPath);
    console.log(`[GLB] ${(fs.statSync(encGlbPath).size / 1024 / 1024).toFixed(1)} MB`);
  } else {
    console.error('No GLB source found.');
    process.exit(1);
  }

  // --- Decrypt ---
  const decGlbPath = path.join(outDir, '_decrypted.glb');
  if (data.EInfo && data.VInfo) {
    console.log('[Decrypt] AES-256-CBC...');
    const decrypted = decryptBuffer(fs.readFileSync(encGlbPath), data.EInfo, data.VInfo);
    fs.writeFileSync(decGlbPath, decrypted);
    const valid = decrypted.slice(0, 4).toString('ascii') === 'glTF';
    console.log(`[Decrypt] ${valid ? 'OK' : 'WARNING: invalid magic'} (${(decrypted.length / 1024 / 1024).toFixed(1)} MB)`);
  } else {
    fs.copyFileSync(encGlbPath, decGlbPath);
  }

  // --- Textures ---
  const texDir = path.join(outDir, 'textures');
  fs.mkdirSync(texDir, { recursive: true });

  let textureMap = {};
  if (data.Mesh) {
    textureMap = await downloadTextures(data.Mesh, texDir);
  }

  // --- Convert ---
  if (mode === 'fbx') {
    // Write a temp .gltf with texture URIs so Assimp references them externally
    const { gltfPath, binPath } = exportGltfWithTexturePaths(decGlbPath, outDir, textureMap);

    const fbxPath = path.join(outDir, `${name}.fbx`);
    console.log('\n[Convert] GLB -> FBX via Assimp...');
    convertGlbToFbx(gltfPath, fbxPath);
    console.log('[Convert] Done!');
    fs.unlinkSync(gltfPath);
    fs.unlinkSync(binPath);
  } else {
    const glbPath = path.join(outDir, `${name}.glb`);
    console.log('\n[Convert] Embedding textures into GLB...');
    embedTextures(decGlbPath, glbPath, textureMap);
    console.log('[Convert] Done!');
  }

  // --- Cleanup ---
  fs.unlinkSync(encGlbPath);
  fs.unlinkSync(decGlbPath);
  if (mode === 'glb') {
    fs.rmSync(texDir, { recursive: true, force: true });
  }

  // --- Summary ---
  console.log(`\n=== Output: ${outDir} ===`);
  if (mode === 'fbx') {
    console.log(`  ${name}.fbx`);
    console.log(`  textures/`);
    const seen = new Set();
    Object.entries(textureMap).forEach(([type, p]) => {
      const base = path.basename(p);
      if (!seen.has(base)) {
        seen.add(base);
        console.log(`    ${base}`);
      }
    });
  } else {
    console.log(`  ${name}.glb (textures embedded)`);
  }
}

main().catch(err => {
  console.error(`\nError: ${err.message}`);
  process.exit(1);
});
