set -eu
getent group audio >/dev/null || groupadd --system audio
id -u halo >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin halo
# Upstream stage1 gives root a temporary build-time password. Never ship it.
usermod --password '!' root
usermod --password '!' pi
systemctl mask ssh.service ssh.socket dropbear.service
systemctl enable systemd-networkd.service systemd-resolved.service avahi-daemon.service halo-daemon.service rpi-resize.service
# Fail the build if the packaged daemon cannot resolve its dynamic runtime dependencies.
ldd /usr/local/bin/halo-daemon > /tmp/halo-ldd.out
if grep -q 'not found' /tmp/halo-ldd.out; then
  cat /tmp/halo-ldd.out >&2
  exit 1
fi
rm -f /tmp/halo-ldd.out
# Do not ship precomputed initramfs; pi-gen creates it in the export stage.
