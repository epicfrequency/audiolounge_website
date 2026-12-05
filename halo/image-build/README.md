# HALO DietPi image preview (Pi 5 only)

This experimental image uses the official DietPi Raspberry Pi 5 ARMv8 Debian Bookworm image (2026-11-23) and the existing HALO 1.1.1 ARM64 release. See [DietPi upstream/source](https://github.com/MichaIng/DietPi) and the notices included in the base image.

## Build

Use Linux with `debugfs`, `e2fsck`, `mcopy`, `mtype`, and Python 3. Verify the official base image checksum and verify the HALO ARM64 binary against the release checksum. The preview base .img.xz SHA-256 is `253615ef8a9c929366fdb372c413f24c4baaa9140f086a1f816ff019924ef898`; the HALO ARM64 binary SHA-256 is `1822af5328d931f78751dc1d74189346d73f65893aa5291711a5f4c110ea1e3c`. Resolve `alsa-utils avahi-daemon avahi-utils dbus libasound2` and dependencies as arm64 (or architecture-all) .debs from signed Bookworm APT indexes against the input image's dpkg status, with recommends disabled. Place them in a clean packages directory. Run:

```sh
bash build-overlay.sh DietPi.img halo-daemon-linux-arm64 packages HALO-DietPi-Pi5.img
xz -k HALO-DietPi-Pi5.img
xz --test HALO-DietPi-Pi5.img.xz
sha256sum HALO-DietPi-Pi5.img.xz > SHA256SUMS
```

The image uses DHCP with Ethernet, enables no SSH, ships with locked login accounts, and configures bundled dependency packages on first boot without downloading them. HALO waits for one USB playback route and only advertises while the daemon is listening. HDMI is ignored. For multiple routes, the optional FAT boot file `halo-dac.txt` contains exactly one ALSA card ID and PCM number, e.g. `UA4,0`.

## Release gates

Do not merge the website draft until a fresh SD card on a physical Pi 5 boots without login, Mac and Air discover it on the same LAN, PCM and a supported DoP/Native DSD combination play correctly, and reboot and DAC unplug/replug recover. Check single/multiple/no-DAC cases, no default login or SSH, and license/source distribution requirements. Upload the exact tested compressed image and checksum to GitHub Releases and verify both public URLs before merging. Existing install instructions and binaries should stay available.
