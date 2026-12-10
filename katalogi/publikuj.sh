#!/bin/bash
# Publikacja cityon MCP w oficjalnym rejestrze MCP (wersja z server.json). Uruchom: bash katalogi/publikuj.sh
set -e
cd "$(dirname "$0")"
[ -x ./mcp-publisher ] || curl -sL "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_linux_amd64.tar.gz" | tar xz mcp-publisher
./mcp-publisher login dns --domain cityon.pl --private-key "$(openssl pkey -in ~/.config/cityon-mcp-registry/key.pem -outform DER | tail -c 32 | od -An -tx1 | tr -d ' \n')"
./mcp-publisher publish
curl -s "https://registry.modelcontextprotocol.io/v0/servers?search=pl.cityon/mcp" | grep -o '"version":"[^"]*"' | sort -u
