#!/usr/bin/env bash
# 组装「Android 本地网关版」APK（官方 Capacitor 壳 + 自编网关二进制 + 完整网页面板）。
#
# 与 Gradle 路线互为备份：本脚本不依赖 Gradle / aapt2，直接改官方 APK 的二进制
# 清单、追加 classes2.dex 并重新签名。在没有可用的 aapt2（例如 aarch64 宿主机）
# 时照样能出包。
#
# 前置：
#   1. ./fetch-deps.sh 已跑过（android-local/build/jars 与官方底包已就位）
#   2. ./build-server.sh 已产出 target/aarch64-linux-android/release/agent2api-server
#   3. desktop-tauri/mobile 已 npm install，且 android/ 目录可写
#   4. 有可用的 Android SDK（android.jar、d8）、JDK 21、zipalign、apksigner
#   5. 签名 keystore：环境变量 KEYSTORE / KS_PASS / KEY_ALIAS / KEY_PASS，
#      或 desktop-tauri/mobile/android/keystore.properties（见其 .example）
#
# 用法：./build-apk.sh [输出 APK 路径]
#       RELEASE_TAG=v3.7.5-android.2 ./build-apk.sh
#       （带 RELEASE_TAG 时 versionCode = (major*10000+minor*100+patch)*1000+构建号、
#          versionName = tag 去掉 v；App 的自有更新通道按这个 versionCode 判断新旧）
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/.." && pwd)
MOBILE=${MOBILE_DIR:-$REPO/desktop-tauri/mobile}
ANDROID=$MOBILE/android
MAIN=$ANDROID/app/src/main
BUILD=${BUILD_DIR:-$HERE/build}
JARS=$BUILD/jars
JAVA=${JAVA_HOME:+$JAVA_HOME/bin/}javac
SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
ANDROID_JAR=${ANDROID_JAR:-${SDK:+$SDK/platforms/android-36/android.jar}}
D8=${D8:-${SDK:+$SDK/build-tools/36.0.0/d8}}
SERVER_BIN=${SERVER_BIN:-$REPO/target/aarch64-linux-android/release/agent2api-server}
# 输出文件名带版本号：有 RELEASE_TAG 时用 tag（去掉 v），否则回退到底包版本 3.7.5
APK_VERSION=${RELEASE_TAG:+${RELEASE_TAG#v}}
APK_VERSION=${APK_VERSION:-3.7.5}
OUT=${1:-$BUILD/Agent2API-LocalGateway-$APK_VERSION-arm64.apk}

for need in "$JAVA" python3 zipalign apksigner; do
  command -v "$need" >/dev/null 2>&1 || { echo "缺少命令: $need" >&2; exit 1; }
done
[ -n "$ANDROID_JAR" ] && [ -f "$ANDROID_JAR" ] || { echo "找不到 android.jar（设 ANDROID_JAR 或 ANDROID_HOME）" >&2; exit 1; }
[ -n "$D8" ] && [ -x "$D8" ] || { echo "找不到 d8（设 D8 或 ANDROID_HOME）" >&2; exit 1; }
[ -d "$JARS" ] && ls "$JARS"/*.jar >/dev/null 2>&1 || { echo "缺少 javac 依赖，先跑 ./fetch-deps.sh" >&2; exit 1; }
[ -f "$SERVER_BIN" ] || { echo "缺少网关二进制 $SERVER_BIN，先跑 ./build-server.sh" >&2; exit 1; }
mkdir -p "$BUILD"

echo "== 1/6 构建移动端网页界面（npm run build:native）"
# 将 RELEASE_TAG 版本注入 Web 层 __APP_VERSION__，避免「关于」显示 package.json 的上游版本号
(cd "$MOBILE" && APP_VERSION_OVERRIDE="${APK_VERSION:-}" npm run build:native)
echo "== 2/6 同步 Capacitor 工程（npx cap sync android）"
(cd "$MOBILE" && npx cap sync android)

echo "== 3/6 放入完整管理面板与网关二进制"
rm -rf "$MAIN/assets/ui"
mkdir -p "$MAIN/assets/ui" "$MAIN/jniLibs/arm64-v8a"
cp -a "$REPO/desktop-tauri/ui/." "$MAIN/assets/ui/"
cp -f "$SERVER_BIN" "$MAIN/jniLibs/arm64-v8a/libagent2api-server.so"
chmod 755 "$MAIN/jniLibs/arm64-v8a/libagent2api-server.so"
# Bun 运行时（可选）：由工作流下载官方 Android aarch64 版后经 BUN_BIN 传入。
# 它必须放在 nativeLibraryDir 才能被 exec；应用数据目录在 Android 10+ 不允许执行文件。
rm -f "$MAIN/jniLibs/arm64-v8a/libbun.so"
BUN_ARGS=()
if [ -n "${BUN_BIN:-}" ] && [ -f "$BUN_BIN" ]; then
  cp -f "$BUN_BIN" "$MAIN/jniLibs/arm64-v8a/libbun.so"
  chmod 755 "$MAIN/jniLibs/arm64-v8a/libbun.so"
  BUN_ARGS=(--bun "$MAIN/jniLibs/arm64-v8a/libbun.so")
else
  echo "提示：未设置 BUN_BIN，APK 不含 Bun 运行时" >&2
fi

echo "== 4/6 编译新增 Java 类 → classes2.dex"
rm -rf "$BUILD/classes" "$BUILD/dex"
mkdir -p "$BUILD/classes" "$BUILD/dex" "$BUILD/stub"
JAVA_SRC=$MAIN/java/com/agent2api/mobile
# 官方 MainActivity 在官方 dex 里，手工路线不改它；编译期用占位类顶替
"$JAVA" -nowarn -d "$BUILD/stub" -cp "$ANDROID_JAR" \
  "$HERE/tools/stub/com/agent2api/mobile/MainActivity.java"
CP="$BUILD/stub:$ANDROID_JAR:$(ls "$JARS"/*.jar | tr '\n' ':')"
"$JAVA" -nowarn -d "$BUILD/classes" -cp "$CP" \
  "$JAVA_SRC/GatewayService.java" "$JAVA_SRC/LocalGatewayPlugin.java" "$JAVA_SRC/BootReceiver.java" \
  "$JAVA_SRC/LocalApkUpdaterPlugin.java" "$JAVA_SRC/LocalReleaseConnection.java" \
  "$JAVA_SRC/FloatingBall.java" "$JAVA_SRC/KeepAlivePlugin.java" "$JAVA_SRC/KeepAliveReceiver.java" \
  "$JAVA_SRC/BackupFilePlugin.java"
"$D8" --release --min-api 24 --lib "$ANDROID_JAR" --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class')

echo "== 5/6 汇编 APK"
python3 "$HERE/tools/build_apk.py" \
  --base-apk "${BASE_APK:-$HERE/base/Agent2API-3.7.5.apk}" \
  --mobile "$MOBILE" \
  --dex "$BUILD/dex/classes.dex" \
  --jni "$MAIN/jniLibs/arm64-v8a/libagent2api-server.so" \
  ${BUN_ARGS[@]+"${BUN_ARGS[@]}"} \
  --out "$BUILD/unsigned.apk"

echo "== 6/6 对齐并签名"
zipalign -p -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"

PROPS=$ANDROID/keystore.properties
KEYSTORE=${KEYSTORE:-}
KS_PASS=${KS_PASS:-}
KEY_ALIAS=${KEY_ALIAS:-}
KEY_PASS=${KEY_PASS:-}
if [ -f "$PROPS" ]; then
  [ -z "$KEYSTORE" ] && KEYSTORE=$ANDROID/$(sed -n 's/^storeFile=//p' "$PROPS" | head -1)
  [ -z "$KS_PASS" ] && KS_PASS=$(sed -n 's/^storePassword=//p' "$PROPS" | head -1)
  [ -z "$KEY_ALIAS" ] && KEY_ALIAS=$(sed -n 's/^keyAlias=//p' "$PROPS" | head -1)
  [ -z "$KEY_PASS" ] && KEY_PASS=$(sed -n 's/^keyPassword=//p' "$PROPS" | head -1)
fi
[ -f "${KEYSTORE:-}" ] || { echo "缺少签名密钥（KEYSTORE 或 $PROPS）" >&2; exit 1; }

apksigner sign \
  --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KEY_PASS" \
  --min-sdk-version 24 \
  --out "$OUT" "$BUILD/aligned.apk"
apksigner verify --verbose "$OUT" | head -6
ls -lh "$OUT"
