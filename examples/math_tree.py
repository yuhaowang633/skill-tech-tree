#!/usr/bin/env python3
"""生成《数学：从幼儿园到高等数学》究极细化版知识技能树。

这份脚本同时也是一个「用代码创建技能树」的完整案例：
- 每个知识点一个节点，prereqs 写它真正依赖的前置知识点 key；
- 知识点数据按阶段拆在 math_nodes_kp.py / math_nodes_j.py / math_nodes_h.py / math_nodes_u.py；
- TreeBuilder 会校验：前置存在、无依赖环、所有节点都能从根节点到达；
- 自动按依赖层级排版（y 轴按层级向上生长，x 轴按父节点重心排序）；
- 生成 version 1 的 JSON，可直接用管理页导入，或通过 --import 导入本地技能树库。

运行：
    python3 examples/math_tree.py
    python3 examples/math_tree.py --import --activate
"""
import argparse
import json
import os
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from tree_builder import TreeBuilder, import_tree_to_server, tree_stats, validate_tree_json  # noqa: E402
from math_nodes_kp import K, P  # noqa: E402
from math_nodes_j import J  # noqa: E402
from math_nodes_h import H  # noqa: E402
from math_nodes_u import U  # noqa: E402

ROOT_KEY = 'math_start'
TREE_NAME = '数学·从启蒙到高等（究极细化）'
X_GAP = 206
Y_GAP = 191


def build_math_tree():
    tb = TreeBuilder(root_key=ROOT_KEY, root_name='数学启蒙', root_color='#f5f8ff')
    for stage, items in [('幼儿', K), ('小学', P), ('初中', J), ('高中', H), ('大学', U)]:
        for key, name, prereqs in items:
            tb.add(key, name, prereqs, stage=stage)
    tb.validate()
    data = tb.build(x_gap=X_GAP, y_gap=Y_GAP)
    validate_tree_json(data)
    return data, tb


def summarize(tb, data):
    counts = Counter()
    for key in tb._order:
        counts[tb._nodes[key]['stage'] or '根'] += 1
    max_level = max(tb._levels.values())
    widths = Counter(tb._levels.values())
    stats = tree_stats(data)
    print('节点总数:', stats['top_nodes'], '| 依赖连线:', stats['top_dependencies'], '| 最高层级:', max_level)
    print('各阶段节点数:', dict(counts))
    print('最宽层节点数:', widths.most_common(1)[0][1] if widths else 0)
    return stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, '..', 'trees', 'math-from-kindergarten-to-higher.json'))
    ap.add_argument('--import', dest='do_import', action='store_true')
    ap.add_argument('--activate', action='store_true')
    ap.add_argument('--url', default='http://127.0.0.1:8773')
    args = ap.parse_args()

    data, tb = build_math_tree()
    summarize(tb, data)
    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print('已生成:', out)
    if args.do_import:
        res = import_tree_to_server(data, TREE_NAME, base_url=args.url, activate=args.activate)
        print(f"已导入技能树库：{TREE_NAME}（id={res['tree_id']}）{'，已设为当前' if args.activate else ''}")


if __name__ == '__main__':
    main()
