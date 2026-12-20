# 技能树制作指南（给其他 AI / agent 的建树说明）

这份文档说明如何**用写代码的方式**创建一棵可以被「技能科技树」直接导入和游玩的技能树。
推荐流程：用 Python 描述知识点 → `TreeBuilder` 自动校验依赖并排版 → 生成 JSON → 通过管理页或 HTTP 接口导入。

完整可运行案例：

- 最小案例：[examples/example_tree.py](../examples/example_tree.py)（9 个节点的「厨房入门」）
- 完整案例：[examples/math_tree.py](../examples/math_tree.py)（898 个节点、1859 条依赖，从幼儿园到高等数学）
- 生成结果：[trees/math-from-kindergarten-to-higher.json](../trees/math-from-kindergarten-to-higher.json)、[trees/example-kitchen-tree.json](../trees/example-kitchen-tree.json)

---

## 1. 最快路径：用 `TreeBuilder` 建树

把 `examples/tree_builder.py` 复制到你的脚本旁边（或 `sys.path` 引入），然后：

```python
from tree_builder import TreeBuilder, validate_tree_json, import_tree_to_server

tb = TreeBuilder(root_key='start', root_name='降世')          # 根节点：自动创建，坐标为 (0,0)
tb.add('basics', '基础知识', prereqs=['start'], stage='入门')
tb.add('tools', '常用工具', prereqs=['start'], stage='入门')
tb.add('advanced', '进阶应用', prereqs=['basics', 'tools'], stage='进阶',
       actions=[{'label': '提示口诀', 'type': 'command', 'body': 'toast 先看文档再动手'}])
tb.add('final', '综合实战', prereqs=['advanced'], stage='大成',
       actions=[{'label': '打开参考', 'type': 'link', 'body': 'https://example.com'}])

tb.validate()                 # 检查：前置是否存在、有无环、是否都能从根节点到达
data = tb.build()             # 自动分层排版并生成 version 1 JSON

# 方式 A：存成文件，去管理页 admin.html 导入（或命令行导入）
# 方式 B：直接 POST 到正在运行的本地服务
import_tree_to_server(data, '我的技能树', base_url='http://127.0.0.1:8773', activate=True)
```

### `TreeBuilder` API

| 方法 | 说明 |
|---|---|
| `TreeBuilder(root_key, root_name, root_color=None, stage_colors=None)` | 创建建造器并自动添加根节点。默认配色：幼儿金、小学蓝、初中紫、高中红、大学白。 |
| `tb.add(key, name, prereqs=[], color=None, stage=None, actions=None, size='skill')` | 添加一个知识点。`key` 是代码里的唯一标识；`prereqs` 是它**依赖的前置 key 列表**；`name` 建议不超过 12 个字；`color` 不填则按 `stage` 取色；`size='sub'` 可做小号节点（一般不用）。 |
| `tb.validate()` | 校验：前置必须存在、非根节点至少一个前置、不能有依赖环、所有节点都必须能从根节点沿依赖链到达。不通过会抛出带中文说明的 `ValueError`。 |
| `tb.layout(x_gap=232, y_gap=226)` | 按「最长依赖路径」给每个节点分层：根在 `(0,0)`，依赖越深越向上（y 负方向）；同一层按父节点平均 x 排序并等距展开。 |
| `tb.build()` | 返回可直接导入/保存的 JSON 对象（`version: 1`）。 |
| `validate_tree_json(data)` | 校验任意已生成的树 JSON（命令行 `tree_builder.py validate` 同款）。 |
| `tree_stats(data)` | 返回节点数、层数、依赖线数、动作数等统计。 |
| `import_tree_to_server(data, name, base_url, activate=False)` | 调 `/__trees/import` 把树加入技能树库；`activate=True` 会设为下次打开主界面加载的那条。 |

命令行工具：

```bash
python3 examples/tree_builder.py validate trees/math-from-kindergarten-to-higher.json
python3 examples/tree_builder.py stats    trees/math-from-kindergarten-to-higher.json
python3 examples/tree_builder.py import   trees/math-from-kindergarten-to-higher.json --name 数学·从启蒙到高等 --activate
```

---

## 2. 数据结构（version 1）

生成的 JSON 结构如下（也是 `.data/library.json` 里每棵树、以及管理页导出文件的格式）：

```json
{
  "version": 1,
  "savedAt": 0,
  "nodes": [
    {
      "id": 1,
      "name": "数学启蒙",
      "x": 0, "y": 0,
      "prof": 0,
      "enough": false,
      "color": "#f5f8ff",
      "parents": [],
      "actions": [],
      "sizeKind": "skill",
      "isPack": false,
      "packLayerId": null
    },
    {
      "id": 2,
      "name": "10以内数数",
      "x": 0, "y": -226,
      "prof": 0,
      "enough": false,
      "color": "#fbbf24",
      "parents": [1],
      "actions": [
        {"id": "a1", "label": "提示", "type": "command", "body": "toast 从 1 数到 10"}
      ],
      "sizeKind": "skill",
      "isPack": false,
      "packLayerId": null
    }
  ],
  "layers": [
    {
      "id": 0, "depth": 0, "parentLayerId": null, "anchorId": null,
      "crumbName": null, "isPackLayer": false, "ownerId": null,
      "nodeIds": [1, 2], "redirects": [],
      "cam": null, "camT": null, "camLog": 0
    }
  ],
  "stack": [0]
}
```

关键字段：

