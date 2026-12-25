#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""极简 AXML（Android 二进制 XML）读写器。

用途：官方 APK 的 AndroidManifest.xml 里带有 AGP/清单合并器注入的元素
（androidx.startup 的 InitializationProvider、ProfileInstallReceiver、
CoreComponentFactory、DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION 等），
本机没有 aapt2 无法重新合并，因此直接解析官方二进制清单、插入本地网关
所需的 service/receiver/permission、改 extractNativeLibs，再原样写回。
"""
import struct
import sys

NS_ANDROID = 'http://schemas.android.com/apk/res/android'

ATTR_IDS = {
    'name': 0x01010003,
    'permission': 0x01010006,
    'protectionLevel': 0x01010009,
    'enabled': 0x0101000E,
    'exported': 0x01010010,
    'value': 0x01010024,
    'extractNativeLibs': 0x010104EA,
    'foregroundServiceType': 0x01010599,
}

TYPE_REFERENCE = 0x01
TYPE_STRING = 0x03
TYPE_INT_DEC = 0x10
TYPE_INT_BOOLEAN = 0x12


class Attr:
    def __init__(self, ns, name, raw, dtype, data):
        self.ns = ns          # str | None
        self.name = name      # str
        self.raw = raw        # str | None
        self.dtype = dtype
        self.data = data      # int (for TYPE_STRING: string index resolved later)
        self.res_id = ATTR_IDS.get(name, 0)

    def __repr__(self):
        return 'Attr(%r=%r,%#x,%#x)' % (self.name, self.raw, self.dtype, self.data)


class Node:
    def __init__(self, kind, ns=None, name=None):
        self.kind = kind      # 'ns_start' | 'ns_end' | 'start' | 'end' | 'cdata'
        self.ns = ns
        self.name = name
        self.attrs = []
        self.children = []
        self.parent = None
        self.line = 0


def _decode_utf8_len(data, p):
    b = data[p]
    p += 1
    if b & 0x80:
        b = ((b & 0x7f) << 8) | data[p]
        p += 1
    return b, p


def _decode_utf16_len(data, p):
    n = struct.unpack_from('<H', data, p)[0]
    p += 2
    if n & 0x8000:
        n = ((n & 0x7fff) << 16) | struct.unpack_from('<H', data, p)[0]
        p += 2
    return n, p


def parse_string_pool(data, off):
    typ, hsz, size = struct.unpack_from('<HHI', data, off)
    assert typ == 0x0001, hex(typ)
    count, style_count, flags, strings_start, styles_start = struct.unpack_from('<IIIII', data, off + 8)
    utf8 = bool(flags & 0x100)
    offsets = struct.unpack_from('<%dI' % count, data, off + 28)
    base = off + strings_start
    out = []
    for o in offsets:
        p = base + o
        if utf8:
            _n16, p = _decode_utf8_len(data, p)
            n8, p = _decode_utf8_len(data, p)
            out.append(data[p:p + n8].decode('utf-8'))
        else:
            n16, p = _decode_utf16_len(data, p)
            out.append(data[p:p + n16 * 2].decode('utf-16-le'))
    return out, off + size


def parse_axml(data):
    typ, hsz, size = struct.unpack_from('<HHI', data, 0)
    assert typ == 0x0003, hex(typ)
    p = hsz
    strings = None
    resmap = []
    root = Node('root')
    cur = root
    while p < len(data):
        ctyp, chsz, csize = struct.unpack_from('<HHI', data, p)
        if ctyp == 0x0001:
            strings, _ = parse_string_pool(data, p)
        elif ctyp == 0x0180:
            n = (csize - 8) // 4
            resmap = list(struct.unpack_from('<%dI' % n, data, p + 8))
        elif ctyp == 0x0100:  # ns start
            prefix = strings[struct.unpack_from('<I', data, p + 16)[0]]
            uri = strings[struct.unpack_from('<I', data, p + 20)[0]]
            n = Node('ns_start', ns=uri, name=prefix)
            cur.children.append(n)
        elif ctyp == 0x0101:  # ns end
            prefix_i, uri_i = struct.unpack_from('<II', data, p + 16)
            n = Node('ns_end', ns=strings[uri_i], name=strings[prefix_i])
            cur.children.append(n)
        elif ctyp == 0x0102:  # start element
            line = struct.unpack_from('<I', data, p + 8)[0]
            ns_i, name_i, attr_start, attr_size, attr_count = struct.unpack_from('<IIHHH', data, p + 16)
            el = Node('start', ns=strings[ns_i] if ns_i != 0xFFFFFFFF else None,
                      name=strings[name_i])
            el.line = line
            for i in range(attr_count):
                q = p + 16 + attr_start + i * attr_size
                a_ns_i, a_name_i, a_raw_i = struct.unpack_from('<III', data, q)
                a_size, a_res0, a_dtype, a_data = struct.unpack_from('<HBBI', data, q + 12)
                a_ns = strings[a_ns_i] if a_ns_i != 0xFFFFFFFF else None
                a_name = strings[a_name_i]
                a_res_id = resmap[a_name_i] if (0 <= a_name_i < len(resmap)) else 0
                raw = strings[a_raw_i] if a_raw_i != 0xFFFFFFFF else None
                if a_dtype == TYPE_STRING:
                    raw = strings[a_data]
                    a_data = raw  # 记字符串本身，写回时重新映射索引
                attr = Attr(a_ns, a_name, raw, a_dtype, a_data)
                attr.res_id = a_res_id or attr.res_id
                el.attrs.append(attr)
            el.parent = cur
            cur.children.append(el)
            cur = el
        elif ctyp == 0x0103:  # end element
            ns_i, name_i = struct.unpack_from('<II', data, p + 16)
            end = Node('end', ns=strings[ns_i] if ns_i != 0xFFFFFFFF else None,
                       name=strings[name_i])
            end.line = struct.unpack_from('<I', data, p + 8)[0]
            cur.children.append(end)
            cur = cur.parent
        elif ctyp == 0x0104:  # cdata
            pass
        p += csize
    return root, strings, resmap


# ───────────────────────────── 写入 ─────────────────────────────

def _enc_utf8_len(n):
    if n > 0x7F:
        return bytes([(n >> 8) | 0x80, n & 0xFF])
    return bytes([n])


def _enc_utf16_len(n):
    if n > 0x7FFF:
        return struct.pack('<HH', (n >> 16) | 0x8000, n & 0xFFFF)
    return struct.pack('<H', n)


def build_string_pool(strings, attr_names_by_res):
    """strings[0:len(attr_names_by_res)] 为按资源 ID 升序排好的属性名。"""
    data = bytearray()
    offsets = []
    for s in strings:
        offsets.append(len(data))
        # 与官方包一致用 UTF-16LE（flags=0）。旧版 aapt 对 UTF-8 池的支持有坑。
        units = len(s.encode('utf-16-le')) // 2
        data += _enc_utf16_len(units)
        data += s.encode('utf-16-le') + b'\x00\x00'
        while len(data) % 4:
            data += b'\x00'
    header_size = 28
    strings_start = header_size + 4 * len(strings)
    size = strings_start + len(data)
    out = struct.pack('<HHIIIIII', 0x0001, header_size, size, len(strings), 0, 0x0,
                      strings_start, 0)
    out += struct.pack('<%dI' % len(strings), *offsets)
    out += bytes(data)
    return bytes(out)


def collect_attr_names(node, acc):
    if node.kind == 'start':
        for a in node.attrs:
            if a.res_id:
                acc[a.name] = a.res_id
    for c in node.children:
        collect_attr_names(c, acc)


def collect_other_strings(node, acc, skip):
    if node.kind in ('ns_start', 'ns_end'):
        for s in (node.ns, node.name):
            if s and s not in skip:
                acc[s] = True
    elif node.kind == 'start':
        if node.name and node.name not in skip:
            acc[node.name] = True
        for a in node.attrs:
            if a.name not in skip:
                acc[a.name] = True
            for s in (a.ns, a.raw):
                if s and s not in skip:
                    acc[s] = True
            if a.dtype == TYPE_STRING and isinstance(a.data, str) and a.data not in skip:
                acc[a.data] = True
    for c in node.children:
        collect_other_strings(c, acc, skip)


def serialize_axml(root):
    attr_names = {}
    collect_attr_names(root, attr_names)
    # 只有带资源 ID 的属性名进资源映射，且按 ID 升序排在最前面
    # （aapt2 的布局约定；没有 ID 的属性名如 package 归入普通字符串）
    attr_list = sorted(attr_names.keys(), key=lambda n: (attr_names[n], n))
    rest = {}
    collect_other_strings(root, rest, set(attr_list))
    strings = attr_list + [s for s in rest if s not in attr_names]
    seen = set()
    strings = [s for s in strings if not (s in seen or seen.add(s))]
    idx = {s: i for i, s in enumerate(strings)}

    body = bytearray()

    def w_attr(a):
        ns_i = idx[a.ns] if a.ns else 0xFFFFFFFF
        name_i = idx[a.name]
        # aapt2 的惯例：字符串属性的 rawValue 与 data 指向同一个字符串
        raw_i = idx[a.data] if a.dtype == TYPE_STRING else 0xFFFFFFFF
        data = a.data
        if a.dtype == TYPE_STRING:
            data = idx[a.data] if isinstance(a.data, str) else a.data
        body.extend(struct.pack('<III', ns_i, name_i, raw_i))
        body.extend(struct.pack('<HBBI', 8, 0, a.dtype, data))

    def w_node(n, depth=0):
        if n.kind == 'ns_start':
            # ns start 布局：node(16) + prefix(4) + uri(4) = 24
            body.extend(struct.pack('<HHIIIII', 0x0100, 16, 24, 0, 0xFFFFFFFF,
                                    idx.get(n.name, 0xFFFFFFFF), idx.get(n.ns, 0xFFFFFFFF)))
        elif n.kind == 'ns_end':
            # 命名空间结束节点同样要带 prefix/uri，不能写 0xFFFFFFFF：
            # 否则 Androguard 报 "NAMESPACE_END without namespace stored"，
            # 老版 aapt 更会直接段错误。
            body.extend(struct.pack('<HHIIIII', 0x0101, 16, 24, 0, 0xFFFFFFFF,
                                    idx[n.name], idx[n.ns]))
        elif n.kind == 'start':
            ns_i = idx[n.ns] if n.ns else 0xFFFFFFFF
            name_i = idx[n.name]
            attr_start = 20
            attr_size = 20
            size = 16 + 20 + attr_size * len(n.attrs)
            body.extend(struct.pack('<HHIIIIIHHHHHH', 0x0102, 16, size, n.line, 0xFFFFFFFF,
                                    ns_i, name_i, attr_start, attr_size, len(n.attrs), 0, 0, 0))
            for a in n.attrs:
                w_attr(a)
            for c in n.children:
                w_node(c, depth + 1)
        elif n.kind == 'end':
            body.extend(struct.pack('<HHIIIII', 0x0103, 16, 24, n.line, 0xFFFFFFFF,
                                    idx[n.ns] if n.ns else 0xFFFFFFFF, idx[n.name]))
        elif n.kind == 'cdata':
            pass

    for c in root.children:
        w_node(c)

    pool = build_string_pool(strings, attr_list)
    resmap = struct.pack('<HHI', 0x0180, 8, 8 + 4 * len(attr_list))
    for n in attr_list:
        resmap += struct.pack('<I', attr_names[n])

    total = 8 + len(pool) + len(resmap) + len(body)
    header = struct.pack('<HHI', 0x0003, 8, total)
    return header + pool + resmap + bytes(body)


def dump(node, depth=0):
    pad = '  ' * depth
    if node.kind == 'start':
        print('%s<%s%s' % (pad, node.name, (' ns=%s' % node.ns) if node.ns else ''))
        for a in node.attrs:
            print('%s  @%s %s = %r (type=%#x data=%r)' % (pad, a.ns, a.name, a.raw, a.dtype, a.data))
        for c in node.children:
            dump(c, depth + 1)
        print('%s>' % pad)
    elif node.kind == 'ns_start':
        print('%s#ns %s -> %s' % (pad, node.name, node.ns))
    else:
        for c in node.children:
            dump(c, depth)


if __name__ == '__main__':
    import zipfile
    apk, mode = sys.argv[1], sys.argv[2]
    with zipfile.ZipFile(apk) as z:
        data = z.read('AndroidManifest.xml')
    root, strings, resmap = parse_axml(data)
    if mode == 'dump':
        dump(root)
        print('--- string pool (%d) ---' % len(strings))
        for i, s in enumerate(strings[:60]):
            print(i, repr(s), hex(resmap[i]) if i < len(resmap) else '')
