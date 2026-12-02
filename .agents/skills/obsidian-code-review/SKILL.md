---
name: obsidian-code-review
description: 专门针对 Obsidian 插件代码提交的审核规范与最佳实践
---

# Obsidian 插件代码审查 (Code Review) 指南

该 Skill 汇总了 Obsidian 官方插件仓库审核员提出的核心要求，以及本项目在开发过程中遇到的常见问题，旨在确保代码符合官方发布标准。

## 1. DOM 安全操作与创建规范 (必选)
**核心原则**：禁止在非受控状态下直接操作 HTML 字符串，且必须使用 Obsidian DOM Helper。
- **禁止使用 `innerHTML` / `outerHTML`**：
    - ❌ `el.innerHTML = '<div>...</div>'`
    - ✅ **清空元素**：使用 `el.empty()` 替代 `el.innerHTML = ''`。
- **禁止使用 `document.createElement` / `createDocumentFragment` (`obsidianmd/prefer-create-el`)**：
    - ❌ `document.createElement('span')`、`activeDocument.createDocumentFragment()`
    - ✅ 使用 Obsidian 全局 `createEl()`、`createSpan()`、`createDiv()`，或在父元素上调用 `el.createEl()`、`el.createSpan()`、`el.createDiv()`。
    - ✅ 多节点批量插入时，使用 `Node[]` 数组收集节点后循环 `insertBefore` / `appendChild`，无需 `createDocumentFragment()`。
    - ✅ 仅 SVG 命名空间元素可使用 `activeDocument.createElementNS('http://www.w3.org/2000/svg', ...)`。
- **SVG 图标注入**：
    - 禁止通过 `innerHTML` 注入 SVG 字符串。
    - ✅ 方案：使用 `DOMParser` 将 SVG 字符串解析为文档后提取 `documentElement` 再 `appendChild`。

## 2. 只有特定控制台日志可用 (必选)
**核心原则**：发布代码中不得包含 `console.log`。
- **允许的方法**：仅允许使用 `warn` (警告)、`error` (错误)、`debug` (调试)。
- **规范实践**：
    - ❌ `console.log('[My Plugin]', data)`
    - ✅ `console.debug('[My Plugin]', data)`

## 3. UI 文本规范: Sentence Case (必选)
**核心原则**：所有面向用户的界面文本（设置项名称、描述等）必须使用“句式大小写”。
- **规则**：只有第一个单词的首字母大写，后面全部小写。
- **特例**：专有名词（如 **VitePress**, **Obsidian**, **SVG**）应保持其官方指定的大小写形式。
- **示例**：
    - ❌ `Enable Code Block Styles` (Title Case)
    - ✅ `Enable code block styles` (Sentence Case)
    - ✅ `Parse VitePress containers` (Sentence Case + 专有名词大写)

## 4. 设置页面 (Settings Tab) 规范
- **标题去冗余**：设置分类的标题（`setHeading()`）中禁止包含单词 "settings"。
    - ❌ `Style settings`
    - ✅ `Styles` | `Appearance`
- **简洁性**：尽量移除 Heading 中的选项、设置、偏好等描述性后缀。

## 5. TypeScript 类型安全
- **避免冗余断言**：如果编译器已经能够推导出变量类型，请不要重复使用 `as HTMLElement` 等断言（除非是因为调用 `dataset` 等特定场景需要强转）。
- **清理 lint 错误**：确保提交代码无明显的 TS 报错（尤其是 `Property '...' does not exist on type 'Element'` 类型的错误）。

## 6. API 版本兼容与废弃 API (`obsidianmd/no-unsupported-api` / `@deprecated`)
- **版本红线**：不得直接调用 `@since` 版本高于 `manifest.json` 中 `minAppVersion` 的 API（如 `minAppVersion: "1.11.0"` 时，不可直接调用 1.13.0+ 的 `this.update()`、`this.refreshDomState()`、`button.setDestructive()`）。
- **兼容写法**：需要同时支持新版推荐 API 与旧版回退时，使用 `Reflect.get(target, 'methodName')` 做运行时检测并调用，避免直接静态成员访问触发审核报错。
- **避免已废弃 API**：
    - 按钮警示样式：优先运行时探测调用 `setDestructive()`（1.13.0+），旧版回退 `setWarning()`。
    - 设置页刷新：`display()` 自 1.13.0 起废弃，兼容层内部刷新应抽离并调用私有方法（如 `renderLegacySettings()`），不得直接调用 `this.display()`。
    - 滑块提示：禁止调用已废弃的 `slider.setDynamicTooltip()`。

## 7. 依赖声明规范 (`package.json`)
- 源码中显式 `import` 的所有第三方包（包括在 `vite.config.mts` 中设为 `external` 的 `@codemirror/state`、`@codemirror/view` 等），必须通过 `pnpm add` 写入 `package.json` 的 `dependencies`，不得仅依赖传递依赖。

## 8. CSS 性能规范 (`CSS lint`)
- **禁止使用 `:has(...)` 选择器**：`:has` 会导致大范围选择器失效和性能问题，Obsidian 官方 CSS lint 会直接报警告。
- **替代方案**：由 TypeScript（如 CodeMirror `Decoration.line` 或 DOM 处理器）在目标元素上直接附加语义化类名（如 `.vp-cm-quote-end`、`.vp-cm-code-last-line`、`.vp-cm-code-last-visible`）。

## 9. 特有功能坑位 (项目相关)
- **徽章 (Badge) 行内显示**：Obsidian 在渲染加粗文本时会拆分 DOM 节点。处理行内徽章（`<Badge />`）时，锚点定位应缩短至 10 字符以内，且需智能清洗 Markdown 符号。

---
**使用建议**：每次修改插件业务逻辑、设置项或发布前，请务必调用此 Skill 对代码进行合规性扫描。
