# ADR-084 — Light by default, and one sidebar system

**Status:** accepted (Eyad, 2026-12-11: "the white theme is the standard, dark is something I can switch to"; "there is no consistent spacing, and the sidebar is very bad inside and out")

**Changes:** design system §2.1 (themes follow the system preference) for the Studio; ADR-080's sidebar; ADR-083's active-page marker.

## Context

The Studio followed the operating system's theme, so anyone on a dark Mac saw the dark Studio first. The sidebar had grown piece by piece: rows of different heights, a workspace switcher and an agent label that looked unrelated, a marker bar on the edge, and the same workspace switcher repeated in the settings top bar.

## Decision

- **Light is the standard theme.** The boot script in `apps/studio/index.html` pins `data-theme="light"` unless the person chose dark (`wakeel-studio-theme`). The system preference no longer decides. Screenshot tests pin the theme they shoot the same way.
- **One sidebar system** (`apps/studio/src/styles.css`, "Sidebar"):
  - a quiet grey column (`--bg-subtle`) beside the canvas;
  - every row 36 px on the 4 px grid, the same padding and gap;
  - groups with a 12 px label and one gap between them;
  - the workspace switcher and the open agent as matching white cards;
  - the active page as a white raised row (hairline, `--shadow-node`) with a turquoise duotone icon, no edge marker and no glow;
  - collapsed, every row is the same 40 px square.
- The settings top bar shows where you are ("Settings") instead of a second workspace switcher; the unused `WorkspaceSwitcher` is removed.

## Consequences

Dark stays one click away in the account menu and is remembered. The tokens' `prefers-color-scheme` block still serves the other apps (the public site, the demo page).
