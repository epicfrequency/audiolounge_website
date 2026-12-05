#!/usr/bin/env bash
# Build a Pi 3/4/5 arm64, headless Ethernet HALO image using Raspberry Pi pi-gen.
set -euo pipefail

PIGEN_URL=https://github.com/RPi-Distro/pi-gen.git
PIGEN_REF=ac7da68984dee90bee0e581a3dd2af067ec824bd
HALO_VERSION=1.1.1
HALO_SHA256=1822af5328d931f78751dc1d74189346d73f65893aa5291711a5f4c110ea1e3c
IMAGE="HALO-Pi-ARM64-${HALO_VERSION}"
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
out="$PWD/halo-dist"
mode=native
ssh_public_key=
key_line=
password_debug=0
factory_ssh=0
factory_password=halo-setup
debug_password=

usage() {
  echo 'Usage: bash pi-gen-halo.sh [--prepare-only | --docker] [--ssh-public-key FILE.pub | --ssh-password-debug | --factory-ssh] [--output-dir DIR]'
  echo 'Run on Linux. Native builds need pi-gen dependencies and root/sudo; Docker builds need a privileged-capable local Docker daemon.'
}
while (($#)); do
  case $1 in
    --prepare-only) [[ $mode == native ]] || exit 64; mode=prepare; shift ;;
    --docker) [[ $mode == native ]] || exit 64; mode=docker; shift ;;
    --ssh-public-key) [[ $# -ge 2 && -n $2 && -z $ssh_public_key ]] || exit 64; ssh_public_key=$2; shift 2 ;;
    --ssh-password-debug) [[ $password_debug == 0 ]] || exit 64; password_debug=1; shift ;;
    --factory-ssh) [[ $factory_ssh == 0 ]] || exit 64; factory_ssh=1; shift ;;
    --output-dir) [[ $# -ge 2 && -n $2 ]] || exit 64; out=$2; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 64 ;;
  esac
done
[[ $(uname -s) == Linux ]] || { echo 'Use a Linux machine or VM.' >&2; exit 69; }
for t in git curl sha256sum bash install; do command -v "$t" >/dev/null; done
if [[ $factory_ssh == 1 ]]; then
  [[ $password_debug == 0 && -z "$ssh_public_key" ]] || { echo 'Choose one SSH mode.' >&2; exit 64; }
  command -v openssl >/dev/null
  IMAGE="$IMAGE-factory"
fi
if [[ $password_debug == 1 ]]; then
  [[ -z "$ssh_public_key" ]] || { echo 'Choose one SSH debug mode.' >&2; exit 64; }
  command -v openssl >/dev/null
  IMAGE="$IMAGE-password-debug"
fi
if [[ -n "$ssh_public_key" ]]; then
  command -v ssh-keygen >/dev/null
  [[ -f "$ssh_public_key" ]] || { echo 'Pass a single OpenSSH public-key file.' >&2; exit 65; }
  mapfile -t key_lines < "$ssh_public_key"
  [[ ${#key_lines[@]} == 1 ]] || { echo 'Pass exactly one public key, never a private key.' >&2; exit 65; }
  key_line=${key_lines[0]%$'\r'}
  [[ "$key_line" =~ ^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521))[[:blank:]]+[A-Za-z0-9+/]+={0,2}([[:blank:]].*)?$ ]] &&
    ssh-keygen -l -f "$ssh_public_key" >/dev/null ||
    { echo 'Invalid or unsupported OpenSSH public key.' >&2; exit 65; }
  IMAGE="$IMAGE-ssh-debug"
fi
case $mode in
  native)
    if (( EUID != 0 )) && ! command -v sudo >/dev/null; then
      echo 'Native pi-gen requires root/sudo and loop mounts; use a Linux builder or --docker.' >&2; exit 69
    fi ;;
  docker)
    command -v docker >/dev/null || { echo 'Docker is not installed.' >&2; exit 69; } ;;
esac
mkdir -p -- "$out"
out=$(cd "$out" && pwd)
if [[ $mode != prepare ]]; then
  outputs=("$IMAGE.img.xz" SHA256SUMS "$IMAGE.info" README.txt)
  for f in "${outputs[@]}"; do
    [[ ! -e "$out/$f" && ! -L "$out/$f" ]] || { echo "Output exists: $out/$f" >&2; exit 73; }
  done
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/pi-gen-halo.XXXXXX")
cd "$work"
echo "Working directory: $work"
git init -q pi-gen
cd pi-gen
git remote add origin "$PIGEN_URL"
git fetch -q --no-tags --depth=1 origin "$PIGEN_REF"
git checkout -q --detach FETCH_HEAD
[[ $(git rev-parse HEAD) == "$PIGEN_REF" ]]
# Keep both upstream kernels/firmware; just omit the development header packages.
sed -i -e '/^linux-headers-rpi-v8$/d' -e '/^linux-headers-rpi-2712$/d' stage0/02-firmware/01-packages
grep -Fxq linux-image-rpi-v8 stage0/02-firmware/01-packages
grep -Fxq linux-image-rpi-2712 stage0/02-firmware/01-packages
# An appliance needs neither the first-boot account wizard nor a static DNS stub.
touch export-image/01-user-rename/SKIP export-image/03-network/SKIP

mkdir -p stage-halo/00-endpoint/files
install -m 0755 stage2/prerun.sh stage-halo/prerun.sh
printf 'IMG_SUFFIX=""\n' > stage-halo/EXPORT_IMAGE
stage=stage-halo/00-endpoint
for f in select-usb-dac halo-image-run; do
  bash -n "$here/assets/$f"
  install -m 0755 "$here/assets/$f" "$stage/files/$f"
done
install -m 0644 "$here/assets/halo-daemon.service" "$stage/files/"
install -m 0644 "$here/assets/00-packages-nr" "$stage/"
if [[ -n "$key_line" ]]; then
  printf 'openssh-server\n' >> "$stage/00-packages-nr"
  printf '%s\n' "$key_line" > "$stage/files/debug-authorized-key"
fi
if [[ $password_debug == 1 ]]; then
  printf 'openssh-server\n' >> "$stage/00-packages-nr"
  # A fresh random 128-bit credential; only its salted hash goes into the build tree.
  debug_password=$(openssl rand -hex 16)
  (umask 077; printf '%s\n' "$debug_password" | openssl passwd -6 -stdin > "$stage/files/debug-password-hash")
fi
install -m 0755 "$here/assets/01-run.sh" "$stage/"
install -m 0644 "$here/assets/02-run-chroot.sh" "$stage/"
if [[ $factory_ssh == 1 ]]; then
  printf 'openssh-server\n' >> "$stage/00-packages-nr"
  (umask 077; printf '%s\n' "$factory_password" | openssl passwd -6 -stdin > "$stage/files/factory-password-hash")
fi
curl --fail --silent --show-error --location --connect-timeout 15 --max-time 35 --retry 2 \
  "https://audiolounge.app/halo/releases/$HALO_VERSION/halo-daemon-linux-arm64" \
  --output "$stage/files/halo-daemon"
(cd "$stage/files"; printf '%s  halo-daemon\n' "$HALO_SHA256" | sha256sum --check --strict -)

cat > config <<CONFIG
IMG_NAME='$IMAGE'
IMG_FILENAME='$IMAGE'
ARCHIVE_FILENAME='$IMAGE'
PI_GEN_RELEASE='HALO Endpoint'
RELEASE=trixie
STAGE_LIST='stage0 stage1 stage-halo'
DEPLOY_COMPRESSION=xz
COMPRESSION_LEVEL=5
TARGET_HOSTNAME=halo-endpoint
FIRST_USER_NAME=pi
FIRST_USER_PASS=''
DISABLE_FIRST_BOOT_USER_RENAME=0
ENABLE_SSH=0
ENABLE_CLOUD_INIT=0
TIMEZONE_DEFAULT=UTC
LOCALE_DEFAULT=C.UTF-8
CONTAINER_NAME='pigen-halo-${work##*.}'
CONFIG
if [[ $mode == prepare ]]; then
  echo "Prepared pinned pi-gen tree and verified HALO binary: $PWD"
  exit 0
fi
case $mode in
  native) if (( EUID == 0 )); then ./build.sh; else sudo ./build.sh; fi ;;
  docker) ./build-docker.sh ;;
