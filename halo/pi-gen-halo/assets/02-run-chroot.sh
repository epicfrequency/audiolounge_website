set -eu
getent group audio >/dev/null || groupadd --system audio
id -u halo >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin halo
# Upstream stage1 gives root a temporary build-time password. Never ship it.
usermod --password '!' root
usermod --password '!' pi
debug_key=/usr/local/share/halo-image/debug-authorized-key
if [ -f "$debug_key" ]; then
  useradd --create-home --user-group --shell /bin/bash --password '!' halo-debug
  usermod -aG systemd-journal,audio halo-debug
  install -d -m 0700 -o halo-debug -g halo-debug /home/halo-debug/.ssh
  install -m 0600 -o halo-debug -g halo-debug "$debug_key" /home/halo-debug/.ssh/authorized_keys
  rm -f "$debug_key"
  # Configuration sanity check before discarding the builder's host keys.
  mkdir -p /run/sshd
  ssh-keygen -A
  /usr/sbin/sshd -t
  rm -f /etc/ssh/ssh_host_*_key /etc/ssh/ssh_host_*_key.pub
  systemctl mask ssh.socket dropbear.service
  systemctl enable ssh.service
else
  systemctl mask ssh.service ssh.socket dropbear.service
fi
systemctl enable systemd-networkd.service systemd-resolved.service avahi-daemon.service halo-daemon.service rpi-resize.service
# Fail the build if the packaged daemon cannot resolve its dynamic runtime dependencies.
ldd /usr/local/bin/halo-daemon > /tmp/halo-ldd.out
if grep -q 'not found' /tmp/halo-ldd.out; then
  cat /tmp/halo-ldd.out >&2
  exit 1
fi
rm -f /tmp/halo-ldd.out
# Do not ship precomputed initramfs; pi-gen creates it in the export stage.
