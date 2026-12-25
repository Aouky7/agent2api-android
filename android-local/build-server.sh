#!/usr/bin/env bash
# 交叉编译 Android（aarch64）版网关服务端 agent2api-server。
#
# 需要：
#   · Rust（rustup target add aarch64-linux-android）
#   · Android NDK r27c（ANDROID_NDK_HOME，或 $ANDROID_HOME/ndk/27.*）
#   · NDK 的 aarch64-linux-android24-clang 作链接器。NDK 自带的 clang 是
#     x86_64 二进制，只适合 x86_64 宿主机；在 aarch64 宿主机（如在手机上
#     proot 里编译）直接跑不了，脚本会自动改用系统 clang + NDK sysroot 包装
#     （tools/shim/ndk-clang-wrapper.sh）。
#   · proot / 受限容器里 Rust 写 rmeta 时走 statx(2) 可能返回 ENOSYS 导致
#     panic：设 USE_STATX_SHIM=1 用 tools/shim/statx.c 的 LD_PRELOAD 垫片绕过。
#
# 产物：target/aarch64-linux-android/release/agent2api-server
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/.." && pwd)
BUILD=${BUILD_DIR:-$HERE/build}
TARGET=${RUST_TARGET:-aarch64-linux-android}

NDK=${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}
if [ -z "$NDK" ] || [ ! -d "$NDK" ]; then
  SHASUMS=$(ls -d "$ANDROID_HOME"/ndk/27.* 2>/dev/null | sort -V | tail -1 || true)
  NDK=${SHASUMS:-}
fi
[ -n "$NDK" ] && [ -d "$NDK" ] || { echo "找不到 Android NDK（设 ANDROID_NDK_HOME）" >&2; exit 1; }

HOST_TAG=linux-x86_64
CLANG=${ANDROID_CLANG:-}
if [ -z "$CLANG" ]; then
  NDK_CLANG=$NDK/toolchains/llvm/prebuilt/$HOST_TAG/bin/aarch64-linux-android24-clang
  if [ -x "$NDK_CLANG" ] && "$NDK_CLANG" --version >/dev/null 2>&1; then
    CLANG=$NDK_CLANG
  else
    # NDK 预编译 clang 在本机跑不了：用系统 clang-18 + NDK sysroot 包装
    WRAP=$BUILD/ndk-clang-wrapper.sh
    mkdir -p "$BUILD"
    cp -f "$HERE/tools/shim/ndk-clang-wrapper.sh" "$WRAP"
    chmod +x "$WRAP"
    CLANG=$WRAP
    export NDK
  fi
fi

CARGO_BIN=${CARGO:-cargo}
export CC_aarch64_linux_android=$CLANG
export CXX_aarch64_linux_android=${CLANG}++
export AR_aarch64_linux_android=${AR_BIN:-llvm-ar}
export CC_aarch64-linux-android=$CC_aarch64_linux_android
export CXX_aarch64-linux-android=$CXX_aarch64_linux_android
export AR_aarch64-linux-android=$AR_aarch64_linux_android
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=$CLANG
export CARGO_NET_GIT_FETCH_WITH_CLI=${CARGO_NET_GIT_FETCH_WITH_CLI:-true}
export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-3}

if [ "${USE_STATX_SHIM:-0}" = "1" ]; then
  mkdir -p "$BUILD"
  SYSLIB=$NDK/toolchains/llvm/prebuilt/$HOST_TAG/sysroot
  clang-18 --target=aarch64-linux-android24 --sysroot="$SYSLIB" \
    -shared -fPIC -O2 -o "$BUILD/statx-shim.so" "$HERE/tools/shim/statx.c"
  export LD_PRELOAD="$BUILD/statx-shim.so${LD_PRELOAD:+:$LD_PRELOAD}"
fi

cd "$REPO/desktop-tauri/src-tauri"
"$CARGO_BIN" build --release --target "$TARGET" -p agent2api-server

SERVER=$REPO/target/$TARGET/release/agent2api-server
ls -lh "$SERVER"
echo "完成：$SERVER"
