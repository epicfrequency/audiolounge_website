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

ssh_user=
ssh_allowed=
if [[ -f files/debug-authorized-key ]]; then
  install -D -m 0644 files/debug-authorized-key "$ROOTFS_DIR/usr/local/share/halo-image/debug-authorized-key"
  ssh_user=halo-debug
  ssh_password=no
  ssh_pubkey=yes
  ssh_method=publickey
elif [[ -f files/debug-password-hash ]]; then
  install -D -m 0600 files/debug-password-hash "$ROOTFS_DIR/usr/local/share/halo-image/debug-password-hash"
  ssh_user=halo-admin
  ssh_password=yes
  ssh_pubkey=no
  ssh_method=password
fi
if [[ -f files/factory-password-hash ]]; then
  install -D -m 0600 files/factory-password-hash "$ROOTFS_DIR/usr/local/share/halo-image/factory-password-hash"
  ssh_user=halo-admin
  ssh_password=yes
  ssh_pubkey=no
  ssh_method=password
  ssh_allowed='halo-admin@10.0.0.0/8 halo-admin@172.16.0.0/12 halo-admin@192.168.0.0/16 halo-admin@169.254.0.0/16 halo-admin@fc00::/7 halo-admin@fe80::/10'
fi
if [[ -n "$ssh_user" ]]; then
  install -d "$ROOTFS_DIR/etc/ssh/sshd_config.d" "$ROOTFS_DIR/etc/systemd/system/ssh.service.d"
  cat > "$ROOTFS_DIR/etc/ssh/sshd_config.d/00-halo-debug.conf" <<SSH
PermitRootLogin no
PasswordAuthentication $ssh_password
KbdInteractiveAuthentication no
PermitEmptyPasswords no
PubkeyAuthentication $ssh_pubkey
AuthenticationMethods $ssh_method
UsePAM yes
AllowUsers ${ssh_allowed:-$ssh_user}
MaxAuthTries 3
LoginGraceTime 20
DisableForwarding yes
X11Forwarding no
SSH
  cat > "$ROOTFS_DIR/etc/systemd/system/halo-ssh-hostkeys.service" <<'UNIT'
[Unit]
Description=Generate per-device SSH host keys
Before=ssh.service

[Service]
Type=oneshot
ExecStart=/usr/bin/ssh-keygen -A
RemainAfterExit=yes
UNIT
  cat > "$ROOTFS_DIR/etc/systemd/system/ssh.service.d/10-halo-hostkeys.conf" <<'DROPIN'
[Unit]
Requires=halo-ssh-hostkeys.service
After=halo-ssh-hostkeys.service
DROPIN
fi
