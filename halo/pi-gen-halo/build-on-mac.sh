#!/usr/bin/env bash
# macOS entry point; pi-gen runs inside a dedicated Debian Lima VM.
set -euo pipefail
umask 077
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
out="$PWD/halo-mac-dist"
vm=halo-image-builder
mode=debug
while [ "$#" -gt 0 ]; do
  case $1 in
    --release) mode=release; shift ;;
    --no-ssh) mode=no-ssh; shift ;;
    --output-dir) [ "$#" -ge 2 ] && [ -n "$2" ] || exit 64; out=$2; shift 2 ;;
    -h|--help)
      echo 'Usage: bash build-on-mac.sh [--release | --no-ssh] [--output-dir DIR]'
      echo 'Requires Lima 2.x (brew install lima). Defaults to a private password-SSH debug build.'
      exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 64 ;;
  esac
done
[ "$(uname -s)" = Darwin ] || { echo 'For Linux, run pi-gen-halo.sh instead.' >&2; exit 69; }
command -v limactl >/dev/null || { echo 'Install Lima first: brew install lima' >&2; exit 69; }
for utility in tar shasum mktemp; do command -v "$utility" >/dev/null; done
[ -f "$here/pi-gen-halo.sh" ] && [ -d "$here/assets" ] ||
  { echo 'Open this script in the complete HALO build directory.' >&2; exit 66; }

guest() { limactl shell --tty=false --workdir=/tmp -- "$vm" "$@"; }
instances=$(limactl list --format '{{.Name}}')
if printf '%s\n' "$instances" | grep -Fxq "$vm"; then
  limactl start --tty=false "$vm"
  guest bash -c 'test -f "$HOME/.halo-image-builder-v1"' ||
    { echo "A Lima VM named $vm already exists but was not created by this script." >&2; exit 73; }
else
  limactl start --tty=false --name "$vm" --cpus 4 --memory 4 --disk 24 \
    --mount-none --containerd=none template:debian-13
  guest bash -c 'umask 077; touch "$HOME/.halo-image-builder-v1"'
fi

echo 'Preparing pi-gen inside the Linux VM (the first run downloads packages)...'
guest bash -c '
  set -e
  marker="$HOME/.halo-pigen-deps-v1"
  if [ ! -f "$marker" ]; then
    sudo -n apt-get update
    sudo -n env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      arch-test bc ca-certificates curl debootstrap dosfstools e2fsprogs file git gnupg kmod \
      libcap2-bin openssl parted pigz qemu-user-binfmt quilt rsync xxd xz-utils zerofree zip
    touch "$marker"
  fi
  sudo -n losetup --find >/dev/null 2>&1 || sudo -n modprobe loop
  sudo -n losetup --find >/dev/null
'
w=$(guest mktemp -d /tmp/halo-mac-build.XXXXXXXX)
[[ "$w" =~ ^/tmp/halo-mac-build\.[a-zA-Z0-9]+$ ]] || { echo 'Unexpected VM workspace path.' >&2; exit 70; }
echo "VM build directory: $w"
guest mkdir -m 700 "$w/src" "$w/tmp"
COPYFILE_DISABLE=1 tar -C "$here" -cf - pi-gen-halo.sh assets |
  guest tar -C "$w/src" -xf -
guest bash -c '
  set -e
  cd "$1/src"
  export TMPDIR="$1/tmp"
  case "$2" in
    debug) bash pi-gen-halo.sh --ssh-password-debug --output-dir "$1/out" ;;
    release) bash pi-gen-halo.sh --factory-ssh --output-dir "$1/out" ;;
    no-ssh) bash pi-gen-halo.sh --output-dir "$1/out" ;;
    *) exit 64 ;;
  esac
' _ "$w" "$mode"

mkdir -p "$out"
out=$(cd "$out" && pwd)
result=$(mktemp -d "$out/$mode.XXXXXXXX")
# Transfer only the output directory; no need to mount the Mac home directory.
guest tar -C "$w/out" -cf - . | tar -C "$result" -xpf -
[ -f "$result/README.txt" ] && [ -f "$result/SHA256SUMS" ]
chmod 600 "$result/README.txt"
(cd "$result"; shasum -a 256 -c SHA256SUMS)
# Only clean up our validated, temporary guest path after a verified transfer.
guest sudo -n rm -rf --one-file-system -- "$w" ||
  echo "Build succeeded, but could not clean VM build directory: $w" >&2
echo "Ready: $result"
if [ "$mode" = debug ]; then echo 'Open README.txt for the private SSH login. Do not publish this folder.'; fi
