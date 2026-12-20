#!/usr/bin/env python3
"""技能科技树本地服务：静态文件 + 贴图缓存 + 多技能树库（.data/library.json）。"""
import copy
import hashlib
import json
import os
import sys
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(ROOT, '.cache', 'sprites')
DATA_DIR = os.path.join(ROOT, '.data')
TREE_FILE = os.path.join(DATA_DIR, 'tree.json')
LIBRARY_FILE = os.path.join(DATA_DIR, 'library.json')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8773
LOCK = threading.Lock()


def now_ms():
    return int(time.time() * 1000)


def read_json_file(path):
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return None


def write_json_atomic(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, path)


def reset_for_import(data):
    """导入时的闯关模式：重置点亮与熟练度，保留结构、颜色、层级、包裹、动作。"""
    copy_data = copy.deepcopy(data)
    for nd in copy_data.get('nodes', []):
        if not isinstance(nd, dict):
            continue
        nd['prof'] = 0
        nd['enough'] = bool(nd.get('isPack') or nd.get('isContainer'))
    copy_data['stack'] = [0]
    for L in copy_data.get('layers', []):
        if not isinstance(L, dict):
            continue
        L['cam'] = None
        L['camT'] = None
        L['camLog'] = 0
    copy_data['savedAt'] = now_ms()
    return copy_data


def valid_tree_data(data):
    return (
        isinstance(data, dict)
        and data.get('version') == 1
        and isinstance(data.get('nodes'), list)
        and isinstance(data.get('layers'), list)
        and len(data.get('layers') or []) > 0
    )


def load_library():
    lib = read_json_file(LIBRARY_FILE)
    if isinstance(lib, dict) and isinstance(lib.get('trees'), list):
        lib.setdefault('activeId', None)
        return lib
    legacy = read_json_file(TREE_FILE)
    if valid_tree_data(legacy):
        tid = 't_' + uuid.uuid4().hex[:10]
        ts = legacy.get('savedAt') if isinstance(legacy.get('savedAt'), (int, float)) and legacy.get('savedAt') else now_ms()
        entry = {
            'id': tid,
            'name': '示例技能树',
            'createdAt': ts,
            'updatedAt': ts,
            'data': legacy,
        }
        lib = {'version': 1, 'activeId': tid, 'trees': [entry]}
        write_json_atomic(LIBRARY_FILE, lib)
        try:
            os.replace(TREE_FILE, TREE_FILE + '.migrated.bak')
        except OSError:
            pass
        return lib
    return {'version': 1, 'activeId': None, 'trees': []}


def save_library(lib):
    write_json_atomic(LIBRARY_FILE, lib)


