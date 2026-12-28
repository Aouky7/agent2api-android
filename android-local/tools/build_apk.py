#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""组装 Android 本地网关版 APK：官方壳 + 自编网关二进制 + 完整管理面板。

不依赖 Gradle / aapt2（本机是 aarch64，官方 SDK 的 aapt2 是 x86_64，跑不起来）：

  1. 以官方 APK 为底包（dex / 资源 / 清单原样带过去）
  2. AndroidManifest.xml 用 axml.py + patch_manifest.py 直接改二进制清单：
       插入 GatewayService（specialUse 前台服务）、BootReceiver、KeepAliveReceiver
       与保活/悬浮窗相关权限，把 extractNativeLibs 改为 true，
       把 package 改成 com.agent2api.local
  3. 新 Java 类（GatewayService / LocalGatewayPlugin / BootReceiver / FloatingBall /
     KeepAlivePlugin / KeepAliveReceiver 等）编进 classes2.dex（由 build-apk.sh 生成）
  4. 替换 assets/public（手机端界面）与插件表，加入 assets/ui（完整网页面板）、
     lib/arm64-v8a/libagent2api-server.so
"""
import argparse
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import axml
import patch_manifest

PLUGINS_JSON = '''[
\t{
\t\t"pkg": "@capacitor/app",
\t\t"classpath": "com.capacitorjs.plugins.app.AppPlugin"
\t},
\t{
\t\t"pkg": "@capacitor/keyboard",
\t\t"classpath": "com.capacitorjs.plugins.keyboard.KeyboardPlugin"
\t},
\t{
\t\t"pkg": "local-gateway",
\t\t"classpath": "com.agent2api.mobile.LocalGatewayPlugin"
\t},
\t{
\t\t"pkg": "local-apk-updater",
\t\t"classpath": "com.agent2api.mobile.LocalApkUpdaterPlugin"
\t},
\t{
\t\t"pkg": "keep-alive",
\t\t"classpath": "com.agent2api.mobile.KeepAlivePlugin"
\t},
\t{
\t\t"pkg": "backup-file",
\t\t"classpath": "com.agent2api.mobile.BackupFilePlugin"
\t}
]
'''

SKIP_PREFIXES = (
    'assets/public/',
    'assets/ui/',
    'META-INF/',
    'lib/',
)
SKIP_EXACT = {
    'AndroidManifest.xml',
    'assets/capacitor.plugins.json',
    'classes2.dex',
}

OLD_ID = 'com.agent2api.mobile'
NEW_ID = 'com.agent2api.local'
NEW_LABEL = 'Agent2API 本地网关'
DEFAULT_VERSION_CODE = 307050  # 未指定 RELEASE_TAG 时的兜底：3.7.5 的 base*10


def parse_release_tag(tag):
    """v3.7.5-android.2 → (307052, '3.7.5-android.2')。

    版本号算法要与移动端 src/core/updater.ts 的 releaseTagToCode 保持一致：
    (major*10000 + minor*100 + patch)*10 + android 构建号。
    乘 10 是给每个上游版本留构建位，避免 3.7.5-android.2 与 3.7.6-android.1
    撞成同一个 versionCode。
    """
    m = re.match(r'^v?(\d+)\.(\d+)\.(\d+)(?:-android\.(\d+))?$', tag.strip(), re.I)
    if not m:
        raise SystemExit('RELEASE_TAG 格式不正确（应形如 v3.7.5-android.2）: %r' % tag)
    base = int(m.group(1)) * 10000 + int(m.group(2)) * 100 + int(m.group(3))
    build = int(m.group(4)) if m.group(4) else 0
    return base * 10 + build, tag.strip().lstrip('vV')


def add_tree(zf, base, arc_prefix):
    n = 0
    for dirpath, _, files in os.walk(base):
        for f in files:
            full = os.path.join(dirpath, f)
            rel = os.path.relpath(full, base).replace(os.sep, '/')
            zf.write(full, arc_prefix + '/' + rel)
            n += 1
    return n


def rewrite_package(root, version_code=DEFAULT_VERSION_CODE, version_name=None):
    """改成独立 applicationId，和官方壳（com.agent2api.mobile）并存。

    类名仍是 com.agent2api.mobile.*（dex 里就是这些类），但 applicationId
    以及 authorities / 动态广播权限必须换成自己的，否则与官方包冲突装不上。
    """
    rename_exact = {
        OLD_ID + '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION':
            NEW_ID + '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
        OLD_ID + '.fileprovider': NEW_ID + '.fileprovider',
        OLD_ID + '.androidx-startup': NEW_ID + '.androidx-startup',
    }

    def walk(node):
        if node.kind == 'start':
            for a in node.attrs:
                if node.name == 'manifest' and a.ns and a.name == 'versionCode':
                    a.data = version_code
                    continue
                if node.name == 'manifest' and a.ns and a.name == 'versionName':
                    a.dtype = 3
                    a.data = a.raw = version_name
                    continue
                if a.ns and a.name == 'label' and node.name in ('application', 'activity'):
                    # 应用名改成字面量：资源表里的 app_name 属于共享资源，改不了
                    a.dtype = 3
                    a.data = a.raw = NEW_LABEL
                    continue
                if a.dtype != 3 or not isinstance(a.data, str):
                    continue
                if a.name == 'package' and a.ns is None and a.data == OLD_ID:
                    a.data = a.raw = NEW_ID
                elif a.data in rename_exact:
                    a.data = a.raw = rename_exact[a.data]
        for c in node.children:
            walk(c)

    walk(root)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    mobile = os.environ.get('MOBILE_DIR', os.path.join(REPO, 'desktop-tauri', 'mobile'))
    ap = argparse.ArgumentParser(description='组装 Android 本地网关版 APK')
    ap.add_argument('--base-apk', default=os.environ.get(
        'BASE_APK', os.path.join(REPO, 'android-local', 'base', 'Agent2API-3.7.5.apk')),
        help='官方 APK（作为底包）')
    ap.add_argument('--mobile', default=mobile, help='desktop-tauri/mobile 目录')
    ap.add_argument('--dex', default=os.path.join(REPO, 'android-local', 'build', 'dex', 'classes.dex'),
                    help='classes2.dex（由 build-apk.sh 用 d8 生成）')
    ap.add_argument('--jni', default=None,
                    help='网关二进制，默认 <mobile>/android/app/src/main/jniLibs/arm64-v8a/libagent2api-server.so')
    ap.add_argument('--bun', default=os.environ.get('BUN_BIN') or None,
                    help='Bun 运行时（安卓 aarch64 官方二进制），以 libbun.so 打进 APK；不传则不含 Bun')
    ap.add_argument('--out', default=os.path.join(REPO, 'android-local', 'build', 'unsigned.apk'))
    ap.add_argument('--version-code', type=int, default=None,
                    help='覆盖 versionCode（默认取 RELEASE_TAG 换算，否则 307050）')
    ap.add_argument('--version-name', default=None, help='覆盖 versionName（默认取 RELEASE_TAG）')
    args = ap.parse_args()

    version_code = args.version_code
    version_name = args.version_name
    release_tag = os.environ.get('RELEASE_TAG', '').strip()
    if release_tag:
        derived_code, derived_name = parse_release_tag(release_tag)
        if version_code is None:
            version_code = derived_code
        if not version_name:
            version_name = derived_name
    if version_code is None:
        version_code = DEFAULT_VERSION_CODE

    android_dir = os.path.join(args.mobile, 'android')
    main_dir = os.path.join(android_dir, 'app', 'src', 'main')
    assets = os.path.join(main_dir, 'assets')
    www = os.path.join(args.mobile, 'android-www')
    jni = args.jni or os.path.join(main_dir, 'jniLibs', 'arm64-v8a', 'libagent2api-server.so')

    for path in (args.base_apk, args.dex, jni, os.path.join(assets, 'ui'), www):
        if not os.path.exists(path):
            raise SystemExit('missing input: %s' % path)
    if args.bun and not os.path.isfile(args.bun):
        raise SystemExit('missing input: %s' % args.bun)

    orig = zipfile.ZipFile(args.base_apk)
    manifest = axml.parse_axml(orig.read('AndroidManifest.xml'))
    patch_manifest.apply(manifest[0])
    rewrite_package(manifest[0], version_code, version_name)
    manifest_bin = axml.serialize_axml(manifest[0])

    os.makedirs(os.path.dirname(args.out) or '.', exist_ok=True)
    with zipfile.ZipFile(args.out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        # 1) 官方 APK 的其余条目原样带过去
        for info in orig.infolist():
            name = info.filename
            if name in SKIP_EXACT or name.startswith(SKIP_PREFIXES):
                continue
            data = orig.read(name)
            zi = zipfile.ZipInfo(name, date_time=info.date_time)
            zi.compress_type = info.compress_type
            zi.external_attr = info.external_attr
            zf.writestr(zi, data)
        # 2) 清单、classes2.dex、插件表
        zi = zipfile.ZipInfo('AndroidManifest.xml')
        zi.compress_type = zipfile.ZIP_DEFLATED
        zf.writestr(zi, manifest_bin)
        zf.write(args.dex, 'classes2.dex')
        zi = zipfile.ZipInfo('assets/capacitor.plugins.json')
        zi.compress_type = zipfile.ZIP_DEFLATED
        zf.writestr(zi, PLUGINS_JSON)
        # 3) 网页面板（完整版管理面板）与移动端界面
        n_ui = add_tree(zf, os.path.join(assets, 'ui'), 'assets/ui')
        n_pub = add_tree(zf, www, 'assets/public')
        # 4) 网关二进制
        zf.write(jni, 'lib/arm64-v8a/libagent2api-server.so',
                 compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        # 5) Bun 运行时（可选）：与网关二进制同放 nativeLibraryDir，才能被 exec
        if args.bun:
            zf.write(args.bun, 'lib/arm64-v8a/libbun.so',
                     compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)

    # 自检：主 dex 必须在（漏掉 classes.dex 会只剩 classes2.dex，安装器会判包无效）
    with zipfile.ZipFile(args.out) as check:
        names = set(check.namelist())
        for required in ('classes.dex', 'classes2.dex', 'AndroidManifest.xml',
                         'assets/ui/index.html', 'assets/public/index.html',
                         'lib/arm64-v8a/libagent2api-server.so'):
            if required not in names:
                raise SystemExit('missing required entry: ' + required)
        if args.bun and 'lib/arm64-v8a/libbun.so' not in names:
            raise SystemExit('missing required entry: lib/arm64-v8a/libbun.so')
    print('assembled', args.out, os.path.getsize(args.out), 'bytes; ui files', n_ui,
          'public files', n_pub)


if __name__ == '__main__':
    main()
