#!/bin/bash
if [ -z "$1" ]; then
    echo "Usage: ./decrypt-glb.sh <path-to-json>"
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
node "$SCRIPT_DIR/main.js" --glb "$1"
