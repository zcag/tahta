# slidev-theme-tahta

**A design system for [Slidev](https://sli.dev).** Tokens, components, and patterns — so a deck is something you *assemble*, not style. Thirteen themeable variants, keynote-grade output, authored entirely in frontmatter (no CSS, no grids, no layout HTML).

→ **Live explorer:** [tahta.cagdas.io](https://tahta.cagdas.io) (every layout × every variant) · **Repo:** [github.com/zcag/tahta](https://github.com/zcag/tahta)

> **In production:** tahta is the deck theme behind **[tela](https://telawiki.com)**, a markdown-native team wiki where agents author decks over MCP — see a [live deck](https://telawiki.com/p/325) or [how it's wired](https://github.com/zcag/tela/blob/main/docs/deck.md).

→ **Agents: read [`AGENTS.md`](./AGENTS.md)** — the full authoring contract (every layout's schema + copy-paste examples), generated from `layouts.json` + `variants.json`.

→ **Optional capability modules** ([`modules/`](./modules/modules.json)) — prompt fragments a consumer appends to `AGENTS.md` only when a capability is in play, keeping the core contract lean: [`branding`](./modules/branding.md) (logo / brand color) and [`imagery`](./modules/imagery.md) (generating & placing images). A consumer reads `modules.json`, and for each entry whose `when` holds, appends the file after `AGENTS.md`. For imagery, the agent generates via its **own** image endpoint per the recipe and may palette-lock results with the bundled `tahta-imagine` (`imagine.mjs`, needs the optional `sharp`) — tahta never calls a model itself.

## Why a system, not a theme

- **Foundations as data.** A 3-tier token layer ([`tokens.json`](./tokens.json)) — primitives → semantic → variant bundles. Components read *only* semantic tokens, so a variant is a remap. One `--accent` derives the whole palette (tints, shades, chart series) via OKLCH.
- **A published contract.** [`layouts.json`](./layouts.json) + [`variants.json`](./variants.json) ship in the package; `AGENTS.md` is generated from them. A [`lint`](./lint.mjs) validator is exported for tooling.
- **Branding & imagery.** `themeConfig.accent` (hue-normalized into the variant) + `themeConfig.logo`; agent capability modules for `branding` and `imagery`; and `tahta-imagine` — a deterministic image *treat* step (the agent generates, tahta makes it on-brand).
- **Quality enforced.** CI gates a token-contract (no hardcoded values) *and* WCAG-AA contrast for every variant.

## Install

Tahta is a theme for [Slidev](https://sli.dev), so a new deck needs both:

```bash
mkdir my-talk && cd my-talk
npm init -y
npm i @slidev/cli slidev-theme-tahta echarts   # echarts only if you use the chart layout
```

Save this as `slides.md`:

```yaml
---
theme: slidev-theme-tahta
title: My Talk
themeConfig: { variant: editorial }
layout: cover
kicker: Team · 2026
subtitle: A one-line promise
---
```

Start it, then open `http://localhost:3030`:

```bash
npx slidev
```

Already have a Slidev deck? Run `npm i slidev-theme-tahta` and set `theme: slidev-theme-tahta` in its frontmatter.

## Variants

`themeConfig.variant` swaps the whole style — typeface, shape language, texture, density, motion, and palette:

| variant | scheme | type | feel |
|---|---|---|---|
| `editorial` *(default)* | dark | Fraunces serif + Hanken | refined keynote |
| `brutalist` | dark | Space Mono | technical / raw |
| `soft` | light | Plus Jakarta | friendly / product |
| `minimal` | light | Archivo, heavy | high-contrast editorial |
| `paper` | light | Fraunces serif | warm editorial |
| `atelier` | dark | Hanken, gradient titles | studio / premium |
| `notebook` | light | Hanken, bold | playful-clean |
| `lagoon` | dark | Hanken, heavy | moody teal + pastel role-cards |
| `press` | light | Fraunces serif | B&W editorial magazine |
| `boardroom` | dark | Hanken | navy + orange, corporate / trust |
| `signal` | dark | Hanken, heavy | true black + electric, launch |
| `muse` | light | Fraunces serif | muted stone, intellectual |
| `poster` | light | Anton condensed | cream, loud / athletic |

```yaml
themeConfig:
  variant: brutalist
  accent: '#c8f135'   # optional — override just the brand color
  lang: tr            # optional — locale casing (Turkish i→İ)
```

## Write slides by filling fields

Every layout reads structured frontmatter — a full stats slide is zero markup:

```yaml
---
layout: stats
kicker: The numbers
title: What actually changed
stats:
  - { value: 80, unit: "%", label: lower p95 latency }
  - { value: 33, unit: "%", label: cost reduction }
  - { value: 0, label: seconds of downtime }
---
```

### Layouts
**Keynote / pitch** — `cover` · `lead` · `section` · `default` · `statement` · `bigtype` · `quote` · `stats` · `fact` · `metric` · `compare` · `chart` · `steps` · `feature` · `timeline` · `logos` · `code` · `two-cols` · `image` · `showcase` · `bleed` · `embed` · `end`

**Teaching / technical** — `agenda` · `define` · `columns` · `panels` · `reference` · `vs` · `code-explain` · `diagram` (themed Mermaid)

Charts do `bar · line · area · donut` (ECharts), with a categorical palette derived from your accent. `code` supports Magic Move; **`code-explain` syncs a click-stepped code line (`{1|2|3}`) with its notes** — each click lights up one line and its matching note in lockstep. `diagram` accepts `highlight: [Node, …]` to glow a flowchart path and dim the rest. Long bodies auto-fit to the frame. `<em>word</em>` in a title = italic accent emphasis; `class: dropcap` = drop cap.

### Components (for `default`/`statement` bodies)
`<Stat>` · `<StatCard>` · `<Plot>` · `<Grid>` (memory/cell layouts) · `<Figure>` · `<Meter>` · `<Person>` · `<Tags>` · `<Callout>` · `<Badge>` · `<Icon>` (Lucide, bundled) · `<Kbd>` · `<Terminal>` · `<FileTree>` · `<Reveal>` · `<Fit>` · `<Ghost>`

### Backgrounds (`bg:`)

Any slide takes a `bg:` field. The generated options are drawn by the browser (accent-derived, no assets, deterministic on export, AA-safe):

```yaml
---
layout: section
bg: aurora   # mesh | aurora | grain | dots | grid
---
```

Or pass an image path — it's painted under an automatic contrast scrim so text stays legible:

```yaml
bg: /hero.jpg
```

## Theming goes deep

Three levels, all declarative:

1. **Variant** — `themeConfig.variant` swaps the whole style bundle.
2. **Accent** — `themeConfig.accent` overrides the single brand color; the palette re-derives.
3. **Tokens** — `styles/tokens.css` is a 3-tier system. Components read only semantic tokens, so a new `:root[data-variant='…']` block restyles everything. Add a variant by copying one and remapping the semantic vars.

Variant / accent / lang are applied at runtime by `global-bottom.vue`; defaults to `editorial` if unset, so a deck with no config still looks finished.

## Customize one deck

Everything here lives next to your `slides.md`. You never need to copy or fork the theme.

**Footer and background on every slide.** Put them under `defaults` in the first frontmatter block. Any slide can still set its own `foot` or `bg`:

```yaml
defaults:
  foot: My Company · 2026
  bg: /background.jpg     # a file in public/, or mesh | aurora | grain | dots | grid
```

**Header on every slide.** Create `slide-top.vue`:

```html
<template>
  <header style="position: absolute; top: 1.5rem; right: var(--pad-x); color: var(--fg-dim); font: 0.75rem var(--font-mono)">
    My Company
  </header>
</template>
```

**Change one layout or component.** Copy just that file into your project, keep its name, and edit it. Your copy replaces the theme's; the rest still comes from the package:

```bash
mkdir -p layouts components
cp node_modules/slidev-theme-tahta/layouts/stats.vue layouts/
cp node_modules/slidev-theme-tahta/components/Foot.vue components/   # the footer, used by every layout
```

Slidev may log a "naming conflicts" notice for a replaced component; that is expected. If you copy `define.vue`, change its `../lib/tex.mjs` import to `slidev-theme-tahta/lib/tex.mjs`.

**CSS tweaks.** Add a `styles/index.css`; it can use the theme's tokens, e.g. `.foot { color: var(--accent); }`.

## Gotchas baked into the contract
- Images for `bleed`/`image`/`showcase` (and `bg: /x.jpg`) go in the deck's `public/`, referenced as `/name.jpg` — use the layout's `image:` field, don't `<img>` them.
- `image` and `showcase` crop with `cover` by default. Set `fit: contain` for screenshots and diagrams, or use `diagram` with `<Figure>` when the visual should own the slide.
- In YAML flow rows `{ ... }`, quote any value containing a comma/colon (`"$4,200"`).
- `cover`/`section`/`statement`/`end` take the title from frontmatter — leave the body empty.

## License

MIT © Cagdas Salur
