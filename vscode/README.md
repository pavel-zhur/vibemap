# Vibemap

Opens `.vmap` files — mind maps kept as text — as maps.

- **Edit** the map: click a node to select it, double-click to edit its text; right-click for everything else.
  Saving, undo and the dirty marker are VS Code's own: the map edits the file's text.
- **Changes against git** are drawn on the map, like a diff of a document:
  added nodes are green, removed ones are struck through where they were,
  an edited text shows the old text struck through before the new.
  Dashed means not staged, solid means staged.
- **Each change has its own buttons** — hover a changed node (or select it):
  `+` stages just that node, `↺` reverts just that node, `−` unstages it.
  Arrows, summaries and the map's own settings are listed in the bar at the top, with the same buttons.
- **Open as Text** (the button in the editor's title bar) shows the file itself; **Open as Map** returns.

The format is described in `editor/FORMAT.md` of the vibemap repository.
The map is drawn by Mind Elixir (MIT, see `LICENSE.mind-elixir`).
