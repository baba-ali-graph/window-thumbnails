# PRD: Window Thumbnail Panel — GNOME Shell Extension

**Version:** 1.0  
**Target GNOME Shell:** 44, 45, 48, 49 (primary), 50  
**Last Updated:** 2026-04-05

---

## 1. Overview

A GNOME Shell extension that renders live, interactive thumbnails of all open windows in the current workspace as a collapsible side panel. The panel anchors to the left or right edge of the primary monitor and slides in/out either via keyboard shortcut or by hovering the screen edge — similar to Stage Manager's gesture, but without window grouping.

---

## 2. Goals

- Show a stable, always-current list of live window thumbnails for the active workspace.
- Allow quick activation and window switching without entering the Activities overview.
- Stay out of the way: hidden by default, revealed on demand with smooth animation.
- Be fully keyboard and pointer accessible.
- Clean up completely on disable (mandatory for GNOME Extensions review).

---

## 3. Non-Goals

- Window grouping (not Stage Manager).
- Multi-workspace thumbnail browsing.
- Drag-to-reorder windows.
- Floating/detachable panel.
- System tray or panel bar integration.

---

## 4. Functional Requirements

### 4.1 Panel Visibility

| ID   | Requirement |
|------|-------------|
| F-01 | Panel is hidden off-screen at startup; zero visible footprint when inactive. |
| F-02 | Panel slides in when the user presses the configured keyboard shortcut. |
| F-03 | Panel slides in when the pointer enters a configurable hot-zone strip (≤ 4 px wide) at the configured screen edge. |
| F-04 | Panel slides out when the pointer leaves both the panel and the hot-zone strip, after a configurable grace delay (default 400 ms). |
| F-05 | Pressing the keyboard shortcut while the panel is visible slides it out. |
| F-06 | The slide-in/out animation uses `Clutter.AnimationMode.EASE_OUT_QUAD` (in) and `EASE_IN_QUAD` (out), duration 250 ms. |
| F-07 | While the panel is visible it does not steal keyboard focus from the active window. |

### 4.2 Window Thumbnails

| ID   | Requirement |
|------|-------------|
| F-10 | Each open, non-skip-taskbar window on the active workspace gets exactly one thumbnail entry. |
| F-11 | Thumbnails are live: they reflect the actual window pixel content in real time via `Clutter.Clone`. |
| F-12 | Thumbnail width fills the panel width minus padding; aspect ratio is preserved from the real window. |
| F-13 | Below each thumbnail a single-line label shows the window title, truncated with an ellipsis if too long. |
| F-14 | Clicking a thumbnail activates (raises + focuses) the corresponding window. |
| F-15 | Hovering a thumbnail highlights it with a configurable accent border. |
| F-16 | The currently focused window's thumbnail is highlighted with a distinct "active" accent. |

### 4.3 Window Ordering

| ID   | Requirement |
|------|-------------|
| F-20 | Thumbnails are sorted in a **stable** order based on window creation sequence (ascending `Meta.Window` ID or internal stable key). |
| F-21 | Order does NOT change when windows are focused, moved, resized, or minimized. |
| F-22 | When a new window opens it is appended at the end of the list. |
| F-23 | When a window closes its thumbnail is removed; remaining order is unchanged. |
| F-24 | Minimized windows remain in the list (thumbnail may show last painted frame). |

### 4.4 Workspace Awareness

| ID   | Requirement |
|------|-------------|
| F-30 | When the active workspace changes, the panel rebuilds its window list for the new workspace. |
| F-31 | If the panel is visible during a workspace switch it remains visible and its content updates. |
| F-32 | Windows that are sticky (on all workspaces) appear in every workspace's list. |

### 4.5 Configuration

| ID   | Requirement |
|------|-------------|
| F-40 | Panel side: `left` or `right` (default: `right`). |
| F-41 | Panel width: 180–400 px (default: 256 px). |
| F-42 | Panel background opacity: 0–100 % (default: 85 %). |
| F-43 | Keyboard shortcut for toggle (default: `<Super><Shift>w`). |
| F-44 | Auto-hide grace delay: 0–2000 ms (default: 400 ms). |
| F-45 | Show window title label: on/off (default: on). |
| F-46 | All settings are exposed in the extension Preferences window (prefs.js). |

---

## 5. Non-Functional Requirements

