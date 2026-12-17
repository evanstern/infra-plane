#!/bin/sh
# build-rootfs.sh: builds the base ext4 root filesystem for the Firecracker sandbox adapter
# (spec 187 D3, docs/sandbox/firecracker.md). The operator runs it, as root, on a build host; the
# app never does.
#
#   build-rootfs.sh <oci-export.tar> <out.ext4> [size-mb]
#
# <oci-export.tar> is a container filesystem export, for example
#   podman create --name base registry.example.internal/check-tools@sha256:... && podman export base -o oci-export.tar
# The image must hold: sh, base64, tr, head, mktemp, timeout, mkdir, chmod and mount (busybox is
# enough). socat is copied from this host when the image has none. The script adds the guest agent
# and an /sbin/init that mounts /proc, /sys, /dev, a tmpfs /tmp, the scratch disk (/dev/vdb) on
# /work, and starts the agent. The guest kernel needs virtio-vsock, virtio-blk and ext4 built in.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
tar_in=${1:?usage: build-rootfs.sh <oci-export.tar> <out.ext4> [size-mb]}
out=${2:?usage: build-rootfs.sh <oci-export.tar> <out.ext4> [size-mb]}
size=${3:-1024}

for tool in tar truncate mkfs.ext4; do
  command -v "$tool" >/dev/null 2>&1 || { echo "build-rootfs: $tool is required" >&2; exit 1; }
done
case $size in '' | *[!0-9]*) echo "build-rootfs: size-mb must be a number" >&2; exit 1 ;; esac

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
tar -xf "$tar_in" -C "$dir"

mkdir -p "$dir/usr/local/bin" "$dir/work" "$dir/tmp" "$dir/proc" "$dir/sys" "$dir/dev" "$dir/sbin"
install -m 0755 "$here/ip-agent.sh" "$dir/usr/local/bin/ip-agent.sh"

if [ ! -x "$dir/usr/bin/socat" ] && [ ! -x "$dir/bin/socat" ]; then
  socat_bin=$(command -v socat) || { echo "build-rootfs: socat is not on this host" >&2; exit 1; }
  install -D -m 0755 "$socat_bin" "$dir/usr/bin/socat"
  ldd "$socat_bin" | while read -r a b c _; do
    lib=
    case $a in /*) lib=$a ;; esac
    if [ "$b" = "=>" ]; then
      case ${c:-} in /*) lib=$c ;; esac
    fi
    if [ -n "$lib" ] && [ -f "$lib" ]; then install -D -m 0755 "$lib" "$dir$lib"; fi
  done
fi

cat >"$dir/sbin/init.ip" <<'INIT'
#!/bin/sh
export PATH=/usr/local/bin:/usr/local/sbin:/usr/bin:/usr/sbin:/bin:/sbin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev 2>/dev/null || true
mount -t tmpfs -o mode=1777 tmpfs /tmp
mount -t ext4 /dev/vdb /work
chmod 1777 /work
exec /usr/local/bin/ip-agent.sh serve
INIT
chmod 0755 "$dir/sbin/init.ip"
ln -sf init.ip "$dir/sbin/init"

truncate -s "${size}M" "$out"
mkfs.ext4 -q -F -d "$dir" "$out"
echo "build-rootfs: wrote $out"
