# VitePress Theme for Obsidian

A [VitePress](https://vitepress.dev/)-style theme plugin for Obsidian, bringing a great reading experience to VitePress-based documentation within Obsidian.

**[中文文档](./README.zh.md)**

Main features:

1. Aligns basic content styles—including headings, line height, and overall reading typography—with VitePress standards.
2. Properly renders VitePress extended syntax, including frontmatter properties, Emojis, containers, code groups, code line highlighting / diff / warning annotations, and more.
3. Enhances base styles and code block appearance for a cleaner, more visually appealing reading interface.
4. Extended enhancements, including terminal rainbow capsule effects, `<kbd>` key styling, and more.

![home](src/asset/images/home.png)

## Feature Showcase

### Frontmatter Properties

![frontmatter](src/asset/images/frontmatter.png)

### Headings, Text, Code Blocks & Link Icons

![main](src/asset/images/main.png)

### Emoji

![emoji](src/asset/images/emoji.png)

### Badge Component

![badge](src/asset/images/badge.png)

### Blockquotes

![block](src/asset/images/block.png)

### Collapsible Syntax / Details Container

![details](src/asset/images/details.png)

![details1](src/asset/images/details1.png)

### Alert Containers

![tips](src/asset/images/tips.png)

![tips1](src/asset/images/tips1.png)

### Code Block Titles & Code Groups

![group](src/asset/images/group.png)

### Code Line Highlighting / Diff / Warning Annotations

![highlight](src/asset/images/highlight.png)

![focus](src/asset/images/focus.png)

![diff](src/asset/images/diff.png)

![warning](src/asset/images/warning.png)

### Terminal & ANSI Colors (Starship)

![ansi](src/asset/images/ansi.png)

### Keyboard Key (`<kbd>`) Styling

![kbd](src/asset/images/kbd.png)

## Compatibility

| Feature                                                                                         | Reading Mode | Live Preview |
| ----------------------------------------------------------------------------------------------- | :----------: | :----------: |
| Frontmatter Properties                                                                          |      ✅       |      ✅       |
| Alert containers (info/note/tip/important/warning/danger/caution)                               |      ✅       |      ✅       |
| Blockquote                                                                                      |      ✅       |      ✅       |
| Collapsible container (details)                                                                 |      ✅       |      ❌       |
| Badge component (Badge)                                                                         |      ✅       |      ✅       |
| Emoji (`:emoji:`)                                                                               |      ✅       |      ✅       |
| Code group (code-group)                                                                         |      ✅       |      ❌       |
| Code block enhancements (language label / filename / line numbers / highlights / diff / alerts) |      ✅       |      ✅       |
| Terminal and ANSI colors (Starship prompt capsules / ANSI escape sequences)                     |      ✅       |      ❌       |
| Keyboard key (`<kbd>`) styling                                                                  |      ✅       |      ✅       |
| Link enhancements (external favicons / relative paths / line highlight links)                   |      ✅       |      ✅       |
| Table / Typography styles                                                                       |      ✅       |      ✅       |

## Settings

| Setting                              | Description                                                                                          |     Default     |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- | :-------------: |
| Display language                     | Choose the language for plugin interface and container labels (Follow Obsidian / English / 简体中文) | Follow Obsidian |
| Follow Obsidian theme                | Automatically adapt brand colors to match Obsidian accent color                                      |        ✅        |
| Custom primary color                 | Brand color for links and accents when not following Obsidian theme                                  |    `#409eff`    |
| Enable typography styles             | Apply VitePress typography (headings, links, lists, and line height)                                 |        ✅        |
| Enable table styles                  | Apply VitePress-style borders, padding, and header background to Markdown tables                     |        ✅        |
| Enable keyboard key styles           | Style `<kbd>` tags and render them directly in live preview mode                                     |        ✅        |
| Enable code block styles             | Apply VitePress-style code blocks (window header, filename, and code groups)                         |        ✅        |
| Enable container styles              | Apply VitePress-style alert and collapsible container styles                                         |        ✅        |
| Code block corner radius             | Border radius in pixels for code blocks and code groups (0–16 px)                                    |       `8`       |
| Show line numbers                    | Display line numbers alongside multi-line code blocks in reading and live preview modes              |        ✅        |
| Code line highlights and annotations | Support `{1,3-5}` line highlights and `[!code focus/++/--/error/warning]` markers                    |        ✅        |
| Terminal and ANSI colors             | Restore Starship prompt capsules and ANSI color codes in code blocks (reading view)                  |        ✅        |
| Starship configuration               | Paste your `starship.toml` content (leave blank to use built-in Catppuccin Mocha preset)             |        -        |
| Enable live preview enhancements     | Render code blocks, alert containers, badges, emojis, `<kbd>`, and link icons in live preview mode   |        ✅        |
| Parse VitePress containers           | Convert `:::` syntax to alert containers, details blocks, and code groups (alert containers also supported in live preview) |        ✅        |
| Process links                        | Enhance external and VitePress-style internal links                                                  |        ✅        |
| Show external link favicons          | Fetch site favicons for external links via favicon.im                                                |        ✅        |
| Resolve relative links               | Resolve VitePress-style relative paths and `#L10-L15` line highlight links                           |        ✅        |
| Parse VitePress badges               | Convert `<Badge />` syntax to styled inline badges                                                   |        ✅        |
| Parse VitePress emojis               | Convert `:emoji:` shortcodes to emoji icons                                                          |        ✅        |
| Debug mode                           | Enable debug logging in the developer console                                                        |        ❌        |
| Reload styles                        | Reapply theme classes and refresh rendered markdown views                                            |        -        |
| Reset to defaults                    | Restore all options to their default values                                                          |        -        |

## License

MIT