| ID   | Requirement |
|------|-------------|
| NF-01 | The extension must not cause visible frame drops during normal desktop use when the panel is hidden. |
| NF-02 | `Clutter.Clone` sources must be invalidated on window close to prevent GPU resource leaks. |
| NF-03 | All signals connected in `enable()` must be disconnected in `disable()`; all chrome widgets destroyed. |
| NF-04 | Compatible with Wayland (primary) and X11 (GNOME ≤ 49 only; dropped in 50). |
| NF-05 | `metadata.json` declares `shell-version: ["44", "45", "48", "49", "50"]`. |
| NF-06 | The codebase uses only public GNOME Shell / GJS APIs; no monkey-patching of private functions. |
| NF-07 | No copyrighted code is copied; all logic is written from scratch using published API documentation. |

---

## 6. Architecture

### 6.1 File Layout

```
window-thumbnail-panel@uuid/
├── metadata.json
├── extension.js          # Main extension entry point
├── panel.js              # SlidingPanel class
├── thumbnailItem.js      # Per-window thumbnail widget
├── windowTracker.js      # Workspace/window signal management
├── prefs.js              # Preferences UI
├── stylesheet.css        # St widget styling
└── schemas/
    └── org.gnome.shell.extensions.window-thumbnail-panel.gschema.xml
```

### 6.2 Module Responsibilities

#### `extension.js`
- Exports `WindowThumbnailPanelExtension extends Extension`.
- `enable()`: instantiates `WindowTracker` and `SlidingPanel`, registers the keybinding via `Main.wm.addKeybinding`.
- `disable()`: removes keybinding, destroys tracker and panel, disconnects all signals.

#### `panel.js` — `SlidingPanel`
- Owns the `St.BoxLayout` chrome widget added via `Main.layoutManager.addChrome`.
- Positions itself off-screen at startup based on the configured side.
- Exposes `show()` / `hide()` methods that drive `actor.ease({...})` animations.
- Creates the invisible hot-zone `St.Widget` at the screen edge to capture pointer enter events.
- Manages the auto-hide timer (`GLib.timeout_add`) triggered when the pointer leaves.
- Contains a `St.ScrollView` wrapping a vertical `St.BoxLayout` that holds `ThumbnailItem` children.

#### `thumbnailItem.js` — `ThumbnailItem`
- A `St.BoxLayout` (vertical) holding:
  - A fixed-size `Clutter.Clone` sourced from `metaWindow.get_compositor_private()`.
  - An `St.Label` with the window title.
- On `button-press-event`: calls `metaWindow.activate(Clutter.get_current_event_time())`.
- On `enter-event` / `leave-event`: adds/removes a CSS hover class.
- Exposes `destroy()` that nulls the clone source reference.

#### `windowTracker.js` — `WindowTracker`
- Connects to `global.workspace_manager` signals: `active-workspace-changed`.
- Connects to the active workspace's `window-added` and `window-removed`.
- Re-wires workspace signals whenever the workspace changes.
- Connects to `global.display` `notify::focus-window` to track the active window.
- Fires callbacks: `onWindowAdded(metaWindow)`, `onWindowRemoved(metaWindow)`, `onWorkspaceChanged()`, `onFocusChanged(metaWindow)`.

### 6.3 Key Design Decisions

**Stable ordering via `Meta.Window` ID**  
`Meta.Window.get_id()` returns a monotonically increasing integer assigned at window creation. Sorting by this value gives creation-order stability across focus changes. New windows always get a higher ID and thus append naturally.

**Live thumbnails via `Clutter.Clone`**  
Each thumbnail wraps the window's `Clutter.Actor` (obtained via `metaWindow.get_compositor_private()`) in a `Clutter.Clone`. The shell compositor continuously repaints the source actor; the clone reflects those repaints with no polling. The clone's allocation is fixed to the thumbnail slot; the source is not resized.

**Hot-zone strip**  
A 4 px wide, full-height `St.Widget` (reactive, transparent) is placed at the configured edge (`affectsInputRegion: false` so it does not block window input). Its `enter-event` triggers `panel.show()`. Because it does not steal mouse input from windows, it only fires when the pointer truly reaches the edge.

**Grace timer for auto-hide**  
On `leave-event` of both the panel and the hot zone, a `GLib.timeout_add` starts. If the pointer re-enters either before the delay expires, the timer is cancelled. This prevents flickering on fast mouse crossings.

**Version compatibility layer**  
A thin `compat.js` (or inline guards) abstracts the two breaking differences:
- GNOME ≤ 48: use `Meta.Rectangle` directly.
- GNOME 49+: use `Mtk.Rectangle` (imported conditionally).
- GNOME ≤ 49: X11 window types may appear; filter `Meta.WindowType.DESKTOP`, `DOCK`.
- GNOME 50: `easeAsync()` available but `ease()` still works; no change needed.

---

## 7. UX Design

### 7.1 Panel Anatomy (right-side example)

