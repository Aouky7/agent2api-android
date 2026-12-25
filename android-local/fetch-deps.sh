#!/usr/bin/env bash
# 下载离线打包需要的第三方依赖：
#   · javac 编译 GatewayService / LocalGatewayPlugin / BootReceiver 所需的 jar
#     （Capacitor 桥 + androidx.core）
#   · 作为底包的官方 APK（Agent2API 3.7.5，android 客户端）
#
# 用法：./fetch-deps.sh
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/.." && pwd)
BUILD=${BUILD_DIR:-$HERE/build}
JARS=$BUILD/jars
BASE_DIR=$HERE/base
BASE_APK=$BASE_DIR/Agent2API-3.7.5.apk
BASE_SHA256=afbe3feadbebdf0c70f17a13fd819f9694d84457842d138bc55f420def476024
BASE_URL=https://github.com/aimod-cc/Agent2API/releases/download/v3.7.5/Agent2API-3.7.5.apk

mkdir -p "$JARS" "$BASE_DIR"

# AAR → 抽出 classes.jar；普通 jar 直接拷
fetch_jar() {
  local name=$1 url=$2
  local out=$JARS/$name.jar
  if [ -f "$out" ]; then
    return
  fi
  echo "下载 $name"
  local tmp
  tmp=$(mktemp)
  curl -fsSL -o "$tmp" "$url"
  case "$url" in
    *.aar)
      rm -rf "$BUILD/.aar-tmp" && mkdir -p "$BUILD/.aar-tmp"
      (cd "$BUILD/.aar-tmp" && unzip -q "$tmp" classes.jar)
      mv "$BUILD/.aar-tmp/classes.jar" "$out"
      ;;
    *)
      mv "$tmp" "$out"
      ;;
  esac
  rm -f "$tmp"
}

fetch_jar capacitor-core-8.5.3 \
  https://repo1.maven.org/maven2/com/capacitorjs/core/8.5.3/core-8.5.3.aar
fetch_jar androidx-core-1.17.0 \
  https://dl.google.com/dl/android/maven2/androidx/core/core/1.17.0/core-1.17.0.aar
fetch_jar androidx-annotation-1.9.1 \
  https://dl.google.com/dl/android/maven2/androidx/annotation/annotation/1.9.1/annotation-1.9.1.jar

if [ ! -f "$BASE_APK" ]; then
  echo "下载官方底包（Agent2API 3.7.5 APK）"
  curl -fsSL -o "$BASE_APK" "$BASE_URL"
fi
echo "$BASE_SHA256  $BASE_APK" | sha256sum -c -

echo "依赖就绪：$JARS"
ls -la "$JARS"
