---
name: beautiful-html-templates
description: >-
  Build polished standalone HTML slide decks and presentations from a curated
  library of 34 design-system templates by matching occasion and mood via
  index.json, generating 3 populated title-slide previews to compare, and
  adapting or extending the chosen template. Use when creating HTML slides,
  presentations, pitch decks, keynotes, talk decks, or when the user mentions
  beautiful-html-templates, HTML 幻灯片, 演示文稿, or 做 PPT.
license: MIT
metadata:
  source: https://github.com/zarazhangrui/beautiful-html-templates
  author: Zara Zhang
---

# Beautiful HTML Templates

Produce finished HTML slide decks from the **beautiful-html-templates** library bundled in this skill directory (34 self-contained visual systems) by picking the right template, copying it into the user's workspace, and replacing placeholder content with the user's real content.

## Skill directory layout

All paths below are relative to this skill directory (`.cursor/skills/beautiful-html-templates/`):

- `index.json` — lightweight catalog of all 34 templates (`mood`, `occasion`, `tone`, `formality`, `density`, `scheme`, `best_for`, `avoid_for`, `slide_count`). Read this first instead of scanning every template folder.
- `templates/<slug>/` — read-only template source containing `template.html`, `design.md`, `template.json`, and sibling runtime assets (`deck-stage.js` where used). Never edit files inside `templates/` when building a user's deck; always copy to the user's workspace.
- `runtime/deck-stage.js` — shared `<deck-stage>` presentation runtime.
- `scripts/build-index.mjs` — rebuilds `index.json` from `templates/*/template.json`.
- `scripts/new-template.mjs` — scaffolds a new template folder under `templates/<slug>/`.

---

## 1. The full workflow

For every deck-building request, follow this exact sequence. Do **not** skip the clarifying step or the preview step.

### Step 1 — Ask the user about occasion and mood

Before reading any template files, ask the user:

> "Two quick questions before I pick a template:
> 1. **What's the occasion?** (e.g. founder pitch, research synthesis, brand manifesto, classroom kickoff, etc.)
> 2. **What mood / vibe do you want?** (e.g. confident & punchy, quiet & literary, warm & playful, dark & moody, etc.)"

Wait for the user's answer. Do not pick yet. Even if the brief seems obvious, ask — the user's *taste* often surprises in ways no inferred brief can capture.

### Step 2 — Read `index.json` and pick 3 candidates

Read `index.json` in this skill directory. Match the user's stated occasion and mood against each template's `mood`, `tone`, `best_for`, and `formality`. **Pick three templates** whose tones genuinely fit. Make the three *different enough from each other* that the user has a real choice — e.g. don't pick three editorial templates if the brief is editorial; pick one editorial, one warmer alternative, and one wildcard that re-interprets the brief.

### Step 3 — Build a title-slide preview of each candidate

For each of the 3 candidates:

1. Read `templates/<slug>/template.html` to learn its visual system.
2. Take the **first slide only** (the cover / title slide of that template).
3. Replace the placeholder content with **the user's actual deck topic / title / subtitle / author / date** — make each preview real, not generic.
4. Save each preview as a standalone HTML file in a workspace preview folder (e.g. `previews/01-<slug>.html`, or in a subfolder per template when sibling assets differ). Copy any sibling assets the template needs (`deck-stage.js`, stylesheets, etc.) so each preview opens cleanly on its own.

### Step 4 — Open all 3 previews in the browser, send paths to user

Open each of the 3 preview files in the browser using `open <path>` (macOS). Then send the user a message like:

> "Three options to compare:
>
> 1. **<Template A>** — <one-line tone description>
>    `/absolute/path/to/previews/01-template-a.html`
> 2. **<Template B>** — <one-line tone description>
>    `/absolute/path/to/previews/02-template-b.html`
> 3. **<Template C>** — <one-line tone description>
>    `/absolute/path/to/previews/03-template-c.html`
>
> Which one feels right?"

Wait for the user to pick.

### Step 5 — Build the full deck in the chosen template

Once the user picks:

1. Copy the chosen `templates/<slug>/` folder into the user's project workspace (never overwrite the skill's copy).
2. Read `templates/<slug>/design.md` as well if you need exact token definitions or need to design new slide layouts.
3. Adapt every slide per the rules in §3 (preserve / replace / extend).
4. If the user's deck needs more slides than the template's demo holds, duplicate existing layouts to fit; if it needs fewer, drop slides from the bottom. Update all page-number labels (`NN / TT`).
5. **If a slide needs a layout the template doesn't have, design it from scratch using the template's design system** — same fonts, color palette, decorative vocabulary, spacing rhythm, and component grammar. Do not bail back to the user, pick a different template, or import a new visual language. (See §5.)

### Step 6 — Open the final deck in the browser, send the file path

Open the finished deck with `open <path>`. Send the user a message like:

> "Done. Your deck is at `/absolute/path/to/deck/template.html` — opened it in your browser.
>
> [One line about which template you picked, the tone match, and any caveats.]"

This applies to **every artifact** you produce — preview files, intermediate iterations, and the final deck. Always open it and always send the absolute path.

---

## 2. How to read `index.json`

