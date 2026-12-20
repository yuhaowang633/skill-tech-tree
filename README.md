# 技能科技树 · Skill Tech Tree

一个纯前端 + 本地 Python 服务的个人成长技能科技树：像科幻小说主角的系统面板一样，从一个初始技能「降世」出发，自己点亮、自己拖熟练度，把学到的知识长成一棵可以无限细分、打包、合并、嵌入的树。

零第三方依赖：原生 HTML / CSS / Canvas 2D + Python 标准库。

## 功能

- **节点与熟练度**
  - 每个节点都有独立的 0–100% 熟练度圆环（自己拖，两端不回绕）和独立的「点亮」开关。
  - 节点颜色由用户自选（6 种预设色，默认白色）；点亮为亮色、未点亮为灰暗版本。
  - 熟练度阶段会驱动流光、旋转弧、环绕光点、火星以及 100% 爆发等逐级增强的动效；缩远自动简化、拉近展示高精度效果。
  - 节点菜单为科技感展开面板：状态、色彩、推演、进入内部、打包、嵌入、动作、删除。
- **向前生长**
  - 「推演新节点」：点亮后的节点可作为前置，向上推演新节点。
  - 「合并推演」：多选已点亮节点，融合成一个带多条前置连线的新节点。
- **无限套娃与打包**
  - 「进入内部」：任意节点可展开为一个内部层，里面放子项，子项还能继续进入，层数不限；**双击节点也可直接进入内部**；顶部面包屑导航与 Esc 逐层返回。
  - 「打包分支」：把某个节点及其所有后续分叉折叠成一个包裹节点（`PACK × N`），点开即可查看原来的树。
  - 「自选」：只选择部分分支打包；外部子节点连线会自动改接到包裹上。
  - 「解包」：还原包裹里的原树与连线。
  - 「嵌入整棵技能树」：从技能树库里把另一整棵树打包成一个嵌套树节点（`WORLD × N`）放进当前树，点开进入那棵树，结构与进度完整保留。
- **删除与撤销**
  - 普通节点菜单可删除节点，包裹/嵌套树视图可删除整个包裹或嵌套树；确认弹窗汇总影响范围（后续分支 + 内部/包裹节点），详情默认折叠可展开。
  - 删除后底部出现撤销提示条，也可用 `Ctrl+Z` / `Cmd+Z` 连续撤销。
- **节点动作**
  - 每个节点可挂载自定义「指令」「链接」「脚本」：
    - 指令示例：`lit; prof 80; color gold; toast 已点亮`（支持 `lit` / `unlit` / `toggle` / `prof` / `color` / `open` / `enter` / `derive` / `toast`）。
    - 链接：点执行后在新标签页打开。
    - 脚本：点击执行时在页面中运行，提供 `api` 对象（`setLit`、`setProf`、`setColor`、`rename`、`toast`、`open`、`enter`、`derive`、`save`）。
- **存档与多技能树管理**
  - 所有节点、层级、包裹、合并、动作、当前视角自动保存到项目内 `.data/library.json`，刷新不丢。
  - 主界面只负责科技树本身；导入导出放在独立管理页 `admin.html`，主界面不提供入口。
  - 管理页支持一次多选导入多条技能树、逐条设为当前、导出、删除；每条树的进度互相独立保存。
  - 导入别人做好的树时，点亮状态与熟练度归零（包裹结构保留），开始闯关。
- **背景**
  - 纯黑背景上的幽蓝代码碎片场景：视差、滚轮缩放、拖拽平移、随当前层级节点范围自适应的世界边界、分块渲染缓存与项目内贴图硬盘缓存（`.cache/sprites/`）。
  - 支持超大技能树：缩到很小时自动切换远景简化绘制，可缩放查看整棵知识树全景。

## 内置示例技能树

仓库 `trees/` 下附带可直接导入的技能树 JSON：

- `trees/math-from-kindergarten-to-higher.json`：**《数学：从幼儿园到高等数学》**，898 个知识点、1859 条依赖关系，覆盖幼儿园（数数、比较、分类、图形、时间、货币）、小学（数与运算、分数小数百分数、几何、统计）、初中（有理数、整式分式、方程函数、几何证明、概率）、高中（集合函数、三角、数列、向量、圆锥曲线、导数积分、计数概率）到大学（数学分析、线性代数、概率统计、离散数学与数学基础），全部从「数学启蒙」按正确前置依赖生长，所有节点初始未点亮，可像打怪升级一样从零开始学习。
- `trees/math-organized-edition.json`：**《数学·从启蒙到高等（章节整理版）》**，与 898 知识点版内容完全一致，但按「阶段 → 章节 → 知识点」三层嵌套收纳：主界面只显示 `数学启蒙 → 幼儿数学 → 小学数学 → 初中数学 → 高中数学 → 大学数学` 6 个节点，进入阶段看到 4–9 个章节（网格排布），再进入章节看到该章节的全部知识点及其章节内依赖连线（全部 897 个知识点恰好收录一次，完整前置关系仍保存在各知识点 `parents` 中）。
- `trees/example-kitchen-tree.json`：一个 9 节点的「厨房入门」小示例，演示动作、合并前置与自动排版。
- `trees/showcase-sample.json`：静态模式内置的展示用示例树（含内部层、包裹、合并、动作与嵌入树）。

