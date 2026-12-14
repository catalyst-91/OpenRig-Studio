<h1 align="center">OpenRig Studio</h1>

<p align="center">
  <b>Open-source stage rigging, lighting, PA and LED planning for Windows, macOS and Linux.</b><br>
  Plan the rig, check the structure, patch and power it, then export to your console and print the drawing set.
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="Download" src="https://img.shields.io/badge/download-latest%20release-2f6fd0?style=flat-square"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-555?style=flat-square">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-4fae6a?style=flat-square"></a>
  <img alt="No accounts" src="https://img.shields.io/badge/accounts-none-8a94a3?style=flat-square">
</p>

<p align="center"><img src="docs/images/render.jpg" alt="OpenRig Studio showing a truss rig with moving lights, line arrays and subs in Render mode" width="100%"></p>

> [!WARNING]
> OpenRig Studio is a **planning aid**. Truss tables, speaker data, LED figures and the power plan are indicative. Before anything is flown or powered, a competent rigger, structural engineer and electrician must check every figure against manufacturers' certified data and local regulations.

## Download

Get the installer for your computer from the [latest release](../../releases/latest).

| Computer | File |
|---|---|
| Windows 10 / 11 (64-bit) | `OpenRig-Studio-x.y.z-win-x64.exe` |
| Mac with Apple silicon (M1–M4) | `OpenRig-Studio-x.y.z-mac-arm64.dmg` |
| Mac with Intel | `OpenRig-Studio-x.y.z-mac-x64.dmg` |
| Linux | `OpenRig-Studio-x.y.z-linux-x86_64.AppImage` |

macOS releases use Developer ID signing and Apple notarization when configured. Without those credentials, releases contain an ad-hoc-signed Mac build that may require manual approval in **System Settings → Privacy & Security**. For a message that the app is damaged, check the downloaded disk image with `hdiutil verify`.

New to the app? Read the **[User Guide](docs/USER-GUIDE.md)**, or open **Help** inside the app (<kbd>F1</kbd>) for the illustrated version.

## What it does

The step bar runs in the order a show is built:

| | Step | Highlights |
|:-:|---|---|
| 1 | **Venue & Stage** | Shaped stages (thrust, catwalk, round, wings, risers), set pieces, picture cut-outs and backdrops, venue PDF/DXF underlays |
| 2 | **Rig Points & Hoists** | Chain motors, chain blocks, dead hangs, ground support; millimetre bridles; full rig stack per motor |
| 3 | **Truss** | Straight and round truss, five-chord F45, automatic corner cubes and individual chord mounting |
| 4 | **Lighting** | GDTF files from Downloads or manual import, plus GDTF Share search and download |
| 5 | **Audio / PA** | ~150 speakers and flying frames with frame limits, auto-splay, CoG-balanced picks, delays, octave-band audience SPL maps and stagebox output patching |
| 6 | **LED Walls** | Flown wall support planning, wall rigging, processor and cabling setup |
| 7 | **Projection** | Projector and lens library, throw and edge blends, mapping previews for walls, tables and set pieces |
| 8 | **Structural Check** | Beam analysis of every truss, a whole-rig 3D frame check with wind, guys and motor failure, hoist loads × dynamic factor, 3D heat map |
| 9 | **Patch & Power** | DMX auto-patch, automatic cable runs and a phase-ordered power plan across house circuits and 3-phase distros |
| 10 | **Visualise & DMX** | Audio-synced auto lighting preview, Art-Net / sACN input and output, built-in faders, media on LED walls |
| 11 | **Plot & Paperwork** | Plots, elevations, schedules, reports, attachment pages, preflight, revisions, crew labels and handover packages |
| 12 | **Console Export** | grandMA3, grandMA2 / MA 3D, ETC Eos, ChamSys, any MVR app, Vectorworks/Lightwright, CSV, DXF, array sheets |

Across every step:

