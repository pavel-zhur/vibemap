# The vibemap format (`.vmap`)

A map as text, made for git: one node per line, nested by indentation, each with its id.
One change on the map is one small change in one place of the file, so diffs are readable
and each node can be staged on its own.

```
vibemap: 1
direction: side
- Кто что решает ^root
  - Проблема ^k3f9a1
    direction: 0
    grow: down
    note: |
      Две строки
      заметки
    - То спрашивают о мелочах ^p0x2
    - Агенты искажают ^p0x3
      comment:
        - Главное ^c1
          - деталь комментария ^c2
  - Цель ^q7a1
    freeChildren:
      - сбоку ^f1
arrows:
  - решает ^a1
    from: p0x2
    to: q7a1
summaries:
  - ^o1
    parent: root
    start: 0
    end: 0
    kind: outline
```

**Lines.** The first line is `vibemap: 1` (the format's version). Then the map's own fields
(`direction`: `left`, `right`, `side`, `down`, `up`), then the root node, then the sections
`arrows:` and `summaries:`. Indentation is two spaces per level.

**A node** is `- <text> ^<id>`. Its fields follow, one per line, one level deeper, then its children.
A text that starts or ends with a space, starts with `"` or `^`, or has a line break is written as a
JSON string (`- "two\nlines" ^id`); an empty text leaves the id alone (`- ^id`). A line written by
hand without `^id` gets an id when the map is saved.

**A field** is `name: value`. A value is plain text when it reads unambiguously, otherwise JSON
(numbers, `true`/`false`/`null`, quoted strings, objects and lists on one line). Text of several lines
is a block: `name: |` and the lines one level deeper.

**Nodes inside a node's fields** are written as nodes under the field's name: `comment:` holds one
node (a callout above the node, with children of its own), `freeChildren:` holds a list (children of
the second kind). Each of them is a node like any other: its own line, its own id.

**Items of a section** (arrows, summaries; an outline around a subtree is a summary with
`kind: outline`) are `- <label> ^<id>` with their fields under them.

**Order.** Nodes and items keep the map's order. A node's fields come in a fixed order (`direction`,
`grow`, `tree`, `expanded`, `branchColor`, `style`, `tags`, `icons`, `hyperLink`, `image`, `note`, …, then any
other field by name, then the fields holding nodes). Writing the same map always gives the same text.

**Left out:** what only says how the map is shown — the theme (each editor follows its own
surroundings), and defaults (`expanded: true`, empty lists, empty notes).
