#!/bin/bash
# No sudo: exercise the staged payload against a temporary root and fake ALSA devices.
set -euo pipefail
[[ $# == 1 ]] || { echo 'Usage: bash test-stage.sh PREPARED_PI_GEN_DIR' >&2; exit 64; }
cd "$1/stage-halo/00-endpoint"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/root"
ROOTFS_DIR="$tmp/root" ./01-run.sh
cmp files/halo-daemon "$tmp/root/usr/local/bin/halo-daemon"
test -x "$tmp/root/usr/local/bin/halo-daemon"
test -x "$tmp/root/usr/local/lib/halo-image/halo-image-run"
grep -qx 'Requires=avahi-daemon.service' "$tmp/root/etc/systemd/system/halo-daemon.service"
grep -qx DHCP=yes "$tmp/root/etc/systemd/network/20-halo-wired.network"
test "$(readlink "$tmp/root/etc/resolv.conf")" = /run/systemd/resolve/stub-resolv.conf

if [[ -f files/debug-authorized-key ]]; then
  grep -qx openssh-server 00-packages-nr
  cmp files/debug-authorized-key "$tmp/root/usr/local/share/halo-image/debug-authorized-key"
  config="$tmp/root/etc/ssh/sshd_config.d/00-halo-debug.conf"
  grep -qx 'AllowUsers halo-debug' "$config"
  grep -qx 'AuthenticationMethods publickey' "$config"
  grep -qx 'PermitRootLogin no' "$config"
  grep -qx 'PasswordAuthentication no' "$config"
  grep -qx 'Requires=halo-ssh-hostkeys.service' "$tmp/root/etc/systemd/system/ssh.service.d/10-halo-hostkeys.conf"
elif [[ -f files/factory-password-hash ]]; then
  grep -qx openssh-server 00-packages-nr
  hash="$tmp/root/usr/local/share/halo-image/factory-password-hash"
  cmp files/factory-password-hash "$hash"
  test "$(stat -c '%a' "$hash")" = 600
  config="$tmp/root/etc/ssh/sshd_config.d/00-halo-debug.conf"
  grep -q '^AllowUsers halo-admin@10.0.0.0/8 ' "$config"
  ! grep -qx 'AllowUsers halo-admin' "$config"
  grep -qx 'AuthenticationMethods password' "$config"
  grep -qx 'PermitRootLogin no' "$config"
  grep -qx 'Requires=halo-ssh-hostkeys.service' "$tmp/root/etc/systemd/system/ssh.service.d/10-halo-hostkeys.conf"
elif [[ -f files/debug-password-hash ]]; then
  grep -qx openssh-server 00-packages-nr
  hash="$tmp/root/usr/local/share/halo-image/debug-password-hash"
  cmp files/debug-password-hash "$hash"
  test "$(stat -c '%a' "$hash")" = 600
  grep -q '^\$6\$' "$hash"
  config="$tmp/root/etc/ssh/sshd_config.d/00-halo-debug.conf"
  grep -qx 'AllowUsers halo-admin' "$config"
  grep -qx 'AuthenticationMethods password' "$config"
  grep -qx 'PermitRootLogin no' "$config"
  grep -qx 'PubkeyAuthentication no' "$config"
  grep -qx 'PasswordAuthentication yes' "$config"
  grep -qx 'Requires=halo-ssh-hostkeys.service' "$tmp/root/etc/systemd/system/ssh.service.d/10-halo-hostkeys.conf"
else
  ! grep -qx openssh-server 00-packages-nr
  test ! -e "$tmp/root/etc/ssh/sshd_config.d/00-halo-debug.conf"
fi

asound="$tmp/asound"; pin="$tmp/pin"; pick="$tmp/root/usr/local/lib/halo-image/select-usb-dac"
mkdir -p "$asound/card0/pcm0p" "$asound/card1/pcm0c"
echo HDMI > "$asound/card0/id"
echo Recorder > "$asound/card1/id"
touch "$asound/card1/usbid"
expect_rc() { local rc=0; "$pick" "$asound" "$pin" >/dev/null || rc=$?; [[ $rc == "$1" ]]; }
expect_rc 2
mkdir -p "$asound/card2/pcm0p"; echo UA4 > "$asound/card2/id"; touch "$asound/card2/usbid"
test "$("$pick" "$asound" "$pin")" = hw:UA4,0
mkdir -p "$asound/card3/pcm0p"; echo DAC > "$asound/card3/id"; touch "$asound/card3/usbid"
expect_rc 3
printf 'DAC,0\r\n' > "$pin"
test "$("$pick" "$asound" "$pin")" = hw:DAC,0
rm -rf "$asound/card3"
expect_rc 2
echo default > "$pin"; expect_rc 4
echo 'PASS: overlay, wired DHCP, and USB DAC selection (absent, capture-only, single, multiple, pinned, unplugged, invalid).'