esac
test -s "deploy/$IMAGE.img.xz"
xz --test "deploy/$IMAGE.img.xz"
sha256sum "deploy/$IMAGE.img.xz" | sed 's|  deploy/|  |' > "$work/SHA256SUMS"
install -m 0644 "deploy/$IMAGE.img.xz" "$out/$IMAGE.img.xz"
install -m 0644 "$work/SHA256SUMS" "$out/SHA256SUMS"
if [[ -f "deploy/$IMAGE.info" ]]; then install -m 0644 "deploy/$IMAGE.info" "$out/$IMAGE.info"; fi
(cd "$out"; sha256sum --check --strict SHA256SUMS)
write_readme() {
  cat <<'README'
HALO Endpoint for Raspberry Pi (ARM64)
Intended for Raspberry Pi 3B/3B+, 4B and 5.

1. In Raspberry Pi Imager, choose "Use custom". Select the .img.xz file and write it to a spare microSD card. This erases that card.
2. Insert the card. Connect Ethernet and one USB DAC, then power on the Pi.
3. On the same local network, open Audio Lounge and choose HALO Endpoint in the output menu.

快速开始：用 Raspberry Pi Imager 把镜像刷到备用卡（会清空卡）。
接网线和一台 USB DAC，开机后在同一局域网的 Audio Lounge 输出菜单选 HALO Endpoint。
README
  if [[ $password_debug == 1 ]]; then
    printf '\nPRIVATE DEBUG BUILD / 私用调试版（不要转发）\n'
    printf 'SSH: ssh halo-admin@PI_IP\nUsername: halo-admin\nInitial password: %s\n' "$debug_password"
    printf 'Replace PI_IP with the Raspberry Pi address shown in your router. Use on a trusted LAN only.\n'
  elif [[ $factory_ssh == 1 ]]; then
    printf '\nTROUBLESHOOTING / 故障排查（正常播放不用登录）\n'
    printf 'SSH: ssh -t halo-admin@PI_IP\nUsername: halo-admin\nFactory password: %s\n' "$factory_password"
    printf 'Replace PI_IP with the Pi address from your router. Change the factory password at the first login.\n'
    printf 'Only use this on a trusted local network. Do not forward SSH through your router. Root login is disabled.\n'
  elif [[ -n "$key_line" ]]; then
    printf '\nPRIVATE DEBUG BUILD (do not publish)\nSSH: ssh halo-debug@PI_IP\nAuthentication: your SSH key; no password.\n'
  fi
}
if [[ $password_debug == 1 || -n "$key_line" ]]; then
  (umask 077; set -o noclobber; write_readme > "$out/README.txt")
  unset debug_password
  echo "Private login instructions: $out/README.txt (do not share)"
else
  (umask 022; set -o noclobber; write_readme > "$out/README.txt")
fi
echo "Build finished: $out/$IMAGE.img.xz"