- **Drawing:** Perspective, Top, Front, Side and Iso views with split viewports; classes, layers and saved views; snapping to grid, truss ends, chords and mounting positions; Move, Rotate, Mirror, Duplicate, Align, Distribute and Array tools; 2D plan symbols with truss section joints.
- **Checks:** impossible mounts, clearance, missing connections and clashing geometry, plus an offer to resize joined truss when you move it.
- **Lighting looks:** gobos, iris, shutters, focus, CMY/RGB mixing and gels, pan/tilt movement effects, and a hover card with universe, address, fixture number, weight and circuit.
- **Stage objects:** a library of over 150 detailed 3D models (tables, chairs, walls, instruments, backline, foldback, FOH, cameras, barriers, effects, decor and people), plus your own GLB/OBJ models.
- **Interface:** collapsible, swappable panels, a configurable view bar, rebindable shortcuts and command search.

Browse the Event Lighting, Show Technology Australia, Chauvet Professional, Martin, ACME and Astera catalogues in **Lighting → Catalogues**. **Find GDTF** searches for a downloadable fixture profile. The Truss step links to Global Truss and CLS product references and includes additional section profiles.

The LED library includes Absen PL2.9 Pro V2 and Plus V2 half and full cabinets and Event Pixels models. The **Panels** tab can create triangle and circle outlines using whole cabinets, then regenerate data and power runs. Flexible cabinet profiles include Absen Flex and Saturn-C, ROE Ruby-C and INFiLED Xmk3. Set the bend per cabinet and enter the verified curved-mount data in Custom hardware.

![Split viewports](docs/images/split-views.jpg)

Not sure where to start? **Layout Assistant** asks about the stage, truss, hoists, lights and PA, then builds a working rig.

## Help and how-to videos

