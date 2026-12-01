# Obsidian VitePress 终端提示符（Starship）与 ANSI 彩色渲染设计方案

## 1. 背景与目标

用户从终端（Nerd Font + Starship）直接选中复制命令行到 Obsidian 代码块时，剪贴板仅包含纯文本字符（如 `  weiz  ~   11:36  ❯ curl -s ipinfo.io`），颜色与背景色块信息已丢失。

本方案旨在 `obsidian-vitepress` 中增加**终端彩色渲染（Starship / ANSI）**能力：
- **核心目标**：在阅读模式下，根据用户配置的 `starship.toml`，将代码块中直接复制的纯文本 Starship 提示符还原为完整彩色 Powerline 胶囊，同时保留后续命令与输出的原有语言高亮、行号、Mac 窗口头及代码注解功能。
- **扩展兼容**：同步支持标准 ANSI 转义序列（`\x1b[...m`），满足程序日志等带转义码文本的着色需求。
- **编辑体验**：源码模式与实时预览模式保持纯文本，不注入控制字符或破坏编辑体验。

---

## 2. 基于 `/Users/weiz/.config/starship.toml` 的结构分析

读取本地配置后，关键结构如下：
1. **调色板（Palettes）**：
   - 默认启用 `palette = 'catppuccin_mocha'`，同时定义了 `catppuccin_frappe`、`catppuccin_latte`、`catppuccin_macchiato`、`ayu_mirage`、`ayu_dark`、`ayu_light` 共 7 套配色，颜色名（如 `red`、`peach`、`yellow`、`green`、`sapphire`、`lavender`、`crust`）均映射到具体 Hex 值。
2. **段链格式（`format`）**：
   ```text
   [](red) $os $username [](bg:peach fg:red) $directory [](bg:yellow fg:peach) $git_branch $git_status [](fg:yellow bg:green) ... [](fg:green bg:sapphire) $conda [](fg:sapphire bg:lavender) $time [ ](fg:lavender) $cmd_duration $line_break $character
   ```
3. **Powerline 槽位确定性规律**：
   - 从截图观察，即使 `git`、`nodejs`、`conda` 等动态模块未激活，Starship 仍会输出 `format` 中的过渡分隔符（形成 `~   11:36`）。
   - 因此，`` 与 `` 之间的内容被 5 个 `` 严格划分为 **6 个颜色槽位**：
     - 槽 0：`os` + `username`（`bg: red`, `fg: crust`）
     - 槽 1：`directory`（`bg: peach`, `fg: crust`）
     - 槽 2：`git_branch` + `git_status`（`bg: yellow`, `fg: crust`）
     - 槽 3：`c` / `rust` / `golang` / `nodejs` / `bun` / `php` / `java` / `kotlin` / `haskell` / `python`（`bg: green`, `fg: crust`）
     - 槽 4：`conda`（`bg: sapphire`, `fg: crust`）
     - 槽 5：`time`（`bg: lavender`, `fg: crust`）
   - 尾部符号 `$character`：`❯`（默认成功态 `bold fg: green`）或 `❮`（vimcmd）。

---

## 3. 架构与模块设计

### 3.1 设置项与多语言（Settings & i18n）

1. **`src/types/settings.ts`** 新增配置字段：
   - `enableTerminalColors: boolean`（默认 `false`，总开关：开启代码块终端/ANSI 彩色渲染）
   - `starshipConfig: string`（字符串：存放用户粘贴的 `starship.toml` 内容；留空时使用内置的 Catppuccin Mocha 默认规则）
2. **`src/settings.ts` & `src/i18n/locales/{zh,en}.ts`**：
   - 在“代码块”设置分组下新增开关 **Enable terminal & ANSI colors**（依赖 `enableCodeBlocks`）。
   - 新增多行文本域 **Starship configuration (starship.toml)**（仅在开启 `enableTerminalColors` 时可用），支持用户直接粘贴 `~/.config/starship.toml` 内容；附带“恢复默认”或清空即回退内置规则的提示。
   - 遵循项目已有规范：标题使用 `.setHeading()`，文案使用 Sentence case。
