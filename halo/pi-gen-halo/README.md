# pi-gen-halo

Builds one 64-bit, Ethernet-first HALO Endpoint image intended for Raspberry Pi 3B/3B+, 4B and 5. Uses the Raspberry Pi project's pinned [pi-gen arm64 source](https://github.com/RPi-Distro/pi-gen/tree/ac7da68984dee90bee0e581a3dd2af067ec824bd), both official kernel packages, and Trixie. Adds the existing HALO ARM64 binary, verifies its SHA-256, and stages ALSA, Avahi and the USB selection service. No desktop, compiler, kernel headers, Wi-Fi setup, or SSH. This is separate from the existing DietPi preview and public HALO installer.

## Build

Use a Debian-family Linux build machine or VM with working privileged loop mounts. Install the native packages in the upstream [dependency list](https://github.com/RPi-Distro/pi-gen/blob/ac7da68984dee90bee0e581a3dd2af067ec824bd/depends); for x86-64, also ensure ARM64 emulation works inside an empty chroot as described upstream. Prefer native ARM64 for the first build. Run from this directory:

```sh
bash pi-gen-halo.sh --output-dir ./dist
```

Alternatively, on Linux with a local Docker daemon that supports privileged containers, pass `--docker`. The script does not write to any physical storage or publish files. Output: `HALO-Pi-ARM64-1.1.1.img.xz`, `SHA256SUMS`, a quick-start `README.txt`, and the package inventory `.info`. Output files cannot already exist. The printed scratch directory is kept for logs. The pi-gen revision and HALO binary are pinned; APT package revisions follow upstream mirrors.

No-root preparation test:

```sh
bash pi-gen-halo.sh --prepare-only
bash test-stage.sh /tmp/pi-gen-halo.XXXXXX/pi-gen  # substitute printed path
```

## Use and release gates

Flash the same verified image to a spare SD card, attach Ethernet and one USB DAC, and power on. A single USB DAC is selected automatically; HDMI and capture-only devices are ignored. The App lists the endpoint after the daemon starts listening. If there are multiple USB playback routes, either leave one connected or put an ALSA card ID and PCM number (example: `UA4,0`) on one line in `halo-dac.txt` on the boot partition. No display or login should be needed.

Before marketing compatibility or publishing, perform the full native build and measure the compressed output, then boot that exact image on Pi 3, Pi 4 and Pi 5. Verify wired DHCP, mDNS, no default login or SSH, PCM and compatible DoP/Native DSD, and DAC late connect/reconnect. Verify Pi 3 high-rate playback separately before promising it. Verify applicable package distribution notices and release asset checksums.

## Optional SSH debug image

The standard image has SSH disabled. To make a private test image, pass an OpenSSH public key (.pub), never a private key:

```sh
bash pi-gen-halo.sh --ssh-public-key ~/.ssh/id_ed25519.pub --output-dir ./debug-dist
```

This produces a distinct `-ssh-debug.img.xz`. Connect over the local network as `halo-debug` using the Pi's address from your router. Password and root authentication are disabled; the account can read the system journal without root. Host keys are generated on the Pi, not shared across images. Use `journalctl -u halo-daemon -b --no-pager` and `aplay -l` for diagnostics. Do not publish an image with a developer's public key installed.

## Optional password debug image

For a private bench test without SSH keys, the Linux builder needs `openssl`. Run:

```sh
bash pi-gen-halo.sh --ssh-password-debug --output-dir ./password-debug-dist
```

This enables SSH and generates a new random password for the `halo-admin` account on every build. After a successful build, the password is in the owner-only `README.txt` alongside the SSH command. It is not printed or included in the image as plaintext. Flash the `-password-debug.img.xz`, connect it to a trusted LAN, and log in with `ssh halo-admin@PI_IP`. Root login is disabled. Do not share the image or its credentials; use the documented factory recovery configuration instead for public distribution. For a second device, build a new image so it has a different initial password. This option is mutually exclusive with `--ssh-public-key`.

## Build from a Mac

Install [Lima](https://lima-vm.io/docs/installation/) once (2.x): `brew install lima`.
From this directory, run:

```sh
bash build-on-mac.sh
```

This creates or reuses a dedicated Debian VM and returns the image, SHA-256
checksum and owner-only `README.txt` under `halo-mac-dist/debug.*`. The
private test image has SSH enabled with user `halo-admin` and a fresh random
initial password written in that README. The Mac home directory is not mounted
into the VM. Do not upload or publish this folder.

Run `bash build-on-mac.sh --release` for the factory recovery SSH configuration.
Use `--no-ssh` for a build that does not allow any login. Output folders are separate.
Use `limactl stop halo-image-builder` when you no longer need the VM.
The first run downloads the Linux guest and build packages; flashing the
resulting image does not require Lima.


## Factory recovery SSH image

```sh
bash pi-gen-halo.sh --factory-ssh --output-dir ./dist
```

The normal playback setup does not use SSH. For troubleshooting, the single
Pi 3/4/5 factory image enables password SSH from private or link-local source
addresses only. Its README gives the `halo-admin` factory login and the
interactive SSH command; the first login requires changing the password.
Root login, SSH forwarding and sudo are not provided. Use only on a trusted
local network and do not forward the port. This is an alternative to the earlier
SSH-disabled preview, not a second public download. Before publishing,
validate the actual first SSH login/password change and headless playback.