def tree_meta(entry):
    data = entry.get('data') or {}
    nodes = data.get('nodes') or []
    layers = data.get('layers') or []
    normal = [n for n in nodes if isinstance(n, dict) and not n.get('isPack')]
    lit = sum(1 for n in normal if n.get('enough'))
    total_prof = sum(float(n.get('prof') or 0) for n in normal)
    avg = round(total_prof / len(normal), 1) if normal else 0
    actions = sum(len(n.get('actions') or []) for n in nodes if isinstance(n, dict))
    packs = sum(1 for n in nodes if isinstance(n, dict) and n.get('isPack'))
    return {
        'id': entry['id'],
        'name': entry.get('name') or '未命名技能树',
        'createdAt': entry.get('createdAt') or 0,
        'updatedAt': entry.get('updatedAt') or 0,
        'nodeCount': len(nodes),
        'layerCount': len(layers),
        'lit': lit,
        'total': len(normal),
        'avgProf': avg,
        'actions': actions,
        'packs': packs,
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        pass

    def _json(self, obj, status=200, headers=None):
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _read_json_body(self, limit=64 * 1024 * 1024):
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except Exception:
            length = 0
        if length <= 0 or length > limit:
            return None
        try:
            body = self.rfile.read(length)
            return json.loads(body.decode('utf-8'))
        except Exception:
            return None

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)

        if u.path == '/__save':
            with LOCK:
                lib = load_library()
                want = q.get('tree', [''])[0]
                entry = None
                if want:
                    entry = next((t for t in lib['trees'] if t['id'] == want), None)
                elif lib.get('activeId'):
                    entry = next((t for t in lib['trees'] if t['id'] == lib['activeId']), None)
                if entry is None:
                    return self._json(None)
                return self._json(entry['data'], headers={'X-Tree-Id': entry['id']})

        if u.path == '/__trees':
            with LOCK:
                lib = load_library()
                metas = [tree_meta(t) for t in lib['trees']]
                return self._json({'activeId': lib.get('activeId'), 'trees': metas})

        if u.path == '/__cache/sprites/index':
            items = {}
            try:
                for name in os.listdir(CACHE_DIR):
                    if not name.endswith('.json'):
                        continue
                    try:
                        with open(os.path.join(CACHE_DIR, name), 'r', encoding='utf-8') as f:
                            meta = json.load(f)
                        items[meta['key']] = {
                            'id': meta['id'],
                            'w': meta['w'],
                            'h': meta['h'],
                            'pad': meta['pad'],
                        }
                    except Exception:
                        continue
            except FileNotFoundError:
                pass
            return self._json(items)

        if u.path.startswith('/__cache/sprites/') and u.path.endswith('.png'):
            sid = os.path.basename(u.path)[:-4]
            if len(sid) != 40 or any(c not in '0123456789abcdef' for c in sid):
                return self.send_error(400)
            fp = os.path.join(CACHE_DIR, sid + '.png')
            if not os.path.isfile(fp):
                return self.send_error(404)
            with open(fp, 'rb') as f:
                data = f.read()
            self.send_response(200)
            self.send_header('Content-Type', 'image/png')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
            self.end_headers()
            self.wfile.write(data)
            return

        return super().do_GET()

    def do_POST(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)

        if u.path == '/__save':
            body = self._read_json_body()
            if not isinstance(body, dict) or not valid_tree_data(body):
                return self.send_error(400)
            with LOCK:
                lib = load_library()
                want = q.get('tree', [''])[0]
                entry = None
                if want:
                    entry = next((t for t in lib['trees'] if t['id'] == want), None)
                    if entry is None:
                        return self._json({'ok': False, 'missing': True})
                elif lib.get('activeId'):
                    entry = next((t for t in lib['trees'] if t['id'] == lib['activeId']), None)
                if entry is None:
                    tid = 't_' + uuid.uuid4().hex[:10]
                    ts = now_ms()
                    body['savedAt'] = ts
                    entry = {
                        'id': tid,
                        'name': '我的技能树',
                        'createdAt': ts,
                        'updatedAt': ts,
                        'data': body,
                    }
                    lib['trees'].append(entry)
                    if not lib.get('activeId'):
                        lib['activeId'] = tid
                else:
                    ts = now_ms()
                    body['savedAt'] = ts
                    entry['data'] = body
                    entry['updatedAt'] = ts
                save_library(lib)
                return self._json({'ok': True, 'treeId': entry['id'], 'activeId': lib.get('activeId')})

        if u.path == '/__trees/import':
            body = self._read_json_body()
            if not isinstance(body, dict) or not isinstance(body.get('files'), list):
                return self.send_error(400)
            files = body['files']
            if not files:
                return self._json({'ok': False, 'error': '没有文件'}, 400)
            created = []
            with LOCK:
                lib = load_library()
                ts = now_ms()
                for item in files:
                    if not isinstance(item, dict):
                        continue
                    data = item.get('data')
                    if not valid_tree_data(data):
                        continue
                    raw_name = str(item.get('name') or '未命名技能树')
                    if raw_name.lower().endswith('.json'):
                        raw_name = raw_name[:-5]
                    name = raw_name.strip() or '未命名技能树'
                    normalized = reset_for_import(data)
                    tid = 't_' + uuid.uuid4().hex[:10]
                    entry = {
                        'id': tid,
                        'name': name[:40],
                        'createdAt': ts,
                        'updatedAt': ts,
                        'data': normalized,
                    }
                    lib['trees'].append(entry)
                    created.append(entry)
                    ts += 1
                if not created:
                    return self._json({'ok': False, 'error': '没有有效的技能树文件'}, 400)
                if not lib.get('activeId'):
                    lib['activeId'] = created[0]['id']
                save_library(lib)
                return self._json({
                    'ok': True,
                    'activeId': lib.get('activeId'),
                    'imported': [tree_meta(t) for t in created],
                    'trees': [tree_meta(t) for t in lib['trees']],
                })

        if u.path == '/__trees/activate':
            body = self._read_json_body(1024 * 1024)
            if not isinstance(body, dict) or not body.get('id'):
                return self.send_error(400)
            with LOCK:
                lib = load_library()
                entry = next((t for t in lib['trees'] if t['id'] == body['id']), None)
                if entry is None:
                    return self._json({'ok': False, 'error': '技能树不存在'}, 404)
                lib['activeId'] = entry['id']
                save_library(lib)
                return self._json({'ok': True, 'activeId': lib['activeId']})

        if u.path == '/__trees/delete':
            body = self._read_json_body(1024 * 1024)
            if not isinstance(body, dict) or not body.get('id'):
                return self.send_error(400)
            with LOCK:
                lib = load_library()
                before = len(lib['trees'])
                lib['trees'] = [t for t in lib['trees'] if t['id'] != body['id']]
                if len(lib['trees']) == before:
                    return self._json({'ok': False, 'error': '技能树不存在'}, 404)
                if lib.get('activeId') == body['id']:
                    lib['activeId'] = lib['trees'][0]['id'] if lib['trees'] else None
                save_library(lib)
                return self._json({
                    'ok': True,
                    'activeId': lib.get('activeId'),
                    'trees': [tree_meta(t) for t in lib['trees']],
                })

        if u.path != '/__cache/sprites':
            return self.send_error(404)

        try:
            key = q.get('key', [''])[0]
            w = int(float(q.get('w', ['0'])[0]))
            h = int(float(q.get('h', ['0'])[0]))
            pad = float(q.get('pad', ['0'])[0])
        except Exception:
            return self.send_error(400)
        if not key:
            return self.send_error(400)
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except Exception:
            length = 0
        if length <= 0 or length > 8 * 1024 * 1024:
            return self.send_error(413)
        data = self.rfile.read(length)
        sid = hashlib.sha1(key.encode('utf-8')).hexdigest()
        os.makedirs(CACHE_DIR, exist_ok=True)
        png_path = os.path.join(CACHE_DIR, sid + '.png')
        meta_path = os.path.join(CACHE_DIR, sid + '.json')
        with open(png_path + '.tmp', 'wb') as f:
            f.write(data)
        os.replace(png_path + '.tmp', png_path)
        meta = {'key': key, 'id': sid, 'w': w, 'h': h, 'pad': pad}
        with open(meta_path + '.tmp', 'w', encoding='utf-8') as f:
            json.dump(meta, f, ensure_ascii=False)
        os.replace(meta_path + '.tmp', meta_path)
        return self._json({'id': sid})


if __name__ == '__main__':
    os.makedirs(CACHE_DIR, exist_ok=True)
    os.makedirs(DATA_DIR, exist_ok=True)
    with LOCK:
        load_library()
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    print(f'skill-tree server: http://127.0.0.1:{PORT}  cache: {CACHE_DIR}  library: {LIBRARY_FILE}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