3. **`src/main.ts`**：
   - 同步 Body Class：`body.classList.toggle('vp-feature-terminal-colors', this.settings.enableTerminalColors)`。

### 3.2 Starship 配置解析器（`src/features/starshipParser.ts`）

零外部重依赖，实现轻量 `starship.toml` 解析器：
1. **调色板解析**：
   - 读取顶层 `palette = '...'` 与对应 `[palettes.<name>]` 下的 `key = "#hex"` 映射表；同时兼容标准 CSS 颜色名或直接 `#hex` 值。
2. **Style 解析**：
   - 将 `"bg:peach fg:red bold"` 解析为 `{ bg?: string, fg?: string, bold?: boolean, italic?: boolean }`。
3. **`format` 段链编译**：
   - 按 `format` 字符串顺序提取：
     - 静态带样式片段：`[文本](样式)`（如 `[](red)`、`[](bg:peach fg:red)`、`[ ](fg:lavender)`）。
     - 模块引用：`$module_name`（读取 `[module_name]` 下的 `style` 与 `format` 中的内联样式）。
     - 尾部提示符：`[character]` 的 `success_symbol` / `error_symbol`（如 `❯`）。
   - **缓存机制**：仅在 `starshipConfig` 变更时重新编译规则，避免每次渲染代码块重复解析 TOML。

### 3.3 终端行渲染器（`src/features/terminalRenderer.ts`）

提供两个纯函数式渲染能力（全部使用 Obsidian `createSpan` + `setCssProps`，**严禁使用 `innerHTML`**）：

1. **Starship 提示符行识别与渲染**：
   - **匹配条件**：行文本（去除行首空白后）以配置的起始符（如 ``）开头，且包含后续分隔符（`` / ``）及提示符（`❯` / `❮`）。
   - **分段着色流程**：
     1. 按 `format` 中定义的 Powerline 分隔符（``、``、``）依次切分提示符前缀。
     2. 为文字槽位创建 `<span class="vp-term-seg">`，通过 `setCssProps({ color, 'background-color': bg })` 注入前景色与背景色。
     3. **Powerline 矢量分隔符（SVG）**：针对 ``（`\ue0b6`）、``（`\ue0b4`）、``（`\ue0b0`）、``（`\ue0b2`），使用 `createElementNS` 生成内联矢量 `<svg class="vp-term-cap-svg">`（`viewBox="0 0 10 20"`，`preserveAspectRatio="none"`）替代字体字形，彻底解决浏览器盒模型与字体度量差异导致的高度错位问题；同时将原字符保留在隐藏的 `<span class="vp-term-sr">` 中，确保复制功能完整。
     4. 匹配 `` 后的 `$character`（`❯`）并应用 `bold` + 对应前景色。
     5. **命令保留**：计算提示符前缀总字符长度，精确剥离 `lineEl` 头部文本节点后插入彩色 `DocumentFragment`，`❯` 之后的命令内容（如 `curl -s ipinfo.io`）保留原有 Prism 语法高亮 `<span>` 节点。
   - **容错降级**：若分隔符数量与 `format` 槽位数不一致，按顺序复用/回退槽位样式，过渡符自动取前后槽位背景色衔接。

2. **标准 ANSI SGR 解析（补充兼容）**：
   - 当代码块语言为 `ansi`，或行内包含 `\x1b[`（通过 `String.fromCharCode(27)` 动态构建正则以规避 ESLint `no-control-regex`）、`\e[`、`\033[` 控制符时，按状态机解析 SGR 参数（支持重置 `0`、粗体 `1`、斜体 `3`、标准 16 色 `30-37`/`40-47`/`90-97`/`100-107`、256 色 `38;5;n`/`48;5;n`、TrueColor `38;2;r;g;b`/`48;2;r;g;b`），生成带 `vp-term-seg` 类的 `<span>` 节点并剥离控制字符。

### 3.4 与 `CodeEnhancer` 集成（`src/features/codeEnhancer.ts`）

