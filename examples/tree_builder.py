#!/usr/bin/env python3
"""技能科技树 —— 代码建树工具库（仅标准库）。

给其他 AI / agent / 人用的最小工具：
- 用 Python 描述知识点与前置依赖；
- 自动校验依赖关系（无环、无缺失、全部可达）；
- 自动按依赖层级排版成二维技能树；
- 输出可导入的 JSON（version 1 存档格式）或直接导入本地服务。

命令行用法：
    python3 examples/tree_builder.py validate trees/math-from-kindergarten-to-higher.json
    python3 examples/tree_builder.py stats    trees/math-from-kindergarten-to-higher.json
    python3 examples/tree_builder.py import   trees/math-from-kindergarten-to-higher.json --name 数学·从启蒙到高等 --activate
"""
import argparse
import json
import os
import sys
import urllib.request

PALETTE = ['#bfc7d6', '#f5f8ff', '#60a5fa', '#a78bfa', '#fbbf24', '#f87171']

DEFAULT_STAGE_COLORS = {
    '幼儿': '#fbbf24',
    '小学': '#60a5fa',
    '初中': '#a78bfa',
    '高中': '#f87171',
    '大学': '#f5f8ff',
}


class TreeBuilder:
    """用代码搭建技能树。

    基本用法：
        tb = TreeBuilder(root_key='start', root_name='降世')
        tb.add('a', '基础知识', prereqs=['start'], stage='小学')
        tb.add('b', '进阶知识', prereqs=['a'], stage='初中')
        tb.validate()
        data = tb.build()          # 可直接保存为 JSON 或导入
    """

    def __init__(self, root_key='start', root_name='降世', root_color=None, stage_colors=None):
        self.root_key = root_key
        self.stage_colors = dict(DEFAULT_STAGE_COLORS)
        if stage_colors:
            self.stage_colors.update(stage_colors)
        self._order = []
        self._nodes = {}
        self.add(root_key, root_name, prereqs=[], color=root_color or '#f5f8ff')

    def add(self, key, name, prereqs=(), color=None, stage=None, actions=None, size='skill'):
        if key in self._nodes:
            raise ValueError(f'重复的节点 key: {key}')
        if not name or len(name) > 16:
            raise ValueError(f'节点名称建议 1-16 字: {name!r}')
        self._order.append(key)
        self._nodes[key] = {
            'key': key,
            'name': name,
            'prereqs': list(prereqs),
            'color': color,
            'stage': stage or '',
            'actions': list(actions or []),
            'size': size,
        }
        return key

    # ---------- 校验 ----------
    def validate(self, require_reachable=True):
        errors = []
        for key in self._order:
            n = self._nodes[key]
            for p in n['prereqs']:
                if p not in self._nodes:
                    errors.append(f'节点 {key} 的前置 {p} 不存在')
            if key != self.root_key and not n['prereqs']:
                errors.append(f'节点 {key} 没有前置（除根节点外应至少有一个前置）')
        if errors:
            raise ValueError('依赖校验失败：\n  - ' + '\n  - '.join(errors))

        # 环检测 + 层级计算（最长路径）
        WHITE, GRAY, BLACK = 0, 1, 2
        mark = {k: WHITE for k in self._order}
        level = {}

        def dfs(k):
            if mark[k] == GRAY:
                raise ValueError(f'依赖关系存在环，涉及节点：{k}')
            if mark[k] == BLACK:
                return level[k]
            mark[k] = GRAY
            ps = self._nodes[k]['prereqs']
            lv = 0 if not ps else 1 + max(dfs(p) for p in ps)
            mark[k] = BLACK
            level[k] = lv
            return lv

        for k in self._order:
            dfs(k)

        if require_reachable:
            seen = {self.root_key}
            children = {k: [] for k in self._order}
            for k in self._order:
                for p in self._nodes[k]['prereqs']:
                    children[p].append(k)
            stack = [self.root_key]
            while stack:
                cur = stack.pop()
                for c in children[cur]:
                    if c not in seen:
                        seen.add(c)
                        stack.append(c)
            missing = [k for k in self._order if k not in seen]
            if missing:
                raise ValueError('以下节点无法从根节点到达（缺少依赖链）：\n  - ' + '\n  - '.join(missing))
        self._levels = level
        return True

    # ---------- 自动排版 ----------
    def layout(self, x_gap=232, y_gap=226):
        self.validate()
        by_level = {}
        for k in self._order:
            by_level.setdefault(self._levels[k], []).append(k)
        max_level = max(by_level)

        pos = {self.root_key: (0.0, 0.0)}
        # 按层向上排：每层按父节点平均 x 排序，再等距展开并居中
        for lv in range(1, max_level + 1):
            keys = by_level.get(lv, [])
            def bary(k):
                ps = self._nodes[k]['prereqs']
                xs = [pos[p][0] for p in ps if p in pos]
                return sum(xs) / len(xs) if xs else 0.0
            keys.sort(key=lambda k: (bary(k), self._order.index(k)))
            n = len(keys)
            for i, k in enumerate(keys):
                x = (i - (n - 1) / 2.0) * x_gap
                y = -lv * y_gap
                pos[k] = (x, y)
        self._pos = pos
        return pos

    def build(self, x_gap=232, y_gap=226):
        self.layout(x_gap=x_gap, y_gap=y_gap)
        id_of = {k: i + 1 for i, k in enumerate(self._order)}
        nodes = []
        for k in self._order:
            n = self._nodes[k]
            color = n['color'] or self.stage_colors.get(n['stage'], PALETTE[1])
            x, y = self._pos[k]
            actions = []
            for i, a in enumerate(n['actions']):
                actions.append({
                    'id': str(a.get('id') or f'a{i}_{k}'),
                    'label': str(a.get('label') or '动作')[:16],
                    'type': a.get('type') if a.get('type') in ('link', 'command', 'script') else 'command',
                    'body': str(a.get('body') or ''),
                })
            nodes.append({
                'id': id_of[k],
                'name': n['name'],
                'x': round(x, 2),
                'y': round(y, 2),
                'prof': 0,
                'enough': False,
                'color': color,
                'parents': [id_of[p] for p in n['prereqs']],
                'actions': actions,
                'sizeKind': 'sub' if n['size'] == 'sub' else 'skill',
                'isPack': False,
                'packLayerId': None,
            })
        root_entry = {
            'id': 0,
            'depth': 0,
            'parentLayerId': None,
            'anchorId': None,
            'crumbName': None,
            'isPackLayer': False,
            'ownerId': None,
            'nodeIds': [n['id'] for n in nodes],
            'redirects': [],
            'cam': None,
            'camT': None,
            'camLog': 0,
        }
        return {
            'version': 1,
            'savedAt': 0,
            'nodes': nodes,
            'layers': [root_entry],
            'stack': [0],
        }


