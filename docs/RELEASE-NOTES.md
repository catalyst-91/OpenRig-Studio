# OpenRig Studio 0.7.0 — Smart Production Design

## New in this release
- Offline Quick Start for indoor/outdoor venue dimensions, stage, existing house rig, stock and available power.
- Smart Production Design in the main editor, with editable project variants, manual changes and locks preserved.
- Inventory-aware truss assembly and joining of compatible sections, adaptive spans, and explicit unassembled stock when a complete layout cannot be proposed.
- Lighting populated onto valid truss chord positions with focus targets, plus clearly flagged unmounted/unpowered concepts when infrastructure is missing.
- Ground or flown PA selection; confirmed line-array frames, trim, audience-based aiming and preliminary splay; geometry-based subwoofer layout comparison.
- Smart LED Creation in both entry points: conventional layouts, portal, staggered, angled wings, skyline columns, steps, fan, depth and creative exploration.
- Offline interpretation of supported written design briefs, furniture and audience layouts, infrastructure, power, audio/network/DMX routing, and company stock reservation.
- System, light and dark themes.

## Verification
491 automated tests and 12/12 native desktop steps on Linux and Apple Silicon macOS passed for Smart Test 2. The release pipeline rechecks TypeScript, tests and builds for Windows, macOS and Linux and verifies release assets before publication.

## Important limitations
OpenRig is a preliminary planning aid, not a certified rigging, electrical, acoustic, or egress design. Truss joining is geometric; confirm compatible rated connectors, load data and support design. Flown PA proposals currently require confirmed compatible line-array flying frames. Sub placement estimates geometric coverage, not phase/DSP or room modes. The text interpreter runs offline using rules, not a general-purpose LLM. Review every unresolved check with qualified personnel before use. If Apple Developer ID and notarization are not configured, macOS DMGs are manual downloads rather than automatic updates.
