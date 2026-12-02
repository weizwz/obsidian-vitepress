# 实时预览（Live Preview）支持方案

## 1. 设计原则与性能红线

1. **视觉与布局一致**：实时预览的样式应与阅读模式保持一致；进入或退出编辑态时，尽量不改变或完全不改变布局（零跳动），减少对用户输入的感知与打断。
   - **常驻锚点与等高占位**：窗口信号灯等容器级装饰挂载在始终存在的行容器（如 `.cm-line.vp-cm-code-begin::before`）上，避免因 Widget 销毁导致元素闪烁或行高塌陷；有标题的代码块与提示容器在编辑态和非编辑态保持完全一致的 `padding` 与固定行高。
   - **输入无感辅助**：针对 Obsidian 原生自动配对带来的编辑割裂（如删除空代码块开头 ```` ``` ```` 时残留闭合 ```` ``` ````），通过高优先级 `keymap` 联动清理，减少手动善后。
2. **模式隔离**：通过 Obsidian 提供的 `editorLivePreviewField` 判断当前编辑器是否处于实时预览模式。源码模式（Source Mode）下直接返回 `Decoration.none`，保持零干扰。
3. **视口局部计算（O(视口)）**：`ViewPlugin` 仅遍历 `view.visibleRanges`，严禁在 `update` 中扫描全文或全量构建 AST。
4. **光标感知回退**：任何 `Decoration.replace` / 样式隐藏均需判断 `state.selection.ranges` 是否与目标区间重叠。光标进入或选中时立即回退为原始 Markdown 源码，保证编辑体验与光标位置准确。
5. **复用现有能力**：
   - `vite.config.mts` 已将 `@codemirror/view`、`@codemirror/state`、`@codemirror/language` 设为 `external`，无需新增构建依赖。
   - 复用 `emojiData`、`styles.css` 中的 `.vp-badge` / `.vp-badge-*` 样式及 `LinkProcessor` 的相对路径与行号跳转逻辑。

---

## 2. 分阶段实施规划

### 第一阶段（P0）：行内轻量化特性（零性能负担）

通过单个 `ViewPlugin`（统一遍历 `visibleRanges` 与 `syntaxTree`）+ `EditorView.domEventHandlers` 实现：

#### 2.1 Emoji 表情（`:emoji:`）
- **触发条件**：`plugin.settings.enableEmojiProcessor === true` 且处于 Live Preview。
- **实现机制**：
  - 仅对 `visibleRanges` 内包含 `:` 的文本行执行 `/\:([a-zA-Z0-9_+-]+):/g` 匹配。
  - 利用 `syntaxTree(state)` 检查匹配位置是否处于代码块（`HyperMD-codeblock` / `FencedCode`）或行内代码（`InlineCode`）内，是则跳过。
  - 光标不在 `[from, to]` 区间内时，使用 `Decoration.replace({ widget: EmojiWidget })` 渲染为 `<span class="vp-cm-emoji">`（直接展示 Unicode emoji，悬停 `title` 显示 `:shortcode:`）。
- **性能**：O(视口可见行)，`Map` 查找 O(1)。

#### 2.2 徽章组件（`<Badge type="..." text="..." />`）
- **触发条件**：`plugin.settings.enableBadgeProcessor === true` 且处于 Live Preview。
- **实现机制**：
  - CM6 直接持有原始源码，无需阅读模式中的 HTML 清洗恢复逻辑。
  - 对 `visibleRanges` 内包含 `<Badge` 的行匹配 `/<Badge\s+([^>]+?)\s*\/>/gi`，解析 `type`（默认 `info`）与 `text`。
  - 跳过代码块与行内代码；光标不在 `[from, to]` 区间内时，使用 `Decoration.replace({ widget: BadgeWidget })` 渲染为 `<span class="vp-badge vp-badge-${type}">`（使用 `textContent` 防 XSS）。
- **性能**：O(视口可见行)。

#### 2.3 链接增强（外链图标 / Favicon / 本地链接 / 行号链接）
- **触发条件**：`plugin.settings.enableLinkProcessing === true` 且处于 Live Preview。
- **实现机制**：
  - **外链图标 & Favicon**：遍历 `visibleRanges` 内 `syntaxTree(state)` 中的链接与 URL 节点（`url` / `link` / `hmd-internal-link` 等），在链接文本起始位置插入 `Decoration.widget({ widget: LinkIconWidget, side: -1 })`（避免 `Decoration.mark` 跨多 token 重复生成 `::before` 图标）。
    - 外链（`http://` / `https://` / `//`）：开启 `enableExternalLinkFavicon` 且非 `img.shields.io` 时设置 `--link-favicon: url(https://favicon.im/${hostname})`，否则使用默认链接图标。
    - 本地/相对链接：展示本地链接图标。
    - 光标正在编辑该链接原始 Markdown 语法时跳过图标插入，避免干扰编辑。
  - **行号链接跳转（`file.md#L10-L15`）**：当 `enableRelativeLinkResolution === true` 时，通过 `EditorView.domEventHandlers({ click })` 拦截命中 `#L\d+(-L\d+)?` 的链接点击，结合当前活动文件路径解析相对路径并打开目标文件。