- [Graphical help](docs/help/index.html) for step-by-step screen instructions and diagrams.
- [User guide](docs/USER-GUIDE.md) for reference and printable instructions.
- [Recent tutorial topics](docs/USER-GUIDE.md#recent-how-to-videos) for episodes 40–57, from automatic cable planning and stagebox patch outs to show-day review. In the separate video collection, choose **Male Australian narration → New tutorial index.html**.

![Stagebox auto-cabling preview with three amp input runs](docs/images/stagebox-auto-cable.jpg)

## Production workflows

- Mount fixtures or flown loads to a selected chord on ladder, triangle, box, round or five-chord F45 truss. The Inspector controls chord and station. See the [manufacturer’s F45 load data](https://shop.globaltruss.de/out/media/download/globaltruss/Datasheet_F45_E.pdf) for limits.
- Preview broadband, subwoofer and octave-band coverage from 31.5 Hz to 16 kHz. Import per-cabinet band data and export the active heat map as a PDF sheet.
- Run preflight, compare console patches, plan cable routes, and compare variants by patch, power, weight and entered equipment costs.
- Import PDFs or images into the titled drawing pack. Export crew installation sheets, QR labels, an offline crew view and a ZIP containing the project, linked media and reports.

## Production details

Open **Plot & Paperwork → Show paperwork → Production details** for individual rigging pick sheets, power feed diagrams, as-built measurements, venue calibration and zones, audio deployment, equipment substitution, paired cable labels, crew markup import, tour comparisons and equipment data sources.

- **Revisions** exports a marked drawing and change sheet for a selected department. **Console Compare** can reconcile a fixture model when its matching GDTF is already in the project.
- **LED Setup → Ports → Mixed cabinets & receiver map** adds cabinet sections on a shared raster and exports the mapped offsets, receiver orientation and port allocations.
- **Projection → Calibration & masks** offers grid, crosshair and blend patterns. Save a planned alignment before making site adjustments. Floating projector checks can open provisional support planning.
- **Load-in** includes temporary support notes and visual references for each step. The offline crew view accepts object-linked notes and photos for import back into the project.
- Open **Plot & Paperwork → Paperwork → Rigging Hardware Schedule** to review corners, couplers, fixture clamps, attachments and selected shackles. Enter a part number and document reference for each item, then record its review. The schedule is available in the PDF and issued show packs. Add individual shackles from **Rigging Calculator → Shackles**.
- An overloaded hoist can show a replacement in **Checks** when the existing reviewed roof point and attachment stack allow the proposed change.

## Walkthroughs and client review

- Place furniture, cameras and control equipment under **Venue & Stage → Furniture & production equipment**. Set equipment dimensions in the Inspector for your actual gear.
- Use **Stage previews** to save camera shots, enter lens and sensor dimensions, check possible obstructions or preview a scenery move. Use **Record walkthrough** while moving around the viewport or record a saved camera path. Video exports as WebM.
- Open **Tools** in the top bar (Power, cable & signal → Signal schematics; Venue & drawings → Measurements) for signal schematics and measurement imports. Signal and broadcast camera plans can be selected in the PDF pack. Measurement points appear in 3D and on the audio plan.
- Export an offline client HTML with simplified 3D geometry, saved views, design variants and object comments. Import the returned JSON under **Production details → Crew markups**.

## Show programming and renders

- **Show timeline** (Timeline button above the 3D view): load the music, then record lighting cues with fades, add waveform effects (sine, square, saw, pulse, random or a shape you draw) on fixture groups, key camera moves, moving scenery, special-effect triggers, fireworks and drone formations, and drop markers. SMPTE timecode at 24, 25 or 30 fps with a start offset, beat snapping from the tempo, and MIDI timecode chase from a console.
- **Moving scenery**: key a truss or set piece at two or more positions. Fixtures clamped to a moving truss travel with it, and **Check the move** runs the load, clamp and clearance checks at every key and in between.
- **Video export** renders the timeline frame by frame at up to 4K and saves MP4 (H.264 with the show audio). **Still** renders the view at up to 8K, with an optional long exposure that streaks beams, fireworks and drones.
- **Effects**: flames, low fog and confetti join lasers, cold sparks and CO2. Lasers bounce off mirror surfaces up to 8 times; spot beams reflect once.
- **Light levels**: a false-colour lux map on the stage floor or on faces, from each fixture's IES file (load it in the Inspector) or its beam angle and estimated output.
- **3D models**: import GLB, OBJ, FBX, COLLADA (.dae), 3DS and STL. Centimetre and millimetre files are scaled to metres.

### Articulated fixture geometry

OpenRig loads embedded GLB geometry from GDTF fixtures automatically, including named pan and tilt axes. In the Fixture Inspector, select **Built-in geometry** to use OpenRig's simplified model. Use **Sweep tilt** and **Next pixel** to check the model in the viewport. These preview controls leave the show and the live DMX output untouched.


With a fixture already placed, use **Lighting → Import geometry for matching fixtures…** to attach a GLB named after the fixture model. A node named <code>Tilt</code> rotates around its local X axis with the fixture beam. Keep the stationary housing outside that node and place the moving head under it. Add an empty <code>BeamOrigin</code> node under <code>Tilt</code> at the centre of the lens array to align the beams as the head tilts.

To light the LED meshes directly, assign zero-based <code>openRigEmitterIndex</code> values in glTF node extras. The index follows the fixture's GDTF emitter order. Use a material named <code>OpenRig Pixel LED</code> on the diode meshes inside each tagged node. OpenRig gives each segment its own colour and intensity.

- **Outdoor shows**: the real sun for the site, date and time, terrain to the horizon, and panorama or HDRI skies.
- **Fixture schematic**: every fixture from above in its live colour; drag to select a group for cues and effects.
- **Audience**: fill the seats with people for renders.

## Show operations

- **Change impact** previews a selection move or compares an alternate design. Review affected rigging, circuits, routes, broadcast shots, and paperwork before applying a move. The equipment substitution tool shows the same impact review.
- **Failure drills** simulates unavailable signal devices, supplies, LED processors and extenders. It lists offline endpoints and surviving backup paths from the planned connections without changing the show.
- **Assemblies** saves a selected rig with its internal links for reuse. On insertion, equipment IDs are remapped, and patch addresses and venue roof assignments are cleared.
- **Merge shows** reads another show copy. Include the common original for a three-way conflict check. Apply selected objects, house rig points and circuits by department.
- **Stage previews** exports a rendered storyboard from saved shots with framing details and notes. Client reviewers can open a local walkthrough video and add time-stamped, object-linked comments.
- **Signal schematics** supports arranged sheets with device blocks, rack groups and off-page connectors. Select **Signal Schematic** in the PDF pack to include all arranged sheets, each with its own title block.

## Structure, power and site planning

- **3D frame check:** the whole rig solved as one frame, so load shares through grids, joints and ground-support roofs. It covers motor and base reactions with uplift flagged, upright buckling, sag and sway, wind on truss, screens and roof canopies, tension-only guy wires with anchor ballast, and line loads along spans. Choose working loads, ANSI E1.21 or EN 13814. One-motor-failure and hoist out-of-level checks, a deflected shape in 3D, and hoist and load overview PDFs.
- **Generator and distro:** sizes the generator for running load, switch-on steps, switch-mode harmonics and chain-hoist starts, with single, dual or N+1 sets. Fuel for the show and the day, feeder sizes and volt drop to the furthest load.
- **Weather forecast:** hourly wind, gusts, direction and rain for the site on the show day (from Open-Meteo; only the coordinates and date are sent), checked against the wind plan. The worst show hour can feed the structural wind cases.
- **Tech spec and rider:** the rig's equipment list and headline figures as a PDF, and an incoming rider checked line by line against the rig or a house stock list.

## Console link, tracking and cameras

- **Console link:** pull the patch from ETC Eos over OSC and compare it with the show, and send palette and patch commands to Eos or grandMA3. PosiStageNet trackers in and out, and CITP discovery of other visualisers and consoles.
- **Focus palettes:** record, recall and update focus palettes, print focus charts with a plan, and generate grandMA3 or Eos palette commands.
- **Tracking previz:** performers on timed paths, with fixtures that follow them in 3D. The coverage check shows where followers lose a performer through steep tilt, long throw, set in the way or pan speed.
- **Broadcast cameras:** cameras with real sensors and lenses, frustums in 3D and a look-through view. Checks for LED moiré, refresh-rate banding, mains flicker and high-frame-rate PWM flicker.

## Audience safety

- **SFX safety zones:** every flame, spark, CO2 and confetti position checked for distance to the audience and a clear column overhead, and laser beam height over the audience. Zones show in 3D, with a PDF.
- **Crowd egress:** capacity against exit width with the widest exit lost, clearing time per exit, and walking distance from every seat to an exit around the stage and set. Blocked exits are flagged. Includes a distance plan PDF.

## Share it: phones, AR and VR

- **Phone field viewer:** a read-only, searchable copy of the plots, fixtures, hoists, focus and power. Share it over the local Wi-Fi with a QR code and it updates on the phones as you edit, or save it as one offline HTML file. Nothing goes to the internet.
- **AR:** save the show as USDZ for AR Quick Look on iPhone and iPad, full size on site or at tabletop scale, or as GLB for Android, Meta Quest and Blender.
- **VR:** with a PC VR headset connected, stand in the front row, at FOH, at the back of the house, on stage or at a show camera.

## Newer tools

- **Tools and Paperwork**: planning tools and issued paperwork in two separate windows.
- **Hover cards** for fixtures, speakers, LED walls and truss.
- **Kinetic arrays and automation hoists**, with a **motor cue plan** and **live load cells**.
- **Seat kills and accessible seating**, with a box-office CSV.
- **Seating sections** that fill a drawn area with tables or rows and re-flow around the stage.
- **Off-site noise** prediction with suggested fixes.
- **Carbon report** and **pixel maps** for content makers.
- **Scripts and plugins** in a sealed sandbox.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/structural.jpg" alt="Structural check with utilisation heat map"><br><sub><b>Structural Check</b>: live truss utilisation and hoist loads</sub></td>
    <td width="50%"><img src="docs/images/led-setup.jpg" alt="LED setup window with drawn data runs"><br><sub><b>LED setup</b>: drag data and power cables across the panels</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/power.jpg" alt="Power plan with distro circuits and phase balance"><br><sub><b>Power plan</b>: circuits packed by position and balanced across phases</sub></td>
    <td><img src="docs/images/plot.jpg" alt="Lighting plot preview"><br><sub><b>Plots</b>: lighting, rigging and audio plans with title blocks</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/lighting.jpg" alt="Lighting library and inspector"><br><sub><b>Lighting</b>: fixture workflow</sub></td>
    <td><img src="docs/images/rig-calc.jpg" alt="Rigging calculator bridle tab"><br><sub><b>Rigging Calculator</b>: bridles, slings, spans and steel make-up</sub></td>
  </tr>
</table>

## Features in more depth

<details>
<summary><b>Rigging maths</b></summary>

- **Truss:** 1-D beam model with a support at every hoist or tower and loads at their real stations. Corner cubes carry a hoist to every joined span; uprights carry their spans to the floor.
- **Bridles:** leg lengths, angles and tensions; apex from leg lengths and the reverse; steel make-up from stock lengths.
- **Rig stack per motor:** roof steel → attachment → motor (hook-up or climbing) → chain out and in the bag → truss attachment → truss top. Warns when chain is short or the stack too long, and adds hardware and chain weight to the load.
- **Slings:** EN 1492 / 13414 / 818 mode factors for straight, choke, basket and multi-leg hitches.
- **Speaker picks:** front and rear loads from the array's centre of gravity.
</details>

<details>
<summary><b>LED walls</b></summary>

- About 50 panels (ROE, Absen, INFiLED, Unilumin, Leyard/Vanguard, Glux, Chauvet and generic) and processors (Brompton, NovaStar, Colorlight, Megapixel), plus hanging bars, ground stacks, curve pieces and floor frames.
- Data runs are limited by pixels per port at the chosen bit depth and frame rate; power runs by the maker's link-through limit and the circuit rating.
- Totals for resolution, ports, kW, amps per phase, weight and hanging-point loads. Flown walls load the truss or hoists above them.
- PDF pages for the wall build and rigging, data cabling and power cabling.
</details>

<details>
<summary><b>Power planning</b></summary>

- Loads from GDTF files or any object's power field.
- Circuits packed by position or type up to breaker × load factor.
- Add amplifier presets or other equipment directly to the power plan. House circuits fill first, then 3-phase distros balance across L1/L2/L3. Select a distro rating and optionally switch new distros to a larger Powerlock feed after a chosen number of base units.
- A one-line schematic, phase loading and a circuit table go into the PDF.
</details>

<details>
<summary><b>Realistic view</b></summary>

Timber, plywood, dance floor, velour, metal, glass, gauze and concrete materials, soft image-based house light, shadows and haze, all generated on the computer.
</details>

## Build from source

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/catalyst-91/OpenRig-Studio.git
cd OpenRig-Studio
npm install
npm run dev        # run with hot reload
npm test           # engine tests
npm run typecheck
```

Build installers locally:

```bash
npm run dist:mac   # .dmg and .zip for Apple silicon and Intel (on a Mac)
npm run dist:win   # .exe installer (Windows, or from a Mac)
```

## Releasing

`.github/workflows/release.yml` builds Windows, macOS and Linux installers on GitHub's runners and publishes a GitHub Release whenever a version tag is pushed:

```bash
git tag v0.5.0
git push origin v0.5.0
```

Installed copies check for new releases on launch and every 4 hours. Builds that support in-app installation download in the background and offer **Restart to update** once the update is ready. Ad-hoc-signed Mac builds show **Download Mac installer**. Quit OpenRig, open the downloaded DMG and replace the existing app in Applications.

Configure all five Mac secrets together to publish a Developer ID-signed, notarized installer. The release checks the bundle signature in either mode and validates the notarization ticket when configured.

| Secret | Purpose |
|---|---|
| `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD` | Developer ID Application certificate |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisation (needed for Mac auto-update) |
| `WIN_CERT_PFX_BASE64`, `WIN_CERT_PASSWORD` | Removes the Windows SmartScreen warning |

The repository must be **public** for installed copies to see new releases without a token.

## Drafting and venue surveys

- **Drafting** opens arrangement previews, bulk equipment editing, theatre and table seating, a reusable GLB/OBJ library, and show templates. **Find** can frame or isolate objects by name, patch, circuit, layer or rig point.
- **Drawing sheets** in Plot & Paperwork lay out scaled views (1:20 to 1:500) with named crop areas, per-view classes, layers and legends, section cuts and elevations. Dimensions, labels and data tags attach to objects and follow them. One area can be spread across several sheets. Save a layout for reuse or include the sheets in the PDF pack.
- **Worksheets & labels** build live tables of fixtures, rigging, power, cables or equipment with filters, grouping and an editable column list. Edits go straight into the model. The same tables can be placed on sheets, and label legends set what each view shows.
- **Truss shop drawings** flatten a position into an annotated drawing with its real mounting stations, motors, loads and warnings, and renumber units in plan, 3D and paperwork together.
- **Resource browser** searches show, personal and shared team libraries of symbols, assemblies and 3D models. The **symbol editor** draws separate plan, front, side and 3D representations with insertion and attachment points and custom record fields. Imports are previewed before anything is replaced.
- **Linked drawings & clashes** checks linked DXF and PDF references for newer files and previews changed lines, layers and rig points before updating. The origin is kept if the file moves. Updating never moves the rig. Changed house points need confirming again. Clash checks against chosen layers can be filtered by object, layer and recent changes.
- **Venue survey** captures location pins, measurements, photos and open items. Compare visits, assign crew leads, export by work area and log show-day changes against drawing objects.
- **Revisions** can overlay the earlier and current locations. **Restore points** keeps five local snapshots, including checkpoints before supported imports and bulk drafting edits.
- **Import CAST Vivien** in Venue & Stage opens an ASCII DXF scene export as a scaled, layered reference. Supported 3D linework and face edges retain elevation. OpenRig equipment can be placed against the reference. Native Vivien project files and fixture patch data require a separate workflow.

## Issuing a show

Open **Issue show pack** in Plot & Paperwork. Enter a new revision and select the drawing pages. The ZIP includes the stamped PDF set, crew view, MVR, fixture CSV, an issue manifest and the show-day change log if present. The issue panel flags exports for reissue when their source inputs change.

Use **Substitute equipment** in Tools to compare a fixture, speaker or LED panel swap before applying it. The preview checks DMX, power, weight and relevant rigging or cabling changes. Use **Align** next to an imported drawing to fit three reference pairs and inspect the residual errors.

The **Console round-trip review** in Console Export compares MVR and patch CSV/TSV. MVR carries focus point names and coordinates. CSV can carry fixture focus assignments through a Focus UUID column. Review and apply individual changes before updating the drawing.

**Print-scale proof** generates a separate A3 or A4 sheet at the specified scale. It checks the drawing footprint against the available space and includes a 100 mm calibration line for printing at Actual Size.

## Crew planning

Open **Tools → Crew planning**. Set-out sheets report baseline offsets and diagonals, and compare entered readings against tolerance. Changeover compares versions or temporary work states and orders tasks by prerequisite. Commissioning tracks fixture, PA, LED and projection checks and flags them for review after relevant changes.

Cable takeoff uses routed 3D distances, slack, stock lengths and entered connectors to make a cable order. Layered review exports a PDF with toggleable department and venue layers. Use a PDF reader with layer controls and print the individual department sheets for scaled work.

Venue rebooking moves the show to a saved venue template in an unsaved copy. Fit-through checks use entered opening dimensions and rectangular load envelopes. Sightlines flag sampled seats with blocked target views. Temporary work states store object positions and support overrides separately from the master drawing.

## Equipment specifications

Open **Tools → Show data → Equipment specs** to compare the figures used in the project with the current catalogue. Fixtures, truss, speaker cabinets and frames, LED panels and their associated hardware retain their saved figures. Import a revised GDTF to compare matching fixture definitions. Review the changes to weight, power, rigging and patch before accepting. Acceptance creates a restore point and adds an entry to the project’s revision history. For older shows, the first snapshot uses the figures available when the project is opened.

Placed and imported fixtures get their power and weight looked up in the background, once per product. The order is the verified catalogue (`src/renderer/src/library/db/verifiedSpecs.json`), then the manufacturer's own product page or spec sheet (Robe, Martin, ETC, CHAUVET Professional, GLP and Ayrton, sending identifiers only), then GDTF. Each figure keeps its source document, page, label, supply voltage and retrieval date. Missing values are filled automatically. Figures that disagree, possible variant mix-ups, and changes to values already in the show wait for review. Unknown figures stay unknown. To rebuild the catalogue from an equipment seed snapshot, run `node scripts/ingest-equipment-seed.mjs <seed.json>`.

**Tools → Show data → Truss and hardware data** holds manufacturer records for truss, corners, couplers, clamps, base plates, shackles, staging, slings, chain hoists and ground support towers, with a source for every figure. Ratings are stored per load case and are never turned into general member strengths. Load tables for Eurotruss FD32 to FD34, Prolyte X30, H30, H40V and S52V, and Global Truss F14 to F44P can rate a simple span once its published conditions are confirmed. The 3D frame check stays an estimate while any rating, joint or restraint is unresolved.

To rebuild the catalogue, edit `scripts/data/structural-records.json` and run `node scripts/ingest-structural.mjs <seed.json>` (Node 22.13 or newer). It validates every record, lists duplicate codes, conflicts and changes since the last version, and writes nothing if a record is invalid.

## Project layout

```
src/main        Electron main process: files, PDF printing, Art-Net/sACN, GDTF Share, autosave, updater
src/preload     safe bridge exposed to the UI as window.api
src/renderer    React UI
  engine/       beam, rigging maths, joints, analysis, power, LED, patch checker, acoustics, auto-optimise
  library/      truss, hoists, speakers, fixtures, rigging hardware, LED panels, GDTF parsing, underlays
  export/       plots, reports, PDF set, MVR / MA2 / Vectorworks / CSV, DXF, array sheets
  panels/       workflow steps, inspector, assistant, calculators, power, LED setup
  views/        3D viewport, meshes, set pieces
docs/           user guide, in-app help, screenshots
tests/          vitest engine tests
```

## Contributing

Issues and pull requests are welcome. Corrections to equipment data (weights, power, frame limits, link-through limits) are especially useful; please include a link to the manufacturer's data sheet.

Before opening a pull request, run `npm run typecheck` and `npm test`.

## Licence

[MIT](LICENSE). Free to use, change and share. There are no accounts and no licence codes.

Equipment names and trademarks belong to their owners. The data is gathered from public specifications for planning use only.

## Layout and field coordination

- **Tools → Linked layout** keeps screens centred, holds side offsets and can resize a straight truss with a stage. Link mounted fixtures with **Space fixtures along their chord**, then use **Preview changes** to check the new positions before applying.
- **Rig Points & Hoists → Compare roof pairs** models direct motor pairs using reviewed house points. Enter the truss centreline trim and compare reactions, roof demand, chain out and utilisation. Confirm the selected points and rigging with the venue.
- **LED Setup → Ports → Mixed cabinets & receiver map → Export cabinet map & numbered pattern** saves a CSV and JSON map plus a test pattern at the output raster size. Black areas represent gaps or unused pixels. Match the map in the processor software.
- **Tools → Crew planning → Load-in route** lets you click out waypoints over a scaled venue underlay, link them to the fit-through checks and export a route sheet.
- **Show paperwork → Production details → Crew markups** exports an offline HTML markup pack. Crew select an object, attach a note or photo and return the JSON report. Review the report before adding its selected entries to the show’s review queue.

### Change review and show-day checks

- **Issued packs → Compare with last issue** opens an interactive overlay and shows which outputs to review before reissuing. The baseline is saved with new issues.
- **Venue survey → Drawing discrepancies** compares point labels, locations, heights and ratings on two aligned plans. Confirm revised point data individually and recheck existing motor positions.
- **Crew planning → Commissioning** steps through fixtures, LED circuits, speaker checks and projection. Record results and assign follow-up. **Build & strike** saves temporary scene views and their crew instructions, with a PDF page per stage.
- **Substitute equipment** previews fixtures, speakers, LED walls and projector/lens combinations. Enter projector body dimensions, installed mass and maximum draw to compare the placed units.
- **Problem snapshots** saves a cropped plan or the current 3D viewport around selected objects. Export its sheet or include it in offline crew and client reviews.

### Show-day desk and console updates

- **Issue board** tracks production findings, crew notes and snapshots with an owner and status. Unresolved blockers also appear in preflight.
- **Sign-off** records each department lead against a new issued pack. Design changes reopen the relevant departments, and tracked blockers prevent sign-off.
- **Operator sheets** export a station's signal connections, power feeds, patch, startup instructions and fallback actions.
- **Dependencies** traces a drawn source through signal links, power circuits and LED processors or extenders. Shared upstream points are highlighted when both paths depend on them.
- **Show modes** captures scenery positions and display content for rehearsal, doors, show and reset. Preview each mode before applying it. Mounted displays retain their physical positions.
- **Data sources** shows installed values, overrides and critical missing data. Record the manufacturer document and revision. Changes to the recorded values reopen review.
- **Import MVR → Preview updates to existing fixtures** opens the field-by-field comparison. The console update preview also accepts patch CSV or TSV. A position update that is off an existing mounted chord stays pending until the mount is resolved in the drawing.

### Auto-cabling and stagebox patch

- **Tools → Cable routes → Auto cable existing connections** drafts cable runs from a mounted truss, a patched DMX universe, a distro's assignment, the amp inputs on one side of the stage plan, or existing signal links. Choose a placed source where needed, preview lengths and warnings, then apply. Re-running a group updates generated runs and keeps manual and edited runs.
- **Audio / PA → Stageboxes and amp patch** places analogue snakes, digital stageboxes, console output devices and amp racks. Set the rack input count and optional channel labels. Patch individual outputs or fill available outputs automatically from a chosen starting port.
- **Stagebox Patch Outs** lists physical outputs, signal names, amp inputs, cable IDs, stock lengths and spares. Export from the audio tool as PDF or CSV, or include the sheets in the PDF paperwork pack. Digital transport links are drawn separately from line-level XLR runs.

### Interpreting venue drawings

Under **Venue & Stage → Import PDF / DXF**, use **Choose PDF set** to load related venue sheets together. **Interpret venue drawings** reads searchable labels and supported CAD vector symbols for rig points, lighting bars, PA, projectors and screens. Confirm the scale using a printed scale bar or a known drawing dimension, align the sheets, then review and add locations. Manually mark symbols on scans or drawings with unfamiliar graphics. House rig points require an individually confirmed height and load rating.

**Seating and stage set → Build the scene from this sheet** turns a confirmed plan into a 3D room in one step. It builds the walls and the stage (600 mm high unless a height is printed on the sheet). It places realistic banquet chairs and dressed round, oval, trestle and cocktail tables where the drawing shows them, all drawn as instanced meshes, so 1,000+ chairs stay smooth. It also adds a lectern with a presenter on the stage. Chairs face their table, or the stage. The importer also reads printed ceiling, grid, stage and screen heights, point loads, symbol legends, and DXF layers named for walls, doors, seats and the stage. Export DWG files to DXF first.

The drawing picker recognises supported Vectorworks `.vwx` and CAST Vivien `.vvn` headers. It can open the source in the associated app and find a matching PDF, ASCII DXF or MVR companion export. For supported Vectorworks files, **Convert with Rodeo** can generate the DXF locally and open the layer and units preview. For Vivien, use a companion export.

Install the [standalone Rodeo CLI](https://github.com/rodeobuild/rodeo/blob/main/cli/README.md) separately with `npm install -g @rodeo.build/cli` (Node 22+). In OpenRig, select your VWX, click **Choose installed Rodeo** and select `@rodeo.build/cli/dist/rodeo.mjs` under the folder reported by `npm root -g`. Then click **Convert with Rodeo**. Review the size and layer list before importing. The DXF origin is kept by default for Rodeo imports. Use a companion export if the converter cannot read a file. Use MVR when you need compatible fixture and GDTF data.

Related venue sheets are classified separately. Elevations supply screen dimensions, fixture schedules supply reviewable patch candidates, and distro patches can supply the physical outlet-to-phase map while keeping the power plan sorted by phase. Outline-only schedules, universe tables and DMX cable counts can be read with local text recognition on macOS. Historical load verification is retained as supporting paperwork.

### Optional OpenRig Production Models

Open **My 3D models → OpenRig Production Models**. Select **Index local ZIP** for the supplied archive, or select **Download pack**. OpenRig downloads both release assets automatically, verifies each part, and joins them into one ZIP. The alternate server field accepts a direct ZIP link or an HTTPS folder URL ending in a slash. OpenRig verifies the archive before adding its searchable file index to the local library. Keep the ZIP at the registered location. OpenRig installers contain only the small index and checksum.

Use **Show ZIP** to find the archive. Extract it with your ZIP tool, and keep multipart RAR files together when unpacking them. SketchUp source models can be exported as GLB or OBJ and added with **Import model**. SketchUp plug-ins are provided as original files for SketchUp.

The single ZIP exceeds GitHub Releases’ per-file limit. With redistribution permission, upload both `.zip.part01` and `.zip.part02` files to the separate `production-models-v1` release. Keep it a prerelease so it stays separate from app updates. To use another host, set `OPENRIG_MODELS_PACK_URL` to the direct ZIP URL or the parts folder URL in the build environment or GitHub repository Actions variables. The source archive requires no Git commit or release asset.