# ---------- 校验任意存档/导出 JSON ----------
def validate_tree_json(data):
    if not isinstance(data, dict):
        raise ValueError('顶层必须是 JSON 对象')
    if data.get('version') != 1:
        raise ValueError('version 必须为 1')
    nodes = data.get('nodes')
    layers = data.get('layers')
    if not isinstance(nodes, list) or not nodes:
        raise ValueError('nodes 必须是非空数组')
    if not isinstance(layers, list) or not layers:
        raise ValueError('layers 必须是非空数组')
    if not any(isinstance(L, dict) and L.get('id') == 0 for L in layers):
        raise ValueError('layers 中缺少 id=0 的主树层')
    ids = set()
    for n in nodes:
        if not isinstance(n, dict) or not isinstance(n.get('id'), int):
            raise ValueError('节点缺少整数 id')
        if n['id'] in ids:
            raise ValueError(f'节点 id 重复: {n["id"]}')
        ids.add(n['id'])
        if not isinstance(n.get('name'), str) or not n['name'].strip():
            raise ValueError(f'节点 {n["id"]} 缺少名称')
        if 'parents' in n and not isinstance(n['parents'], list):
            raise ValueError(f'节点 {n["id"]} 的 parents 必须是数组')
    for n in nodes:
        for p in n.get('parents', []):
            if p not in ids:
                raise ValueError(f'节点 {n["name"]} 的前置 id {p} 不存在')
    for L in layers:
        for nid in L.get('nodeIds', []):
            if nid not in ids:
                raise ValueError(f'层级 {L.get("id")} 引用了不存在的节点 {nid}')
    # 检查 layer 0 依赖无环
    top = next(L for L in layers if L.get('id') == 0)
    top_nodes = [n for n in nodes if n['id'] in set(top.get('nodeIds', []))]
    by_id = {n['id']: n for n in top_nodes}
    state = {}

    def dfs(nid):
        st = state.get(nid, 0)
        if st == 1:
            raise ValueError(f'依赖关系存在环，涉及节点：{by_id[nid]["name"]}')
        if st == 2:
            return
        state[nid] = 1
        for p in by_id[nid].get('parents', []):
            if p in by_id:
                dfs(p)
        state[nid] = 2

    for n in top_nodes:
        dfs(n['id'])
    return True


