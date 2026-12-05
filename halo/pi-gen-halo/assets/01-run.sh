#!/bin/bash
set -euo pipefail
: "${ROOTFS_DIR:?pi-gen must supply ROOTFS_DIR}"
install -D -m 0755 files/halo-daemon "$ROOTFS_DIR/usr/local/bin/halo-daemon"
for f in select-usb-dac halo-image-run; do
  install -D -m 0755 "files/$f" "$ROOTFS_DIR/usr/local/lib/halo-image/$f"
done
install -D -m 0644 files/halo-daemon.service "$ROOTFS_DIR/etc/systemd/system/halo-daemon.service"

install -D -m 0644 /dev/null "$ROOTFS_DIR/boot/firmware/halo-dac.txt"
install -d "$ROOTFS_DIR/etc/systemd/network"
cat > "$ROOTFS_DIR/etc/systemd/network/20-halo-wired.network" <<'NETWORK'
[Match]
Name=eth* en*
Type=ether

[Network]
DHCP=yes
IPv6AcceptRA=yes
NETWORK

# No password-based or remote login in the image.
ln -sfn /run/systemd/resolve/stub-resolv.conf "$ROOTFS_DIR/etc/resolv.conf"
