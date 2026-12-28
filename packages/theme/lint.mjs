#!/usr/bin/env node
// Structural validator for tahta decks. The theme owns the layout/field semantics,
// so it owns validation. Consumers (e.g. tela's deck sidecar) import this and expose
// it (an MCP `lint_deck` tool); the grade CLI and the qa harness reuse it too.
// Validates against layouts.json + variants.json.
//
//   import { lint } from 'slidev-theme-tahta/lint.mjs'
//   const { ok, issues } = await lint(markdownString)        // or an array of parsed frontmatter objects
//
//   npx tahta-lint slides.md                                  # CLI — exits non-zero on errors
//
// Returns { ok, errors, warnings, issues:[{ slide, level:'error'|'warn', field?, message }] }.
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const manifest = JSON.parse(readFileSync(new URL('./layouts.json', import.meta.url)))
const variantsDoc = JSON.parse(readFileSync(new URL('./variants.json', import.meta.url)))

const LAYOUTS = Object.fromEntries(manifest.layouts.map(l => [l.id, l]))
const VARIANTS = new Set(variantsDoc.variants.map(v => v.id))
const SLIDEV_LAYOUTS = new Set(['default', 'center', 'cover', 'intro', 'section', 'statement', 'fact', 'quote', 'two-cols', 'image', 'image-left', 'image-right', 'iframe', 'iframe-left', 'iframe-right', 'full', 'none', 'end'])
const GLOBAL_KEYS = new Set(['layout', 'class', 'foot', 'transition', 'clicks', 'clicksStart', 'level', 'src', 'hide', 'hideInToc', 'name', 'zoom', 'dragPos', 'disabled', 'routeAlias', 'preload', 'ghost', 'glow', 'bg', 'aside', 'mdc'])
const BG_NAMED = new Set(['mesh', 'aurora', 'grain', 'dots', 'grid'])
const BG_IMAGEY = /^(https?:|\/|\.\/|\.\.\/|data:)|\.(png|jpe?g|webp|gif|avif|svg)(\?|#|$)/i
const HEADMATTER_KEYS = new Set(['theme', 'title', 'titleTemplate', 'info', 'author', 'keywords', 'themeConfig', 'fonts', 'colorSchema', 'highlighter', 'lineNumbers', 'drawings', 'aspectRatio', 'canvasWidth', 'selectable', 'remoteAssets', 'download', 'exportFilename', 'export', 'seoMeta', 'favicon', 'routerMode', 'defaults'])

const typeOf = (t = '') => /array/.test(t) ? 'array' : /object/.test(t) ? 'object' : (/number/.test(t) && !/string/.test(t)) ? 'number' : /boolean/.test(t) ? 'boolean' : 'any'
const enumOf = (f) => Array.isArray(f.enum) ? f.enum : (/enum\s+([a-z|]+)/.exec(f.type || '')?.[1]?.split('|') ?? null)
const NOT_BARE = /[^\d.,\-−\s]/  // any char that isn't part of a plain number (− = U+2212)

// Every key that may legitimately appear in frontmatter — for the leaked-frontmatter check.
const ALL_KEYS = new Set([...GLOBAL_KEYS, ...HEADMATTER_KEYS, 'themeConfig', 'accent', 'lang', 'variant', ...manifest.layouts.flatMap(l => l.fields.map(f => f.name))])
const KEYLINE = /^\s*([A-Za-z][\w-]*):(\s|$)/
// A slide body that *starts* with frontmatter-looking key lines almost always means the
// previous slide's frontmatter wasn't closed with `---`, so Slidev renders it as prose.
function leakedFrontmatter (body) {
  if (!body) return null
  const lead = []
  for (const ln of body.split('\n')) {
    if (!ln.trim()) { if (lead.length) break; else continue }   // skip leading blanks; stop at first gap after keys
    const m = KEYLINE.exec(ln)
    if (!m || !ALL_KEYS.has(m[1])) break
    lead.push(m[1])
  }
  return (lead[0] === 'layout' || lead.length >= 2) ? lead : null
}

async function toSlides (input) {
  if (Array.isArray(input)) return input.map((fm, i) => ({ fm: fm || {}, body: null, i }))
  if (typeof input !== 'string') throw new Error('lint(input): pass a markdown string or an array of parsed frontmatter objects')
  // Prefer Slidev's own parser: we then see the exact slide boundaries & bodies the
  // renderer does, which is what makes the leaked/unclosed-frontmatter check reliable.
  try {
    const { parseSync } = await import('@slidev/parser')
    const { slides } = parseSync(input, '')
    return slides.map((s, i) => ({ fm: s.frontmatter || {}, body: s.content || '', raw: s.frontmatterRaw || '', i }))
  } catch {}
  // Fallback (no Slidev around): light regex + optional yaml — field checks only, no body checks.
  let YAML
  try { const m = await import('yaml'); YAML = m.default ?? m } catch { throw new Error('lint(markdown) needs "@slidev/parser" or the optional "yaml" dependency — or pass an array of parsed frontmatter objects') }
  const slides = []; const re = /(^|\n)---\n([\s\S]*?)\n---(?=\n|$)/g; let m, i = 0
  while ((m = re.exec(input))) { let fm = {}; try { fm = YAML.parse(m[2]) || {} } catch {} slides.push({ fm, body: null, raw: m[2], i: i++ }) }
  return slides
}

// A slide body is compiled as a Vue template, so a component tag in it must be
// valid Vue — and an HTML attribute has NO backslash escapes: `:lines="[{c: 'a \"b\"'}]"`
// ends the attribute at the first `\"`, and the whole BUILD fails (not just that
// slide). Blank out fenced/inline code first — a code sample's `<tag>` and quotes
// are text, not markup — keeping newlines so line numbers survive.
const blankCode = (s) => s
  .replace(/^(\s*)(```|~~~)[^\n]*\n[\s\S]*?^\s*\2[^\n]*$/gm, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length))

// Only the errors that mean "this really won't build/render". Everything else the
// Vue parser reports on markdown (which it never sees raw — Slidev renders it to
// HTML first) is noise, so it's ignored rather than guessed at.
const VUE_FATAL = /Error parsing JavaScript expression/
const VUE_BROKEN_ATTR = /Attribute name cannot contain U\+0022/

// Lazy YAML loader for the strict duplicate-key check (yaml is an optional dep).
let _yaml
async function loadYaml () {
  if (_yaml === undefined) { try { const m = await import('yaml'); _yaml = m.default ?? m } catch { _yaml = null } }
  return _yaml
}

export async function lint (input, opts = {}) {
  const slides = await toSlides(input)
  const YAML = await loadYaml()
  const issues = []
  const add = (slide, level, message, field) => issues.push({ slide, level, message, ...(field ? { field } : {}) })

  // pedagogy/density thresholds (warn-level) — a slide is not a document
  const MANY_BULLETS = 7      // more than this on one slide → split or visualize
  const LONG_BULLET = 140     // a single bullet longer than this reads as prose
  const plain = (s) => String(s).replace(/<[^>]+>/g, '')
  let runLayout = null, runLen = 0
  const mermaidBlocks = [] // {i, code} — validated after the loop (lazy mermaid import)
  const vueBodies = []     // {i, src} — validated after the loop (lazy @vue/compiler-dom import)

  slides.forEach(({ fm, body, raw, i }) => {
    // Duplicate frontmatter key: @slidev/parser silently keeps the last value, but
    // slidev's strict YAML export throws DUPLICATE_KEY — so a deck can lint clean yet
    // fail to render. Most common cause: a deck-level title and the first slide's title
    // both in the opening block (slidev merges them). Catch it here.
    if (YAML && raw) {
      for (const e of YAML.parseDocument(raw).errors) {
        if (e.code === 'DUPLICATE_KEY') add(i, 'error', `${e.message.split('\n')[0]} — slidev export rejects duplicate YAML keys (e.g. a deck-level title and the first slide's title in the same block)`, 'frontmatter')
      }
    }
    // Empty slide: no frontmatter AND no body → renders blank. Almost always a stray
    // `---` (the next slide's frontmatter `---` already separates slides, so a trailing
    // `---` after a body opens an empty slide between them). Only checkable when we have
    // the body text (markdown input), not in frontmatter-array mode.
    if (body != null && !Object.keys(fm || {}).length && !body.trim()) {
      return add(i, 'error', 'empty slide (no frontmatter, no body) — likely a stray `---` separator; the next slide’s frontmatter `---` already separates slides')
    }
    const leak = leakedFrontmatter(body)
    if (leak) add(i, 'error', `slide body starts with frontmatter keys (${leak.slice(0, 3).join(', ')}…) — a slide's frontmatter probably isn't closed with \`---\`, so it renders as text`)
    // collect ```mermaid fences for a syntax pre-check (validated after the loop)
    if (typeof body === 'string' && body.includes('```mermaid')) {
      const re = /```mermaid[^\n]*\n([\s\S]*?)```/g
      let mm
      while ((mm = re.exec(body))) { const code = mm[1].trim(); if (code) mermaidBlocks.push({ i, code }) }
    }
    // collect bodies carrying a component/HTML tag for the Vue template pre-check
    if (typeof body === 'string' && /<[A-Za-z]/.test(body)) {
      const src = blankCode(body)
      if (/<[A-Za-z]/.test(src)) vueBodies.push({ i, src })
    }
    if (!fm || typeof fm !== 'object') return
    const id = fm.layout || 'default'
    const L = LAYOUTS[id]
    if (!L) { if (!SLIDEV_LAYOUTS.has(id)) add(i, 'error', `unknown layout "${id}"`, 'layout'); return }
    const fields = Object.fromEntries(L.fields.map(f => [f.name, f]))

    for (const f of L.fields) {
      if (!f.required) continue
      const v = fm[f.name]
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) add(i, 'error', `${id}: missing required field "${f.name}"`, f.name)
    }
    for (const [k, v] of Object.entries(fm)) {
      if (GLOBAL_KEYS.has(k) || (i === 0 && HEADMATTER_KEYS.has(k))) continue
      const f = fields[k]
      if (!f) { add(i, 'warn', `${id}: unknown field "${k}"`, k); continue }
      if (v == null) continue
      const t = typeOf(f.type)
      if (t === 'array' && !Array.isArray(v)) add(i, 'error', `${id}: "${k}" must be an array`, k)
      if (t === 'object' && (typeof v !== 'object' || Array.isArray(v))) add(i, 'error', `${id}: "${k}" must be an object`, k)
      if (t === 'number' && typeof v === 'string' && v.trim() !== '' && isNaN(Number(v))) add(i, 'warn', `${id}: "${k}" should be a number`, k)
      const en = enumOf(f)
      if (en && typeof v === 'string' && !en.includes(v)) add(i, 'error', `${id}: "${k}"="${v}" not one of ${en.join('|')}`, k)
    }
    if (id === 'chart' && fm.chart?.type && !['bar', 'line', 'area', 'donut'].includes(fm.chart.type)) add(i, 'error', `chart.type "${fm.chart.type}" not one of bar|line|area|donut`, 'chart.type')
    const bare = (val, where) => { if (typeof val === 'string' && NOT_BARE.test(val)) add(i, 'warn', `${where}: keep the number bare, put the symbol in \`unit\` (got "${val}")`) }
    if (id === 'fact' || id === 'metric') bare(fm.value, `${id}.value`)
    if (Array.isArray(fm.stats)) fm.stats.forEach((s, si) => bare(s?.value, `stats[${si}].value`))
    if (typeof fm.bg === 'string' && fm.bg && !BG_NAMED.has(fm.bg) && !BG_IMAGEY.test(fm.bg)) add(i, 'warn', `bg "${fm.bg}" is neither an image path nor one of ${[...BG_NAMED].join('|')}`, 'bg')
    const variant = fm.themeConfig?.variant
    if (variant && !VARIANTS.has(variant)) add(i, 'error', `themeConfig.variant "${variant}" is not a tahta variant`, 'themeConfig.variant')

    // ---- pedagogy / density (warn-level): nudge scannable slides, not walls of text ----
    // Consecutive identical layouts read templated (default/section are canvases — exempt).
    if (id === runLayout) runLen++; else { runLayout = id; runLen = 1 }
    if (runLen === 3 && id !== 'default' && id !== 'section')
      add(i, 'warn', `3rd "${id}" slide in a row — vary the composition (a diagram, stats, quote, metric…) so the deck doesn't read templated`)
    // Gather every bullet list this slide shows, from any layout shape.
    const lists = []
    if (Array.isArray(fm.points)) lists.push(fm.points)
    if (id === 'agenda' && Array.isArray(fm.items)) lists.push(fm.items.map(x => x?.topic))
    if (Array.isArray(fm.columns)) fm.columns.forEach(c => Array.isArray(c?.items) && lists.push(c.items))
    if (Array.isArray(fm.left?.items)) lists.push(fm.left.items)
    if (Array.isArray(fm.right?.items)) lists.push(fm.right.items)
    if (Array.isArray(fm.panels)) fm.panels.forEach(p => Array.isArray(p?.items) && lists.push(p.items))
    if (typeof body === 'string') {
      const b = body.split('\n').filter(l => /^\s*([-*+]|\d+\.)\s+/.test(l))
      if (b.length) lists.push(b.map(l => l.replace(/^\s*([-*+]|\d+\.)\s+/, '')))
    }
    for (const L of lists) {
      if (L.length > MANY_BULLETS)
        add(i, 'warn', `${id}: ${L.length} bullets on one slide — aim for ≤${MANY_BULLETS}; split it or show the structure as a diagram/table/stats`)
      const long = L.find(x => typeof x === 'string' && plain(x).length > LONG_BULLET)
      if (long) add(i, 'warn', `${id}: a bullet runs ${plain(long).length} chars — tighten to a phrase; a slide is not a document`)
    }
    // A diagram slide with nothing to draw is almost always a mistake.
    if (id === 'diagram' && typeof body === 'string' && !/```mermaid|<Figure|<Plot|<img|!\[/.test(body))
      add(i, 'warn', 'diagram: no ```mermaid block, <Figure>, or image in the slide body')
  })

  // Mermaid syntax pre-check: a broken diagram otherwise only surfaces at render time
  // (as an error box on the slide). Validate each ```mermaid block so it's a lint error
  // instead. Lazy + optional — mermaid parses in pure node; if it isn't installed (a bare
  // `npx tahta-lint` without slidev), skip silently.
  if (mermaidBlocks.length) {
    let mermaid
    try { mermaid = (await import('mermaid')).default } catch { mermaid = null }
    if (mermaid) {
      for (const { i, code } of mermaidBlocks) {
        try { await mermaid.parse(code) }
        catch (e) {
          const msg = String(e?.message || e).split('\n')[0]
          // A real grammar error throws "Parse error …" before mermaid's DOM-dependent
          // label step. Pure-node env limits (DOMPurify/document need a DOM) throw other
          // messages — those mean "can't fully validate here", not a broken diagram, so skip.
          if (/parse error|syntax|expecting|lexical|unrecognized|no diagram type/i.test(msg))
            add(i, 'error', `diagram: Mermaid syntax error — ${msg}`, 'mermaid')
        }
      }
    }
  }

  // Vue template pre-check: a component tag whose attribute holds a JS expression
  // (<Terminal :lines="[…]">) is compiled by Vue, and a raw `"` inside that
  // double-quoted attribute kills the whole `slidev build` — the deck then 502s at
  // Present time with no hint of which slide did it. Catch it here instead. Lazy +
  // optional, like the mermaid check: @vue/compiler-dom ships with slidev, so a bare
  // `npx tahta-lint` without it just skips.
  if (vueBodies.length) {
    let vue
    try { vue = await import('@vue/compiler-dom') } catch { vue = null }
    if (vue) {
      for (const { i, src } of vueBodies) {
        const errs = []
        // prefixIdentifiers makes it actually parse the JS in a binding — without it
        // the expression is taken as an opaque string and the break goes unnoticed.
        try { vue.parse(src, { prefixIdentifiers: true, onError: (e) => errs.push(e) }) } catch (e) { errs.push(e) }
        const msgs = errs.map(e => String(e?.message || e))
        const fatal = msgs.find(m => VUE_FATAL.test(m))
        if (fatal) add(i, 'error', `broken Vue expression in a tag attribute — ${fatal.replace(/\s*\(\d+:\d+\)\s*$/, '')}; HTML attributes have no backslash escapes, so a \`\\"\` ends the attribute early. Use \`&quot;\` (or single quotes) inside a double-quoted attribute. This fails the whole deck build, not just this slide`, 'body')
        else if (msgs.some(m => VUE_BROKEN_ATTR.test(m))) add(i, 'warn', 'a tag attribute contains a raw `"` — it ends the attribute early and the rest is parsed as junk attribute names; use `&quot;` or single quotes inside', 'body')
      }
    }
  }

  // themeConfig.variant is required on a full deck — a deliberate visual choice, never a
  // silent default. Only enforced for full markdown decks that declare this theme (skipped
  // for frontmatter-array input, where there's no headmatter to check).
  if (typeof input === 'string') {
    const head = slides[0]?.fm || {}
    if (/tahta/.test(head.theme || '') && !head.themeConfig?.variant) {
      add(0, 'error', 'themeConfig.variant is required — choose a variant deliberately to fit the talk (see the Variants table); don’t omit it to coast on a default', 'themeConfig.variant')
    }
  }

  const errors = issues.filter(x => x.level === 'error').length
  return { ok: opts.strict ? issues.length === 0 : errors === 0, errors, warnings: issues.length - errors, issues }
}

export default lint

// CLI: `tahta-lint <slides.md> [...]` — the one-command pre-flight for authoring
// agents and CI. Exits non-zero on any error-level issue.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2)
  if (!files.length) { console.error('usage: tahta-lint <slides.md> [...]'); process.exit(2) }
  let errors = 0, warnings = 0
  for (const f of files) {
    const { issues } = await lint(readFileSync(f, 'utf8'))
    for (const x of issues) {
      const tag = x.level === 'error' ? '✗' : '·'
      console.error(`${tag} ${f} #${x.slide} [${x.level}]: ${x.message}`)
      x.level === 'error' ? errors++ : warnings++
    }
  }
  if (errors) { console.error(`\n${errors} error(s), ${warnings} warning(s)`); process.exit(1) }
  console.log(warnings ? `✓ no errors (${warnings} warning(s))` : '✓ deck lint: clean')
}