```
┌─ monitor right edge ──────────────────┐
│                            [hot zone] │  ← 4 px strip, invisible
│                         ┌────────────┐│
│                         │ ╔════════╗ ││
│                         │ ║ live   ║ ││  ← Clutter.Clone
│                         │ ║ thumb  ║ ││
│                         │ ╚════════╝ ││
│                         │ Window A   ││  ← St.Label
│                         │ ╔════════╗ ││
│                         │ ║        ║ ││
│                         │ ╚════════╝ ││
│                         │ Window B   ││
│                         │    ...     ││
│                         └────────────┘│
└───────────────────────────────────────┘
```

- Panel background: dark semi-transparent (`rgba(0,0,0,0.85)` by default).
- Active window thumbnail: 2 px accent border (GNOME accent color via `@accent_color` CSS variable where available, fallback `#3584e4`).
- Hovered thumbnail: lighter border or background tint.
- Title label: single line, `font-size: 0.8em`, overflow ellipsis.

### 7.2 Animation Sequence

**Slide in (right panel):**
1. Panel starts at `x = monitor.x + monitor.width` (fully off right edge).
2. `actor.ease({ x: monitor.x + monitor.width - panelWidth, duration: 250, mode: EASE_OUT_QUAD })`.

**Slide out (right panel):**
1. `actor.ease({ x: monitor.x + monitor.width, duration: 250, mode: EASE_IN_QUAD, onComplete: () => { /* nothing needed */ } })`.

Left side mirrors symmetrically (start at `x = -panelWidth`, target `x = 0`).

---

## 8. Signal & Lifecycle Reference

| Signal | Source | Handler |
|--------|--------|---------|
| `active-workspace-changed` | `global.workspace_manager` | Rebuild thumbnail list |
| `window-added` | `Meta.Workspace` (active) | Append new `ThumbnailItem` |
| `window-removed` | `Meta.Workspace` (active) | Remove matching `ThumbnailItem` |
| `notify::focus-window` | `global.display` | Update active-window highlight |
| `enter-event` | hot-zone widget | Cancel hide timer, call `panel.show()` |
| `leave-event` | hot-zone widget | Start hide timer |
| `enter-event` | panel `St.BoxLayout` | Cancel hide timer |
| `leave-event` | panel `St.BoxLayout` | Start hide timer |
| `button-press-event` | `ThumbnailItem` clone | Activate window |
| keybinding | `Main.wm` | Toggle panel |

All handler IDs are stored and disconnected in `disable()`.

---

## 9. Settings Schema (summary)

```xml
<key type="s"  name="panel-side">          default "right"         </key>
<key type="i"  name="panel-width">         default 256 (min 180, max 400) </key>
<key type="i"  name="background-opacity">  default 85 (0–100)      </key>
<key type="as" name="toggle-shortcut">     default ["<Super><Shift>w"] </key>
<key type="i"  name="hide-delay-ms">       default 400 (0–2000)    </key>
<key type="b"  name="show-title">          default true             </key>
```

---

## 10. Preferences Window (prefs.js)

Built with `Adw.PreferencesPage` and `Adw.PreferencesGroup` (GNOME 45+ Adwaita pattern):

- **Panel** group:
  - Side: `Adw.ComboRow` → "Left" / "Right"
  - Width: `Adw.SpinRow` (180–400)
  - Show title: `Adw.SwitchRow`
- **Behavior** group:
  - Keyboard shortcut: `Adw.ActionRow` with a shortcut label + capture button
  - Background opacity: `Adw.SpinRow` (0–100)
  - Auto-hide delay: `Adw.SpinRow` (0–2000 ms)

---

## 11. Compatibility Matrix

| Feature | GNOME 44 | GNOME 45 | GNOME 48 | GNOME 49 | GNOME 50 |
|---------|----------|----------|----------|----------|----------|
| ESM imports required | No | Yes | Yes | Yes | Yes |
| `Meta.Rectangle` | Yes | Yes | Yes | No (→ Mtk) | No (→ Mtk) |
| `Clutter.ClickAction` | Yes | Yes | Yes | No (→ Gesture) | No |
| `easeAsync()` | No | No | No | No | Yes |
| X11 support | Yes | Yes | Yes | Yes | No |
| `Adw.PreferencesPage` | Yes | Yes | Yes | Yes | Yes |
| Extension class pattern | Optional | Required | Required | Required | Required |

---

## 12. Out-of-Scope / Future Considerations

- Per-monitor panels (secondary monitors).
- Configurable thumbnail spacing and corner radius.
- Drag-to-reorder (would break stable-ID sort guarantee).
- Window close button on thumbnail hover.
- Search/filter bar within the panel.
- GNOME 43 and earlier (ESM not supported; too much divergence).



chilling Aleppo niceties