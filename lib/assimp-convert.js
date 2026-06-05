const koffi = require('koffi');
const fs = require('fs');
const path = require('path');
const os = require('os');

function getLibPath() {
  const platform = os.platform();
  const arch = os.arch();

  if (platform === 'win32' && arch === 'x64')
    return path.join(__dirname, '..', 'bin', 'win-x64', 'assimp.dll');
  if (platform === 'win32' && arch === 'ia32')
    return path.join(__dirname, '..', 'bin', 'win-x86', 'assimp.dll');
  if (platform === 'linux' && arch === 'x64')
    return path.join(__dirname, '..', 'bin', 'linux-x64', 'libassimp.so');
  if (platform === 'darwin' && arch === 'arm64')
    return path.join(__dirname, '..', 'bin', 'macos-arm64', 'libassimp.dylib');

  throw new Error(`Unsupported platform: ${platform}-${arch}`);
}

let _lib = null;
let _api = null;

function loadApi() {
  if (_api) return _api;

  const libPath = getLibPath();
  if (!fs.existsSync(libPath)) {
    throw new Error(`Assimp library not found at: ${libPath}`);
  }

  _lib = koffi.load(libPath);

  const aiScene = koffi.opaque('aiScene');
  const aiPropertyStore = koffi.opaque('aiPropertyStore');
  const aiFileIO = koffi.opaque('aiFileIO');

  _api = {
    aiImportFile: _lib.func('aiImportFile', koffi.pointer(aiScene), ['str', 'uint32']),
    aiImportFileExWithProperties: _lib.func('aiImportFileExWithProperties', koffi.pointer(aiScene), [
      'str', 'uint32', koffi.pointer(aiFileIO), koffi.pointer(aiPropertyStore)
    ]),
    aiExportScene: _lib.func('aiExportScene', 'int', [koffi.pointer(aiScene), 'str', 'str', 'uint32']),
    aiReleaseImport: _lib.func('aiReleaseImport', 'void', [koffi.pointer(aiScene)]),
    aiGetErrorString: _lib.func('aiGetErrorString', 'str', []),
    aiCreatePropertyStore: _lib.func('aiCreatePropertyStore', koffi.pointer(aiPropertyStore), []),
    aiReleasePropertyStore: _lib.func('aiReleasePropertyStore', 'void', [koffi.pointer(aiPropertyStore)]),
    aiSetImportPropertyFloat: _lib.func('aiSetImportPropertyFloat', 'void', [
      koffi.pointer(aiPropertyStore), 'str', 'float'
    ]),
    aiSetImportPropertyInteger: _lib.func('aiSetImportPropertyInteger', 'void', [
      koffi.pointer(aiPropertyStore), 'str', 'int'
    ]),
  };

  return _api;
}

// Post-processing flags
const aiProcess_JoinIdenticalVertices = 0x2;
const aiProcess_Triangulate = 0x8;
const aiProcess_LimitBoneWeights = 0x200;
const aiProcess_ImproveCacheLocality = 0x800;
const aiProcess_OptimizeMeshes = 0x200000;
const aiProcess_OptimizeGraph = 0x400000;
const aiProcess_GlobalScale = 0x8000000;

function convertGlbToFbx(glbPath, fbxPath) {
  const api = loadApi();

  const store = api.aiCreatePropertyStore();
  // glTF uses meters, FBX/Unity expects centimeters
  api.aiSetImportPropertyFloat(store, 'GLOBAL_SCALE_FACTOR', 100.0);

  const flags = aiProcess_Triangulate
    | aiProcess_JoinIdenticalVertices
    | aiProcess_LimitBoneWeights
    | aiProcess_ImproveCacheLocality
    | aiProcess_OptimizeMeshes
    | aiProcess_OptimizeGraph
    | aiProcess_GlobalScale;

  const scene = api.aiImportFileExWithProperties(glbPath, flags, null, store);
  api.aiReleasePropertyStore(store);

  if (!scene) {
    throw new Error(`Assimp import failed: ${api.aiGetErrorString()}`);
  }

  const result = api.aiExportScene(scene, 'fbx', fbxPath, 0);
  api.aiReleaseImport(scene);

  if (result !== 0) {
    throw new Error(`Assimp export failed: ${api.aiGetErrorString()}`);
  }
}

module.exports = { convertGlbToFbx };
