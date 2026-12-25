#!/bin/sh
# NDK 自带的 clang 是 x86_64 二进制，在 aarch64 宿主机（手机 proot 里）跑不起来。
# 用系统 clang-18（与 NDK r27c 同版本）+ NDK 的 sysroot 与资源目录包装一个
# aarch64-linux-android24 编译器。需设 NDK 环境变量指向 NDK 根目录。
exec "${CLANG:-clang-18}" --target=aarch64-linux-android24 \
  --sysroot="${NDK:?need NDK}/toolchains/llvm/prebuilt/linux-x86_64/sysroot" \
  -resource-dir="${NDK}/toolchains/llvm/prebuilt/linux-x86_64/lib/clang/18" \
  -fuse-ld=lld -rtlib=compiler-rt "$@"
