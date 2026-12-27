#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""在官方 APK 的二进制清单上插入本机网关所需的条目。

插入内容：
  · 权限：FOREGROUND_SERVICE / FOREGROUND_SERVICE_SPECIAL_USE / POST_NOTIFICATIONS /
          WAKE_LOCK / RECEIVE_BOOT_COMPLETED / SYSTEM_ALERT_WINDOW /
          REQUEST_IGNORE_BATTERY_OPTIMIZATIONS
  · service com.agent2api.mobile.GatewayService（specialUse 前台服务）
  · receiver com.agent2api.mobile.BootReceiver（开机自启 / 覆盖安装）
  · receiver com.agent2api.mobile.KeepAliveReceiver（保活看门狗，显式广播，不导出）
并把 application 的 extractNativeLibs 改成 true —— 官方包是 false（.so 直接从 APK
mmap），而我们要 exec nativeLibraryDir 里的网关二进制，必须让系统解压到 lib 目录。
"""
import sys
import zipfile

import axml
from axml import Attr, Node, NS_ANDROID, TYPE_INT_BOOLEAN, TYPE_INT_DEC, TYPE_STRING

PKG = 'com.agent2api.mobile'


def str_attr(name, value):
    return Attr(NS_ANDROID, name, value, TYPE_STRING, value)


def bool_attr(name, value):
    return Attr(NS_ANDROID, name, None, TYPE_INT_BOOLEAN, 0xFFFFFFFF if value else 0)


def int_attr(name, value):
    return Attr(NS_ANDROID, name, None, TYPE_INT_DEC, value)


def make_el(name, attrs=None, children=None):
    n = Node('start', name=name)
    n.attrs = list(attrs or [])
    for c in (children or []):
        n.children.append(c)
        c.parent = n
    end = Node('end', name=name)
    n.children.append(end)
    end.parent = n
    return n


def find(node, name):
    for c in node.children:
        if c.kind == 'start' and c.name == name:
            return c
    return None


def component_by_name(app, tag, name):
    for c in app.children:
        if c.kind == 'start' and c.name == tag:
            for a in c.attrs:
                if a.name == 'name' and a.data == name:
                    return c
    return None


def add_component(app, tag, attrs, children=None):
    node = make_el(tag, attrs, children)
    end_idx = len(app.children) - 1  # 末尾是 application 的 end 节点
    app.children.insert(end_idx, node)
    node.parent = app
    return node


def apply(root):
    manifest = find(root, 'manifest')
    assert manifest is not None

    # ── 1. 权限：插在最后一个 uses-permission 之后 ──
    new_perms = [
        'android.permission.FOREGROUND_SERVICE',
        'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.WAKE_LOCK',
        'android.permission.RECEIVE_BOOT_COMPLETED',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    ]
    existing = set()
    last_perm_idx = -1
    for i, c in enumerate(manifest.children):
        if c.kind == 'start' and c.name == 'uses-permission':
            for a in c.attrs:
                if a.name == 'name' and a.data in new_perms:
                    existing.add(a.data)
            last_perm_idx = i
    to_add = [p for p in new_perms if p not in existing]
    if to_add:
        nodes = [make_el('uses-permission', [str_attr('name', p)]) for p in to_add]
        at = last_perm_idx + 1
        for n in nodes:
            manifest.children.insert(at, n)
            n.parent = manifest
            at += 1

    # ── 2. application ──
    app = find(manifest, 'application')
    assert app is not None

    # extractNativeLibs → true
    for a in app.attrs:
        if a.name == 'extractNativeLibs':
            a.dtype = TYPE_INT_BOOLEAN
            a.raw = None
            a.data = 0xFFFFFFFF

    # service（带 <property> 说明 specialUse 子类型）
    if component_by_name(app, 'service', PKG + '.GatewayService') is None:
        prop = make_el('property', [
            str_attr('name', 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE'),
            str_attr('value', 'local_ai_gateway'),
        ])
        add_component(app, 'service', [
            str_attr('name', PKG + '.GatewayService'),
            bool_attr('exported', False),
            int_attr('foregroundServiceType', 0x40000000),  # specialUse
        ], [prop])

    # receiver（开机自启 / 覆盖安装）
    boot = component_by_name(app, 'receiver', PKG + '.BootReceiver')
    if boot is None:
        filt = make_el('intent-filter', [], [
            make_el('action', [str_attr('name', 'android.intent.action.BOOT_COMPLETED')]),
            make_el('action', [str_attr('name', 'android.intent.action.QUICKBOOT_POWERON')]),
            make_el('action', [str_attr('name', 'android.intent.action.MY_PACKAGE_REPLACED')]),
        ])
        add_component(app, 'receiver', [
            str_attr('name', PKG + '.BootReceiver'),
            bool_attr('enabled', True),
            bool_attr('exported', True),
        ], [filt])
    else:
        # 已有 BootReceiver 时补齐 MY_PACKAGE_REPLACED action
        filt = find(boot, 'intent-filter')
        if filt is not None:
            has = any(c.kind == 'start' and c.name == 'action'
                      and any(a.name == 'name' and a.data == 'android.intent.action.MY_PACKAGE_REPLACED'
                              for a in c.attrs)
                      for c in filt.children)
            if not has:
                act = make_el('action', [str_attr('name', 'android.intent.action.MY_PACKAGE_REPLACED')])
                end_idx = len(filt.children) - 1
                filt.children.insert(end_idx, act)
                act.parent = filt

    # activity（Web 设置桥接页：原生 WebView 免登打开网页端设置）
    if component_by_name(app, 'activity', PKG + '.WebPanelActivity') is None:
        add_component(app, 'activity', [
            str_attr('name', PKG + '.WebPanelActivity'),
            bool_attr('exported', False),
            int_attr('configChanges', 0x80 | 0x400 | 0x20 | 0x200),  # orientation|screenSize|keyboardHidden|uiMode
            int_attr('windowSoftInputMode', 0x10),  # adjustResize
        ])

    # receiver（保活看门狗：显式广播，不导出）
    if component_by_name(app, 'receiver', PKG + '.KeepAliveReceiver') is None:
        add_component(app, 'receiver', [
            str_attr('name', PKG + '.KeepAliveReceiver'),
            bool_attr('enabled', True),
            bool_attr('exported', False),
        ])

    return root


if __name__ == '__main__':
    apk = sys.argv[1]
    out = sys.argv[2]
    data = zipfile.ZipFile(apk).read('AndroidManifest.xml')
    root, _, _ = axml.parse_axml(data)
    apply(root)
    blob = axml.serialize_axml(root)
    open(out, 'wb').write(blob)
    # 自检：能解析回来、且插入的节点在
    root2, _, _ = axml.parse_axml(blob)
    manifest = find(root2, 'manifest')
    app = find(manifest, 'application')
    names = [a.data for a in app.attrs if a.name == 'extractNativeLibs']
    print('extractNativeLibs=%s' % names)
    print('service:', [a.data for c in app.children if c.kind == 'start' and c.name == 'service'
                       for a in c.attrs if a.name == 'name'])
    print('receiver:', [a.data for c in app.children if c.kind == 'start' and c.name == 'receiver'
                        for a in c.attrs if a.name == 'name'])
    print('perms:', [a.data for c in manifest.children if c.kind == 'start' and c.name == 'uses-permission'
                     for a in c.attrs if a.name == 'name'])
    print('wrote', out, len(blob), 'bytes')