| Field | How to use it |
|---|---|
| `mood` | Emotional adjectives. Match against the user's *feeling* keywords. |
| `occasion` | Example use cases. Soft signal, not a hard filter. |
| `tone` | Voice / personality. Match against descriptors like "playful", "serious", "literary". |
| `formality` | `low` / `medium-low` / `medium` / `medium-high` / `high`. Sanity-check against the audience. |
| `density` | How much content per slide the template holds. Match against content volume. |
| `scheme` | `light` / `dark` / `mixed`. Hard signal if the user explicitly wants light or dark. |
| `best_for` | The **feeling** + example contexts. Lead with this when narrating picks. |
| `avoid_for` | Tone *clashes* — soft warning, not a veto. |
| `slide_count` | Size of the demo deck. Hint for how many layouts the template demonstrates. |

Only read a template's full `template.html` and `design.md` once it is shortlisted.

---

## 3. Adapting a chosen template

### Always preserve (these ARE the design system)

- **Fonts.** Keep every Google Fonts import and `font-family` declaration. Never substitute.
- **Color palette.** Keep all `:root` CSS variables and color values. Never recolor.
- **Layout grid.** Keep grid columns, absolute positioning, and flex hierarchies intact.
- **Slide-level CSS classes** (e.g. `.s-toc`, `.slide--quote`, `.layout-cover`).
- **Decorative elements** — corner brackets, paper grain, geometric shapes, illustrated SVGs, hand-drawn doodles.
- **Navigation runtime** — whether `deck-stage.js`, an inline keyboard handler, scroll-snap, or static. Keep using what the template uses.

### Always replace (this is the user's content)

- **Headlines** — `<h1>`, `<h2>`, `<h3>`, etc.
- **Body copy** — `<p>`, list items, captions.
- **Numbers and stats** — placeholder values like `47%`, `2.4M`, `+142%`.
- **Names, dates, attributions** — author names, citation lines, date placeholders.
- **Section labels and chrome text** — authored placeholder tokens like `[Topic]`, `[Year]`, `[Studio]`.
- **Image placeholders** — replace placeholder blocks or `placeholder.jpg` with the user's real image **at the same dimensions**.

### Adding or removing slides

- **More slides:** Duplicate an existing slide with the most appropriate layout, replace its content, and update page-number labels (`NN / TT`).
- **Fewer slides:** Drop slides from the bottom and update page-number labels.

---

## 4. Tone-first matching

Templates have **tones**, not industries. `best_for` and `avoid_for` describe how a template *feels*, not what industry it belongs to. A confident editorial deck can carry a tech talk; a playful pastel deck can carry a finance review if the user intentionally wants to break the corporate mold.

- **Lead with `mood` + `tone` + `best_for`.** Match the *feeling* the user wants.
- **Treat `avoid_for` as a soft warning, not a veto.** The user's stated taste wins.
- **Sanity-check with `formality` and `density`** — flag mismatches (e.g. a low-formality template for a senior board presentation) to the user.
- **Don't over-fit on `occasion`.** Ask about *tone*, not *industry*.

---

## 5. Designing missing layouts (extending a template)

When a slide needs a layout the chosen template doesn't include (e.g. a comparison table or timeline), design it from scratch using the template's `design.md` and CSS rules:

- **Same fonts** — exact `font-family`, weights, letter-spacing, and line-heights for display, headings, body, and mono.
- **Same color palette** — use existing `:root` CSS variables; pick the closest existing accent rather than inventing a new hex.
- **Same decorative vocabulary** — reuse corner brackets, paper grain, doodles, rules, or geometric shapes so the slide doesn't look bare.
- **Same spacing rhythm** — match slide padding, column grids, and gutters.
- **Same component grammar** — reuse existing card/stat/list structures instead of inventing a parallel style.
- **Same chrome & navigation** — match top labels, page numbers, corner marks, and slide wrapper markup (`<section>` / `<deck-stage>` child).

Sanity test: view the new slide between two existing slides. It must visibly *belong*, never look grafted on.

---

## 6. Common pitfalls

- **Don't skip Step 1** (occasion + mood) or **Step 4** (opening 3 title-slide previews). Show, don't describe tradeoffs in prose.
- **Don't substitute fonts or recolor.** Fix broken imports instead of swapping families.
- **Don't combine layouts from different templates.** Extending one template (§5) is good; mixing two templates breaks cohesion.
- **Don't strip decorative elements** or try to "modernize" retro/stylized templates.
- **Don't forget to open every artifact** (`open <path>`) and share the absolute file path.

---

## 7. Output contract

After **every artifact** (title-slide previews, iterations, final deck):

1. Open the file in the browser with `open /absolute/path/to/file.html`.
2. Send the absolute file path on its own line in your message so it is clickable.

For the final deck, also include:
- A one-line note naming the template picked and why (the *tone match*).
- Any caveats (e.g. custom layouts designed from scratch to fit the deck).

Keep the response concise: deliver the artifact, the path, and the one-line rationale rather than narrating every step.

---

## 8. Library maintenance (optional)

If adding or editing templates inside this skill directory:

```bash
# Scaffold a new template folder with deck-stage.js
node .cursor/skills/beautiful-html-templates/scripts/new-template.mjs <slug>

# Rebuild index.json from templates/*/template.json
node .cursor/skills/beautiful-html-templates/scripts/build-index.mjs
```
