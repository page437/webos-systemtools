#!/bin/sh
# Builds dist/io.github.page437.systemtools_<version>_all.ipk without any LG tools.
set -eu
cd "$(dirname "$0")/.."
id=io.github.page437.systemtools
version=$(node -p 'require("./app/appinfo.json").version')
grep -q "VERSION = '$version'" app/app.js || { echo "Version in app/app.js passt nicht zu appinfo.json" >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/data/usr/palm/applications/$id" "$work/data/usr/palm/packages/$id" "$work/control" dist
cp app/* "$work/data/usr/palm/applications/$id/"
printf '{ "id": "%s", "version": "%s", "app": "%s" }\n' $id "$version" $id > "$work/data/usr/palm/packages/$id/packageinfo.json"
size=$(du -sk "$work/data" | cut -f1)
printf 'Package: %s\nVersion: %s\nSection: misc\nPriority: optional\nArchitecture: all\nInstalled-Size: %s\nMaintainer: page437\nDescription: Systemtools\nwebOS-Package-Format-Version: 2\nwebOS-Packager-Version: x.y.x\n' $id "$version" "$((size * 1024))" > "$work/control/control"
find "$work" -type d -exec chmod 755 {} +; find "$work" -type f -exec chmod 644 {} +
tar -C "$work/control" --owner=0 --group=0 -czf "$work/control.tar.gz" ./control
tar -C "$work/data" --owner=0 --group=0 -czf "$work/data.tar.gz" ./usr
printf '2.0\n' > "$work/debian-binary"
out="dist/${id}_${version}_all.ipk"
python3 tools/mkipk.py "$out" "$work/debian-binary" "$work/control.tar.gz" "$work/data.tar.gz"
echo "$out"