def tree_stats(data):
    validate_tree_json(data)
    nodes = data['nodes']
    layers = data['layers']
    top = next(L for L in layers if L.get('id') == 0)
    top_ids = set(top.get('nodeIds', []))
    top_nodes = [n for n in nodes if n['id'] in top_ids]
    edges = sum(len([p for p in n.get('parents', []) if p in top_ids]) for n in top_nodes)
    roots = [n['name'] for n in top_nodes if not n.get('parents')]
    return {
        'total_nodes': len(nodes),
        'top_nodes': len(top_nodes),
        'layers': len(layers),
        'top_dependencies': edges,
        'root_nodes': roots,
        'actions': sum(len(n.get('actions') or []) for n in nodes),
        'packs': sum(1 for n in nodes if n.get('isPack')),
    }


def import_tree_to_server(data, name, base_url='http://127.0.0.1:8773', activate=False):
    """把树数据导入本地技能树库。name 会作为技能树名称显示在管理页。"""
    validate_tree_json(data)
    base = base_url.rstrip('/')
    payload = {'files': [{'name': name, 'data': data}]}
    req = urllib.request.Request(
        base + '/__trees/import',
        data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    resp = json.loads(urllib.request.urlopen(req).read().decode('utf-8'))
    if not resp.get('ok'):
        raise RuntimeError(f'导入失败: {resp}')
    imported = resp.get('imported') or []
    tree_id = imported[0]['id'] if imported else None
    if activate and tree_id:
        req = urllib.request.Request(
            base + '/__trees/activate',
            data=json.dumps({'id': tree_id}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        urllib.request.urlopen(req).read()
    return {'tree_id': tree_id, 'response': resp}


def main():
    ap = argparse.ArgumentParser(description='技能科技树建树工具')
    sub = ap.add_subparsers(dest='cmd', required=True)
    p_val = sub.add_parser('validate', help='校验技能树 JSON')
    p_val.add_argument('path')
    p_st = sub.add_parser('stats', help='统计技能树信息')
    p_st.add_argument('path')
    p_imp = sub.add_parser('import', help='导入到本地服务技能树库')
    p_imp.add_argument('path')
    p_imp.add_argument('--name', default=None, help='技能树名称（默认用文件名）')
    p_imp.add_argument('--url', default='http://127.0.0.1:8773')
    p_imp.add_argument('--activate', action='store_true', help='导入后设为当前加载')
    args = ap.parse_args()

    if args.cmd in ('validate', 'stats', 'import'):
        with open(args.path, 'r', encoding='utf-8') as f:
            data = json.load(f)
    if args.cmd == 'validate':
        validate_tree_json(data)
        print('OK：技能树 JSON 校验通过')
    elif args.cmd == 'stats':
        print(json.dumps(tree_stats(data), ensure_ascii=False, indent=2))
    elif args.cmd == 'import':
        name = args.name or os.path.splitext(os.path.basename(args.path))[0]
        res = import_tree_to_server(data, name, base_url=args.url, activate=args.activate)
        print(f"已导入：{name}（id={res['tree_id']}）{'，并设为当前加载' if args.activate else ''}")


if __name__ == '__main__':
    main()