#### 2.4 按键标签（`<kbd>...</kbd>`）
- **触发条件**：主题启用且处于 Live Preview（无需额外开关，跟随主题样式默认生效）。
- **实现机制**：
  - 对 `visibleRanges` 内包含 `<kbd` 的行匹配 `/<kbd(?:\s+([^>]*))?>(.*?)<\/kbd>/gi`，提取可选 `title` 属性与内部文本。
  - 跳过代码块与行内代码；光标不在 `[from, to]` 区间内时，使用 `Decoration.replace({ widget: KbdWidget })` 渲染为 `<kbd class="vp-cm-kbd">`（使用 `textContent` 防 XSS，保留 `title` 提示）。
  - 在 `styles.css` 中将阅读模式 `kbd` 样式选择器扩展至 `.markdown-source-view.is-live-preview .vp-cm-kbd`，复用按键立体边框、暗黑模式及 `:active` 按压效果。
- **性能**：O(视口可见行)。

---

### 第二阶段（P1）：行级装饰特性

1. **代码块增强（信号灯 / 文件名 / 行号 / 行高亮 / diff / 告警）**：
   - 使用 `ViewPlugin` 扫描 `visibleRanges` 内的代码块行（`HyperMD-codeblock`）。
   - 解析首行 fence 的 `[filename]` 与 `{1,3-5}`，以及行尾 `[!code highlight/++/--/focus/error/warning]` 注释，通过 `Decoration.line` 叠加行背景/边框 class，不替换文本节点以保留原生高亮与编辑。
   - **零跳动标题栏**：红黄绿信号灯常驻 `.cm-line.vp-cm-code-begin::before`；首行固定与阅读模式一致的留白与行高（有标题时编辑态与非编辑态等高零跳动，无标题时编辑态在信号灯下方展开源码输入）。
   - **空围栏退格联动**：通过 `Prec.highest` 注册 `Backspace` 拦截，当删除空代码块（同行 ```` ```|``` ```` 或跨行 ```` ```\n``` ````）开头的 ```` ``` ```` 时，自动清理对应的闭合 ```` ``` ````。
2. **提示容器（`::: info` / `note` / `tip` / `important` / `warning` / `danger` / `caution`）**：
   - 仿照 Obsidian Callout 方式，使用 `StateField` 轻量扫描 `:::` 边界（仅 `docChanged` 时更新区间），结合 `visibleRanges` 为容器内各行添加 `Decoration.line` 边框与背景色，保留内部所有 Markdown 的实时预览与编辑能力。
3. **引用块（Blockquote，`>`）**：
   - **触发条件**：`plugin.settings.enableContainers === true` 且处于 `.markdown-source-view.is-live-preview`。
   - **实现机制**：
     - 复用 Obsidian CM6 原生为引用行挂载的 `.cm-line.HyperMD-quote` 类，无需额外解析逻辑。
     - 通过 CSS 补充背景色（`color-mix(in srgb, var(--main-color) 10%, transparent)`）、左侧边框（`4px solid var(--main-color)`，覆盖原生 `.cm-blockquote-border`）及引用内行内代码（`.cm-inline-code`）底色，对齐阅读模式样式。
     - 使用相邻选择器（`.cm-line:not(.HyperMD-quote) + .cm-line.HyperMD-quote` 与 `.HyperMD-quote:has(+ :not(.HyperMD-quote))`）或轻量首尾行标记，为连续多行引用块精确施加首行顶部圆角/上内边距、末行底部圆角/下内边距（单行同时命中首尾）。
   - **性能**：纯 CSS / 视口级样式，零额外 JS 开销。

---

### 第三阶段（P2/P3）：复杂块级特性评估（暂缓）

- **折叠容器（`::: details`）**：需 `StateField` 维护折叠状态及跨行块级 `Decoration.replace`，且需处理光标移入折叠区自动展开。
- **终端与 ANSI 彩色渲染**：光标移入/移出整行替换 Widget 跳变明显，暂保留仅阅读模式生效。
- **代码块组（`::: code-group`）**：多代码块聚合 + Tab 隐藏极易导致 CM6 行高/滚动跳变及多 Tab 编辑冲突，不建议在实时预览中强行聚合。