- `nodes[].id`：整数，全树唯一。
- `nodes[].parents`：**前置知识点的 id 数组**。这就是技能树里的依赖连线，方向是「前置 → 当前节点」。可以有多个前置（合并推演）。
- `nodes[].x / y`：世界坐标；树向上生长，根一般在 `(0,0)`，子节点 y 更小（负数）。节点中心间距建议 ≥ 225，避免圆环重叠。
- `nodes[].prof`：0–100 熟练度；`enough`：是否点亮。导入到技能树库时服务端会统一重置为未点亮、0 熟练度（开始闯关），之后每棵树的进度独立保存。
- `nodes[].color`：`#bfc7d6` 灰 / `#f5f8ff` 白 / `#60a5fa` 蓝 / `#a78bfa` 紫 / `#fbbf24` 金 / `#f87171` 红（也可以写任意 `#rrggbb`）。
- `nodes[].actions`：节点自定义动作（见下一节），可以不填。
- `layers`：画布视图层。简单树只需要一个 `id: 0` 的主树层，`nodeIds` 列出所有节点 id，`cam/camT` 设为 `null` 时主界面打开会自动缩放取景。
- `stack`：当前所在层级路径；导入时重置为 `[0]`。
- 高级字段 `isPack / packLayerId / isPackLayer / ownerId / redirects` 是「打包节点 / 嵌套整棵树」用的内部结构，手写 JSON 时保持默认（`false/null/[]`）即可；如果一定要手工构造，建议先用主界面操作打包一次再导出参考。

---

## 3. 节点动作（`actions`）

每个动作是 `{label, type, body}`：

- `type: "link"`：`body` 是网址（`https://...`，无协议时会自动补全），点「执行」在新标签页打开。
- `type: "command"`：内置指令，用 `;` 或换行分隔，例如：
  `lit; prof 80; color gold; toast 已掌握`
  支持指令：
  - `lit` / `unlit` / `toggle`：点亮 / 取消点亮 / 切换
  - `prof <0-100>`：设置熟练度
  - `color <#rrggbb | 1-6 | 灰|白|蓝|紫|金|红>`：设置颜色
  - `open <网址>`：打开链接
  - `enter`：进入该节点内部
  - `derive <名称>`：推演一个子节点
  - `toast <文本>` / `say <文本>`：显示提示
- `type: "script"`：点击「执行」时运行的 JavaScript（不会自动执行）。可用 `api` 对象：
  `api.node`、`api.setLit(v)`、`api.setProf(p)`、`api.setColor(c)`、`api.rename(name)`、`api.toast(msg)`、`api.log(...)`、`api.open(url)`、`api.enter()`、`api.derive(name)`、`api.save()`。

示例：

```python
actions=[
    {'label': '点亮并熟练 80', 'type': 'command', 'body': 'lit; prof 80; color gold; toast 掌握啦'},
    {'label': '参考文档', 'type': 'link', 'body': 'https://developer.mozilla.org/zh-CN/'},
    {'label': '呼吸练习 +5', 'type': 'script',
     'body': "api.setProf(Math.min(100, api.node.prof + 5)); api.toast('熟练度 +5');"},
]
```

---

## 4. 写出「好技能树」的依赖设计规则

1. **每个节点只代表一个知识点**，名称用学习者能看懂的中文短语（建议 ≤ 12 字，方便画布显示）。
2. **前置必须是真正需要先会的知识**：例如 `一元二次方程` 依赖 `因式分解`、`实数`、`一元一次方程`；`导数` 依赖 `极限与连续` 和基本函数。不要为了连线好看乱连。
3. **DAG（有向无环图）**：不能出现 A→B→A 的循环；`TreeBuilder.validate()` 会直接拦住。
4. **所有节点都要能从根节点到达**：除了根节点外每个节点至少有一个前置，且最终链回根节点。
5. **合并前置**：一个知识点需要多门前置时，把它们都写进 `prereqs`，画布上会画出多条汇聚连线。
6. **规模大时**：考虑按阶段/模块设置 `stage` 自动配色；生成前跑 `validate()`，用 `stats` 检查节点数和依赖线数；导入后在主界面缩放查看整体结构、放大部分查看文字。
7. **不要重复造轮子**：先搜现成知识大纲，再用代码把每个知识点及依赖翻译成 `tb.add(...)`；脚本保留在仓库里方便复查和更新。

---

## 5. 导入与查看

- **脚本导入**：`import_tree_to_server(data, '树名', base_url='http://127.0.0.1:8773', activate=True)`；
- **管理页导入**：打开 `http://127.0.0.1:8773/admin.html`，把生成的 JSON 拖进「导入技能树（可多选）」，再点「设为当前」；
- **命令行**：`python3 examples/tree_builder.py import <path.json> --name <树名> --activate`；
- 本地服务需要先启动：`python3 server.py`（默认 8773 端口）。

导入后所有节点处于未点亮、0 熟练度状态；在主界面里自己点亮、自己拖熟练度，就可以从根节点开始「打怪升级」式学习。

---

## 6. 给其他 AI / agent 的提示模板

> 你要为一款「技能科技树」应用写一棵 Python 脚本生成的知识树。
> 读取 `docs/AUTHORING.md` 和 `examples/tree_builder.py`，模仿 `examples/math_tree.py`：
> 1. 用 `TreeBuilder` 定义根节点；
> 2. 按主题列出所有知识点，每个知识点用 `tb.add(key, 中文名称, prereqs=[...], stage='阶段')`；
> 3. 前置关系必须真实、无环、无孤立节点；
> 4. `tb.validate()` 通过后 `tb.build()` 并写出 JSON；
> 5. 用 `python3 examples/tree_builder.py stats <out.json>` 检查结果。
> 不要修改应用本身，只产出可导入的 JSON 即可。
