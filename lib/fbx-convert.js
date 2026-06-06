const { execSync } = require('child_process');
const path = require('path');

const SCRIPT_PATH = path.join(__dirname, 'glb_to_fbx.py');

function convertGlbToFbx(glbPath, fbxPath, texturesDir) {
  const absGlb = path.resolve(glbPath);
  const absFbx = path.resolve(fbxPath);

  let cmd = `py -3.10 "${SCRIPT_PATH}" "${absGlb}" "${absFbx}"`;
  if (texturesDir) {
    cmd += ` "${path.resolve(texturesDir)}"`;
  }

  execSync(cmd, { stdio: 'pipe', timeout: 120000 });
}

module.exports = { convertGlbToFbx };