导入方式：打开管理页 <http://127.0.0.1:8773/admin.html> 导入对应 JSON 并「设为当前」，或在命令行执行：

```bash
python3 examples/tree_builder.py import trees/math-from-kindergarten-to-higher.json --name "数学·从启蒙到高等" --activate
```

## 用代码创建技能树（给 AI / agent）

完整说明见 [docs/AUTHORING.md](docs/AUTHORING.md)，包含数据结构、动作格式、依赖规则、导入接口和提示模板。

- [examples/tree_builder.py](examples/tree_builder.py)：仅依赖 Python 标准库的建树工具（`TreeBuilder` 校验依赖环/可达性、自动分层排版、生成 JSON、命令行 validate/stats/import）。
- [examples/example_tree.py](examples/example_tree.py)：最小建树案例（9 节点）。
- [examples/math_tree.py](examples/math_tree.py)：完整案例——用代码定义 898 个数学知识点与 1859 条依赖并生成上面的数学技能树（知识点数据按阶段拆在 `examples/math_nodes_kp.py`、`math_nodes_j.py`、`math_nodes_h.py`、`math_nodes_u.py`，共 84 层、1859 条依赖，从幼儿园 38 个、小学 157 个、初中 218 个、高中 241 个到大学 243 个）。
- [examples/math_tree_organized.py](examples/math_tree_organized.py)：章节整理版生成脚本，演示如何用代码构造多层级嵌套技能树（主树层 / 阶段层 / 章层，44 个层级、941 个节点，含 897 个知识点）。

```bash
python3 examples/math_tree.py                  # 重新生成并校验数学树 JSON
python3 examples/example_tree.py --import      # 生成并导入示例小树
python3 examples/tree_builder.py stats trees/math-from-kindergarten-to-higher.json
```


## 静态网页部署（无需后端）

本项目同时支持**纯静态部署**（GitHub Pages、Cloudflare Pages、Netlify、任意静态空间），不需要运行 `server.py`：

- 直接把仓库根目录作为静态站点发布即可：
  - 主界面：`https://<你的域名>/`（入口 `index.html`）
  - 管理页：`https://<你的域名>/admin.html`
- `store.js` 会自动检测环境：
  - 有 `server.py` 后端时（本地 `python3 server.py`）：数据写入项目内 `.data/library.json`；
  - 纯静态托管时：数据保存在当前浏览器的 IndexedDB（不可用时退回 localStorage）。
- 首次打开静态站点会自动内置并加载四棵技能树：`示例技能树`、`厨房入门（建树示例）`、`数学·从启蒙到高等（究极细化）`、`数学·从启蒙到高等（章节整理版）`（来自 `trees/` 目录，默认加载章节整理版；详情版也保留可切换）。
- 静态模式下管理页的导入、导出、多选导入、设为当前、删除都照常工作；每棵树的进度独立保存在当前浏览器。换设备/分享给别人时，用管理页「导出」下载 JSON 再「导入」即可。
- 背景贴图缓存（`.cache/sprites`）在静态托管下会自动退回内存贴图，无需服务器接口。

本地模拟静态部署（不启动后端）：

```bash
python3 -m http.server 8080 --directory .
# 打开 http://127.0.0.1:8080/ 和 http://127.0.0.1:8080/admin.html
```

GitHub Pages：在仓库 **Settings → Pages** 选择 `Deploy from a branch` → `main` / `/ (root)`，保存后访问 `https://<用户名>.github.io/skill-tech-tree/`。

## 运行

需要 Python 3（无需安装依赖）：

```bash
python3 server.py
```

- 主界面（科技树）：<http://127.0.0.1:8773/>
- 管理页（技能树库 / 导入导出）：<http://127.0.0.1:8773/admin.html>

也可以指定端口：`python3 server.py 9000`。

> 首次打开主界面只有初始节点「降世」；可在管理页导入别人导出的 `skill-tree-*.json`，或直接在主界面推演新节点开始建树。

## 目录结构

```
index.html      主界面（科技树）
style.css       主界面样式
app.js          节点、相机、渲染、交互、层级、打包/嵌入、动作、存档
scene.js        背景代码碎片场景与贴图缓存
store.js        双模式存储层：本地 server.py 后端 / 静态浏览器 IndexedDB
admin.html      管理页（导入导出 / 技能树库）
admin.css       管理页样式
admin.js        管理页逻辑
server.py       可选后端：本地 HTTP 服务、贴图缓存、多技能树库读写
examples/       用代码创建技能树的工具库与案例（tree_builder.py / example_tree.py / math_tree.py / math_nodes_*.py）
docs/           AUTHORING.md：给其他 AI / agent 的建树指南
trees/          生成的技能树 JSON（数学树、示例小树、静态模式内置示例）
LICENSE         GNU AGPL v3.0
```

运行时会在项目目录内生成（已加入 `.gitignore`）：

- `.data/library.json`：技能树库与各树进度存档
- `.cache/sprites/`：背景贴图缓存

## 开源协议

本项目采用 **GNU Affero General Public License v3.0（AGPL-3.0）**，详见 [LICENSE](LICENSE)。

你可以自由使用、修改、分发本项目；但如果分发衍生作品，或把修改后的版本作为网络服务提供给他人使用，必须按 AGPL-3.0 公开对应源代码。
