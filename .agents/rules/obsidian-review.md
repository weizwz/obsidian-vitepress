---
trigger: always_on
---

# Obsidian 插件审核合规规则

编写或修改本项目的 TypeScript、CSS 及 `package.json` 时，必须严格遵守以下规范（对应 `.agents/skills/obsidian-code-review/SKILL.md`）：

1. **DOM 创建与修改**：
   - 禁止使用 `document.createElement` 和 `createDocumentFragment`，统一使用 Obsidian 的 `createEl`、`createSpan`、`createDiv`（或 `el.createEl` / `createSpan` / `createDiv`）。
   - 禁止使用 `innerHTML` / `outerHTML`，清空元素用 `el.empty()`。
2. **Obsidian API 版本与废弃检查**：
   - 不得直接调用 `@since` 高于 `manifest.json` 中 `minAppVersion` 的 API（如 1.13.0+ 的 `update()`、`refreshDomState()`、`setDestructive()`）；跨版本兼容通过 `Reflect.get` 运行时探测并回退。
   - 不得直接调用已废弃 API：`setWarning()`（探测 `setDestructive` 后回退）、`this.display()`（内部刷新改调私有渲染方法）、`slider.setDynamicTooltip()`。
3. **依赖声明**：
   - 源码中直接 `import` 的模块（如 `@codemirror/state`、`@codemirror/view`），即使在 `vite.config.mts` 中配置为 `external`，也必须列入 `package.json` 的 `dependencies`。
4. **CSS 规范**：
   - 禁止在 `styles.css` 中使用 `:has(...)` 选择器；需要按相邻/子元素状态设置样式时，在 TypeScript 中通过语义化类名控制。
5. **日志与 UI 文案**：
   - 禁止提交 `console.log`（仅可用 `warn` / `error` / `debug`）。
   - UI 文本使用 Sentence Case，设置分组标题不得包含 `settings`。
