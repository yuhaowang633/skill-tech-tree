#!/usr/bin/env python3
"""最小建树案例：用代码创建一棵「厨房入门」技能树。

给其他 AI / agent 的最小模板：
1. 用 TreeBuilder 逐个添加节点，prereqs 写它依赖的前置节点 key；
2. validate() 会自动检查未知前置、孤立节点、依赖环；
3. build() 自动计算分层坐标并生成可直接导入的 JSON；
4. 可以保存成文件去管理页导入，也可以直接 POST 到本地服务导入。

运行：
    python3 examples/example_tree.py
    python3 examples/example_tree.py --import --activate
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tree_builder import TreeBuilder, import_tree_to_server  # noqa: E402


def build_example():
    tb = TreeBuilder(root_key='start', root_name='厨房学徒')
    tb.add('wash', '洗手与备菜', prereqs=['start'], stage='基础')
    tb.add('safety', '刀具与用火安全', prereqs=['start'], stage='基础')
    tb.add('heat', '火候控制', prereqs=['wash', 'safety'], stage='基础',
           actions=[{'label': '提示火候口诀', 'type': 'command', 'body': 'toast 大火爆炒，小火慢炖'}])
    tb.add('egg', '炒鸡蛋', prereqs=['heat'], stage='进阶')
    tb.add('tomato', '处理番茄', prereqs=['wash'], stage='进阶')
    tb.add('tomato_egg', '番茄炒蛋', prereqs=['egg', 'tomato'], stage='进阶',
           actions=[{'label': '看参考做法', 'type': 'link', 'body': 'https://zh.wikipedia.org/wiki/番茄炒蛋'}])
    tb.add('soup', '紫菜蛋花汤', prereqs=['heat', 'egg'], stage='进阶')
    tb.add('meal', '一菜一汤', prereqs=['tomato_egg', 'soup'], stage='大成')
    return tb.build()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'trees', 'example-kitchen-tree.json'))
    ap.add_argument('--import', dest='do_import', action='store_true')
    ap.add_argument('--activate', action='store_true')
    ap.add_argument('--url', default='http://127.0.0.1:8773')
    args = ap.parse_args()

    data = build_example()
    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f'已生成 {out}（{len(data["nodes"])} 个节点）')
    if args.do_import:
        res = import_tree_to_server(data, '厨房入门（建树示例）', base_url=args.url, activate=args.activate)
        print(f"已导入技能树库，id={res['tree_id']}")


if __name__ == '__main__':
    main()
