# Auto Design Wizard (development)

Start from Auto Design Wizard on the welcome screen, top toolbar or command search. The existing Layout Assistant is unchanged. Select a saved venue or enter rectangular/L-shaped site dimensions, stage size, available truss sections, fixed house trusses, lighting and focus points, audio inventory, audience layout, and available independent electrical feeds. Generate a review, then open in the normal editor and save an ordinary .orig project. Site feed limits live with the project. The wizard does not need an online model.

## Review before installation

This is preliminary planning. It uses compatible inventory joins and stock-adapted spans, heuristic fixture placement and aiming, ground or confirmed-frame flown PA concepts, approximate room grids, and native analysis and sightline tools. Incomplete structures are shown as unassembled stock; missing hanging stations can produce explicit unmounted fixture concepts. Unplaced stock and seats are reported rather than silently substituted. Verify actual truss joints, supports, mounting hardware, structural loads, wind, ballast, anchorage, electrical protection and upstream supply independence, accessibility and egress. A generic clamp or distro profile is not an approval. Unknown demand is not zero demand. Unassigned equipment is listed and left without a power allocation.

Lighting, audio, audience and power can be regenerated separately. Locked and manually modified generated objects are retained. Review retained connections and cable routes; for major changes to the stage or support structure, start a new design. Power planning is bounded by entered feeds: a 3-phase feed requires a matching selected distro profile; no overflow feed is invented. Cable routes from generated distro positions are indicative estimates only. Existing native power, cable, structural, focus, plot, paperwork and audio tools remain available.

Settings → Interface → Appearance supports system, light and dark palettes. Some specialised visualisation surfaces intentionally remain dark.

Future expansion: manufacturer-approved roof system presets, arbitrary polygon/site boundaries, validated clamp catalogue and moving-light envelope optimisation, more event presets, coherent acoustic prediction and further route/coverage optimisation.

## LED inventory & creative layouts

The Equipment step accepts actual cabinet model, panel inventory, height (maximum rows) and optional processor. Conventional layout generates a single native wall per model. **Creative LED Design** offers split portal, asymmetric offset walls, angled wings, multiple towers, stepped skyline, fan planes, layered depth and creative explorer mode. It uses separate ground-supported native cabinet grids, limits the geometry to the stage and available cabinet counts, and leaves excess stock unplaced. Each wall remains editable in the LED setup panel. Native LED data and power planning are reused. Creative shapes are proposals, not an assertion that any arrangement is structurally approved. The optional power-fit pass shrinks generated cabinet grids or omits unassigned new devices while reporting the changes. Locked and existing objects are protected.

Event presets set a starting audience arrangement and focus targets (conference, gala, concert or classroom). The wizard supports theatre, standing crowd, banquet, cocktail and classroom layouts; all are editable in the existing scene.

## Smart LED in the normal editor

Open **LED Walls → Smart LED Creation** (or search Smart LED Creation in the command palette). Choose an existing deck, including a rotated or offset deck, or enter a custom placement area. Enter cabinet inventory and choose conventional or creative design, then preview and add the native walls as one undoable operation. Existing objects and the original project settings remain unchanged. The draft offsets walls to avoid known scenic boxes and leaves a wall out if there is no clear candidate position. It also reports power estimates and native sightline/conflict review. Final placement, bracing and electrical services still require review.
