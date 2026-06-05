# Reallusion ActorCore Ripper

Decrypts and converts 3D character models from Reallusion ActorCore into usable FBX or GLB files.

## Requirements

- [Node.js](https://nodejs.org/)
- [Blender](https://www.blender.org/) (update path in `settings.json`)

## Setup

Edit `settings.json` with your Blender installation path:

```json
{
  "blenderPath": "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe"
}
```

## Usage

### Windows

Drag and drop a `.json` file onto:

- `decrypt-fbx.bat` - outputs FBX with external textures (ideal for Unity)
- `decrypt-glb.bat` - outputs a single GLB with embedded textures

### Linux / macOS

```bash
./decrypt-fbx.sh path/to/model.json
./decrypt-glb.sh path/to/model.json
```

## How to get the JSON files

1. Open https://actorcore.reallusion.com/3d-character/ in your browser
2. Open DevTools > **Network** tab
3. Browse or preview the character you want
4. Filter network requests for POST calls to:
   ```
   https://api-actorcore.reallusion.com/v2/Content/GLB
   ```
5. Find the response that matches your model. For example, if you're viewing **Business-M-0084**, look for a response starting with:
   ```json
   {"ReturnCode":2,"ReturnData":{"Name":"Business-M-0084",...}}
   ```
6. Copy the full response JSON and save it as a `.json` file (e.g. `business-m-0084.json`)
7. Place the `.json` file anywhere and drag it onto the bat script

## Output

### FBX mode

```
ModelName/
  ModelName.fbx
  textures/
    Character_Diffuse.png
    Character_Normal.jpg
    Character_Metallic.jpg
    ...
```

### GLB mode

```
ModelName/
  ModelName.glb
```

Single self-contained file with all textures embedded.
