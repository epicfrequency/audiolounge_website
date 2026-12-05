#!/bin/bash
# Usage, from an empty build workspace:
# build-overlay.sh BASE.img HALO-ARM64 packages/ OUTPUT.img
set -euo pipefail
[[ $# == 4 ]] || exit 64
here=$(cd "$(dirname "$0")" && pwd)
base=$(realpath "$1"); bin=$(realpath "$2"); packages=$(realpath "$3"); output=$(realpath -m "$4")
[[ "$output" != "$base" && ! -e "$output" ]] || exit 65
for t in debugfs e2fsck mcopy mtype python3; do command -v "$t" >/dev/null; done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
# This builder supports only the verified Pi 5 Bookworm MBR image layout.
read -r fat root blocks < <(python3 - "$base" <<'PY'
import struct,sys
with open(sys.argv[1],'rb') as f: b=f.read(512)
p,q=b[446:462],b[462:478]
assert b[510:512]==b'\x55\xaa' and p[4]==0x0c and q[4]==0x83 and b[478:510]==bytes(32)
a,n=struct.unpack_from('<II',p,8)
r,m=struct.unpack_from('<II',q,8)
assert a+n==r and a>0 and m>0
print(a,r,m)
PY
)
cp --reflink=auto "$base" "$output"
spec="$output@@$((fat * 512))"
dd if="$base" of=root.ext4 bs=512 skip="$root" count="$blocks" conv=sparse status=none
mtype -i "$spec" ::dietpi.txt > boot-dietpi.txt
debugfs -R 'cat /boot/dietpi.txt' root.ext4 > root-dietpi.txt
debugfs -R 'cat /etc/shadow' root.ext4 > stock-shadow
python3 - <<'PY'
from pathlib import Path
import re
settings={'AUTO_SETUP_GLOBAL_PASSWORD':'','AUTO_SETUP_NET_HOSTNAME':'halo-endpoint','AUTO_SETUP_SSH_SERVER_INDEX':'0','SOFTWARE_DISABLE_SSH_PASSWORD_LOGINS':'1','AUTO_SETUP_AUTOMATED':'0'}
for f in ('boot-dietpi.txt','root-dietpi.txt'):
 p=Path(f); s=p.read_text()
 for k,v in settings.items():
  s,n=re.subn(rf'^{k}=.*$',f'{k}={v}',s,flags=re.M)
  assert n==1,k
 p.write_text(s)
p=Path('stock-shadow')
data,n=re.subn(r'^(root|dietpi):[^:]*:',r'\1:!:',p.read_text(),flags=re.M)
assert n==2
Path('new-shadow').write_text(data)
PY
mcopy -o -i "$spec" boot-dietpi.txt ::dietpi.txt
: > halo-dac.txt
mcopy -o -i "$spec" halo-dac.txt ::halo-dac.txt
(
 cd "$packages"
 sha256sum ./*.deb | sed 's|  \./|  |' > "$tmp/deb-sums"
)
{
  echo 'mkdir /usr/local/lib/halo-image'
  echo 'mkdir /usr/local/lib/halo-image/packages'
  put() {
    printf 'write "%s" %s\nsif %s mode %s\n' "$1" "$2" "$2" "$3"
  }
  put "$bin" /usr/local/bin/halo-daemon 0100755
  for f in select-usb-dac halo-image-run halo-image-provision; do put "$here/$f" "/usr/local/lib/halo-image/$f" 0100755; done
  for f in halo-daemon.service halo-image-setup.service; do put "$here/$f" "/etc/systemd/system/$f" 0100644; done
  for f in "$packages"/*.deb; do put "$f" "/usr/local/lib/halo-image/packages/${f##*/}" 0100644; done
  put "$tmp/deb-sums" /usr/local/lib/halo-image/packages/SHA256SUMS 0100644
  echo 'rm /etc/shadow'
  put "$tmp/new-shadow" /etc/shadow 0100640
  echo 'sif /etc/shadow gid 42'
  echo 'rm /boot/dietpi.txt'
  put "$tmp/root-dietpi.txt" /boot/dietpi.txt 0100644
  echo 'symlink /etc/systemd/system/dropbear.service /dev/null'
  echo 'symlink /etc/systemd/system/ssh.service /dev/null'
  echo 'symlink /etc/systemd/system/ssh.socket /dev/null'
  echo 'symlink /etc/systemd/system/multi-user.target.wants/halo-daemon.service /etc/systemd/system/halo-daemon.service'
} > commands
debugfs -w -f commands root.ext4 > debugfs.log 2>&1
! grep -Ei 'not found|already exists|could not|failed|invalid|no space' debugfs.log
e2fsck -fn root.ext4
# Verify the important files before writing the patched filesystem back.
debugfs -R 'stat /usr/local/bin/halo-daemon' root.ext4 2>/dev/null | grep -q 'Mode:  0755'
debugfs -R 'stat /etc/systemd/system/dropbear.service' root.ext4 2>/dev/null | grep -q '/dev/null'
debugfs -R 'cat /etc/shadow' root.ext4 2>/dev/null | awk -F: '$1=="root" || $1=="dietpi" {if ($2!="!") exit 1; n++} END {if (n!=2) exit 1}'
debugfs -R 'cat /usr/local/lib/halo-image/packages/SHA256SUMS' root.ext4 2>/dev/null | cmp - deb-sums
dd if=root.ext4 of="$output" bs=512 seek="$root" conv=notrunc status=none
