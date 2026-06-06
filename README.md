# Reallusion ActorCore Ripper

Browse, search, and download 3D characters, motions, and props from Reallusion ActorCore. Decrypts and converts to FBX or GLB.

## Requirements

- [Node.js](https://nodejs.org/)
- [Python 3.10](https://www.python.org/) with [Autodesk FBX SDK](https://aps.autodesk.com/developer/overview/fbx-sdk) (for FBX export)

## Setup

```bash
cd tool
npm install
```

Install the FBX Python SDK wheel:
```bash
py -3.10 -m pip install "<path-to-fbx-sdk>/fbx-2020.3.9-cp310-none-win_amd64.whl"
```

## Usage

Run the tool:

- **Windows**: double-click `run-tool.bat`
- **Linux / macOS**: `./run-tool.sh`

The app opens in your browser at `http://localhost:3939`. Browse characters and motions, filter by category and tags, then click FBX or GLB to download.

## Output

Downloaded models are saved to the `output/` folder.

### FBX mode

```
output/
  ModelName/
    ModelName.fbx
    textures/
      Character_Diffuse.png
      Character_Normal.jpg
      Character_Metallic.jpg
      ...
```

FBX with externally referenced textures. Includes:
- Mesh with normals and UVs
- Skeleton with proper bind pose
- Skinning weights
- Blend shapes / morph targets
- Animations (continuous Euler, cubic interpolation)
- Materials with texture references

### GLB mode

```
output/
  ModelName/
    ModelName.glb
```

Single self-contained file with all textures embedded.

Motions (animations) export without a textures folder.

## Supported platforms

- Windows x64
- Linux x64
- macOS ARM64 (Apple Silicon)
