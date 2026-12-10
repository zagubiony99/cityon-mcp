#!/bin/bash
# Buduje ZIP wtyczki do katalogu ChatGPT (platform.openai.com/plugins) z folderu openai-plugin/.
# Wynik: dist/cityon-openai-plugin-<wersja>.zip (pliki w katalogu głównym archiwum).
set -euo pipefail
cd "$(dirname "$0")/../openai-plugin"
W=$(python3 -c 'import json;print(json.load(open("plugin.json"))["version"])')
mkdir -p ../dist
Z="../dist/cityon-openai-plugin-$W.zip"
rm -f "$Z"
zip -q -r -X "$Z" plugin.json mcp.json skills assets
unzip -l "$Z"
echo "Gotowe: $(cd ..; pwd)/dist/cityon-openai-plugin-$W.zip"
