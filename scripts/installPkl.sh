#!/bin/sh
# puts the pkl that builds the translations in the given folder. used by CI and both Dockerfiles
set -eu
version=0.33.2
case "$(uname -m)" in
  x86_64) arch=amd64 sha=bbed52ae778a1b403a919e68587862149bdd4b6b6bbb869df4c92aa30bfb2dce ;;
  aarch64) arch=aarch64 sha=c40945073fe071d085bd17559a1d7d5ec105ef2dffff4ed0f93d2e3aa365a932 ;;
  *) echo "no pkl for $(uname -m)" >&2; exit 1 ;;
esac
bun -e 'const r = await fetch(process.argv[1]); if (!r.ok) throw new Error(`${r.status} for ${r.url}`); await Bun.write(process.argv[2], r)' \
  "https://github.com/apple/pkl/releases/download/$version/pkl-linux-$arch" "$1/pkl"
echo "$sha  $1/pkl" | sha256sum -c
chmod +x "$1/pkl"