集成在 `processCodeLines` 阶段（`src/features/codeEnhancer.ts` 第 220 行附近）：
1. 在 `splitCodeIntoLines(code)` 生成 `.vp-code-line` 之后、行号渲染之前执行。
2. 若 `this.plugin.settings.enableTerminalColors` 为 `true`：
   - 逐行检查 `.vp-code-line` 的 `textContent`：
     - 命中 Starship 提示符特征 → 替换该行前半部分提示符为渲染后的 `Fragment`，保留后半部分命令文本。
     - 命中 ANSI 转义序列（或代码块 `pureLang === 'ansi'`）→ 替换为 ANSI 解析后的节点。
   - 为已处理的 `.vp-code-line` 标记 `data-vp-term-processed="true"`。
3. **兼容 Prism 异步高亮**：`enhanceSingleBlock` 已有 `MutationObserver` 监听 `code` 子节点变化并在缺少 `.vp-code-line` 时重建行结构，因此 Prism 重绘后会自动重新触发终端行渲染。

### 3.5 静态样式（`styles.css`）

在 `styles.css` 中新增以下静态样式规则（遵循不动态注入 `<style>` 的审核规范）：
- `.vp-starship-textarea`：设置页多行配置输入框样式（等宽字体、`12px`）。
- `.vp-term-seg`：`display: inline-flex; align-items: center; height: 1.35em; line-height: 1.35; vertical-align: middle;`（锁定胶囊统一高度，避免撑高行号）。
- `.vp-term-cap`：`position: relative; font-style: normal; overflow: visible;`。
- `.vp-term-cap-svg`：`display: block; width: calc(0.68em + 1px); height: 100%; margin: 0 -0.5px; flex-shrink: 0;`（`0.68em` 匹配 `1.35em` 高度的正半圆弧度，`±0.5px` 消除相邻块间的亚像素白缝）。
- `.vp-term-sr`：`position: absolute; width: 0; height: 0; overflow: hidden; font-size: 0; opacity: 0; pointer-events: none;`（隐藏原始 Powerline 字符，仅保留 `textContent` 供复制）。
- `.vp-term-char`：`background-color: transparent;`。

---

## 4. 关键边界与审核规范检查

| 检查项 | 处理方式 |
| :--- | :--- |
| **DOM 安全性** | 严禁使用 `innerHTML` / `outerHTML`，全部使用 `document.createDocumentFragment()`、`createSpan()` 与 `textContent`。 |
| **内联样式规范** | 颜色与背景色统一使用 Obsidian 提供的 `el.setCssProps({ color, 'background-color': bg })`，不直接操作 `style` 字符串。 |
| **命令与输出高亮共存** | 仅替换提示符前缀部分，同一行 `❯` 之后的命令以及第 2 行起的 JSON/Bash 输出继续保留 Prism 高亮。 |
| **复制按钮体验** | 提示符在 DOM 中仍是纯文本节点，Obsidian 原生/插件复制按钮读取 `textContent` 时可干净复制，无多余标签或控制符。 |
| **性能** | 仅在开启开关且行首命中特征符（`` 或 `\x1b[`）时才执行解析，普通代码块零开销。 |

---

## 5. 实施结果与验证

1. **类型与设置**（已完成）：更新 `src/types/settings.ts`、`src/settings.ts`、`src/i18n/locales/zh.ts`、`src/i18n/locales/en.ts` 与 `src/main.ts`。
2. **解析器实现**（已完成）：编写 `src/features/starshipParser.ts`，内置 Catppuccin Mocha 默认配置并支持自定义 TOML 解析与缓存。
3. **渲染器实现**（已完成）：编写 `src/features/terminalRenderer.ts`，实现 Powerline 矢量 SVG 胶囊渲染、命令高亮保留与标准 ANSI SGR 解析。
4. **代码块集成与样式**（已完成）：在 `src/features/codeEnhancer.ts` 的 `processCodeLines` 中接入渲染逻辑，并在 `styles.css` 完成矢量对齐样式。
5. **文档与验证**（已完成）：更新 `README.md` 与 `README.zh.md`（配图 `src/asset/images/ansi.png`），并通过 `pnpm type-check`、`pnpm lint` 与 `pnpm build` 验证。
