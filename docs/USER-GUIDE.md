# OpenRig Studio – User Guide

This guide is for people using the app. For the illustrated, clickable version, open **Help** in the app (the **?** button or <kbd>F1</kbd>), or open [`help/index.html`](help/index.html) in a browser.

> **Safety:** OpenRig Studio is a planning aid. The truss tables, speaker data, LED panel figures and power plan are indicative. Before anything is flown or powered, a competent rigger, structural engineer and electrician must check every figure against the manufacturers' certified data and local regulations.

![OpenRig Studio with a rig loaded](images/lighting.jpg)

## Contents

1. [Install](#install)
2. [Your first rig](#your-first-rig)
3. [The main window](#the-main-window)
4. [The workflow](#the-workflow)
5. [LED walls](#led-walls)
6. [Power planning](#power-planning)
7. [Rigging maths](#rigging-maths)
8. [Render modes](#render-modes)
9. [Views, layers and drawing tools](#views-layers-and-drawing-tools)
10. [Beams and lighting looks](#beams-and-lighting-looks)
11. [Show timeline and renders](#show-timeline-and-renders)
11. [Stage objects library](#stage-objects-library)
12. [Keyboard](#keyboard)
13. [Files, autosave and other apps](#files-autosave-and-other-apps)
14. [Troubleshooting](#troubleshooting)

## Install

| Computer | Download | First launch |
|---|---|---|
| Windows 10 / 11 | `OpenRig Studio-x.y.z-win-x64.exe` | Run it. If SmartScreen says *Windows protected your PC*, click **More info → Run anyway**. |
| Mac, Apple silicon (M1–M4) | `…-mac-arm64.dmg` | Drag the app to Applications. Ad-hoc releases may require approval in **System Settings → Privacy & Security**. |
| Mac, Intel | `…-mac-x64.dmg` | As above. |
| Linux | `…-linux-x86_64.AppImage` | `chmod +x` it, then run it. |

Not sure which Mac you have? Apple menu → **About This Mac**: "Chip: Apple M…" is Apple silicon, "Processor: Intel" is Intel.

The app is free. There are no accounts and no licence codes.

## Your first rig

![Start screen](images/welcome.jpg)

1. On the start screen, click **Layout Assistant**.
2. Enter the stage size in millimetres. Fields accept maths, e.g. `12000-600`.
3. Click **Next** through truss, hoists, lighting and PA, then **Build**.
4. Open **Structural Check** to see the truss and hoist loads.
5. Open **Plot & Paperwork → Export PDF set…** to print the drawings.

![Layout Assistant](images/assistant.jpg)

## The main window

![Annotated main window](images/lighting.jpg)

| Area | What it's for |
|---|---|
| **Top bar** (left) | New, open, save, import, undo/redo, Layout Assistant, Rigging Calculator |
| **Search** | <kbd>⌘/Ctrl K</kbd>: any command, step, fixture number or object |
| **Render mode** | Plan, Shaded, Render, Realistic |
| **Step bar** | The ten steps, colour-coded by trade, with a green dot when done |
| **Left panel** | Libraries and tools for the current step. Pick, then click in the view to place |
| **View bar** | Cameras, move/rotate, labels, beams, heat map, measure, snap |
| **Inspector** (right) | Properties of the selection. With several selected, edits apply to all |
| **Checks** | Live warnings: overloads, unconnected objects, DMX clashes, power limits |

## The workflow

The tabs along the top run in the order a show is built. Each tab is colour-coded by trade and gets a tick once it's done.

| Step | What you do |
|---|---|
| 1 Venue & Stage | Name the show and build a shaped stage (rectangle, thrust, catwalk/B-stage, round, wings, risers). Add set pieces (risers, ramps, stairs, arches, flats, columns, drapes, masking, gauze) and import pictures as cut-outs, flats or backdrops. Add LED walls. Import a venue PDF or DXF to trace over. |
| 2 Rig Points & Hoists | Place chain motors, manual chain blocks, dead hangs or ground support. Bridle points to the millimetre. Set roof attachment, motor, chain and truss attachment for every point at once. |
| 3 Truss | Lay horizontal runs or uprights. Where truss ends meet at a corner you're asked whether to add a corner cube, and it's joined automatically. |
| 4 Lighting | Search local GDTF files or sign in to GDTF Share to download profiles. Select a fixture, then click in the view. |
| 5 Audio / PA | About 150 speakers and flying frames from L-Acoustics, d&b, Meyer, JBL, Martin Audio, Adamson, NEXO, RCF, Coda, EV, Outline and others, with frame limits (max boxes, extension bars, stack height, WLL). Line arrays with auto-splay, front/rear picks balanced to the centre of gravity, delay times from measured positions, and an approximate SPL map. |
| 6 LED Walls | Add walls, plan a dedicated truss and motors, and configure data and power runs. |
| 7 Projection | Place projection screens and calculate lens fit, throw distance and projector overlaps. |
| 8 Structural Check | Beam analysis of every truss (bending, shear, deflection, reactions), hoist loads × dynamic factor, a 3D heat map, and a check for anything in the air that isn't connected. |
| 9 Patch & Power | DMX auto-populate and a checker that warns before a universe overflows. The power plan works from house circuits and/or 3-phase distros, adding distros as each fills. |
| 10 Visualise & DMX | Drive the rig from Art-Net/sACN (external or same-computer consoles), or from the built-in faders. Show an image, video, camera, NDI/Syphon (via virtual camera) or a window on LED walls. |
| 11 Plot & Paperwork | Lighting, rigging, audio plots and elevations. Editable or template title blocks with your logo. Pick pages from a checklist (3D views included) and export a PDF set. |
| 12 Console Export | grandMA3, grandMA2 / MA 3D, ETC Eos, ChamSys MagicQ, any MVR app, Vectorworks/Lightwright, CSV. DXF and array sheets for Soundvision, ArrayCalc, MAPP and EASE Focus. |

In **Visualise & DMX**, choose **Start auto preview** to run beam movement, colour and pixel chases, optional strobes, CO₂ bursts, haze and fog using the equipment in the rig. Adjust the tempo and switch each effect on or off. The sequence runs locally in the visualiser and sends no DMX. The lower-right corner shows viewport FPS and total system CPU use.

Select a hazer, fogger or CO₂ unit to edit its preview output and plume settings. Open **Room haze** in the Inspector to set room volume and clearing half-life. Haze builds as effects run and clears after they stop.

Choose **Computer audio** and click **Follow audio BPM** to follow music playing on the computer. Select **Audio input / loopback device** to use an interface or a virtual audio input. Auto Preview uses its manual tempo while it listens for a steady beat.

In **Lighting → Special FX**, place a unit and use **Special FX patch** in its Inspector to create a fixture ID, patch universe and address, and enter the channel layout or import the manufacturer’s GDTF. Set wattage in **Power**. The FX patch is included in the console exports and PDF patch report.

When changing a truss length, choose whether connected trusses should follow the adjustment. To move a joined run individually and let the resize checker close its gap, clear **Move the whole connected structure**.

Turn off **Include in PDF paperwork** on an object or uncheck it in the **Objects in paperwork** list in the PDF export window. Structural and power calculations still account for that object. The viewport’s **Focus points** switch affects editing visibility only.

New to it? Use **Layout Assistant**. It asks about the stage, truss, hoists, lights and PA, then builds a working rig with balanced PA picks and rig stacks on every motor.

| | |
|---|---|
| ![Venue & Stage](images/welcome.jpg) **Venue & Stage** | ![Rig points](images/rigging.jpg) **Rig Points & Hoists** |
| ![Truss](images/truss.jpg) **Truss** | ![Lighting](images/lighting.jpg) **Lighting** |
| ![Audio](images/audio.jpg) **Audio / PA** | ![Structural](images/structural.jpg) **Structural Check** |
| ![Patch](images/patch.jpg) **Patch** | ![Power](images/power.jpg) **Power plan** |
| ![Visualise](images/realistic.jpg) **Visualise & DMX** | ![Plot](images/plot.jpg) **Plot & Paperwork** |

## LED walls

- **Flown wall support:** Choose **Add flown wall** to plan a dedicated truss and motors. You can use reviewed house points or enter a provisional roof height. Check the proposed support in **Structural Check**.
- **Venue rig points:** Import a venue PDF or DXF and review any detected candidates. Select the points you want to use and enter the venue-confirmed maximum load and roof height for each. Reopen the review from **Rig Points & Hoists**.

- **Database:** about 50 panels (ROE, Absen, INFiLED, Unilumin, Leyard/Vanguard, Glux, Chauvet, generic…) with pixels, weight, max/average power and link-through limits; processors (Brompton, NovaStar, Colorlight, Megapixel); hanging bars, ground-stack frames, curve pieces and floor frames.
- **LED setup window** (Inspector or LED Walls step): pick panel, processor, bit depth, frame rate, mount and rigging, then **drag data and power cables across the panels** to set each run. Fill by columns/rows does it for you.
- **Run limits:** data runs are limited by pixels per port at the chosen bit depth and frame rate (e.g. 10-bit cuts a NovaStar port to half), and by any receiver limit; power runs by the manufacturer's link-through limit and the circuit rating. Over-limit runs, skipped panels and long jumpers are flagged.
- **Totals:** resolution, ports and processors, kW and amps per phase, weight (panels + rigging + cable), hanging points and loads per bar — flown walls put their load onto the truss or hoists above in the structural check.
- **PDF:** *LED Wall Build & Rigging*, *LED Data Cabling* and *LED Power Cabling* pages appear in the export list once a screen has panel data.

![LED setup window](images/led-setup.jpg)

## Projection

1. Open **Projection** and select **Add projection screen**. Set the screen width and height in the Inspector.
2. Select a projector and lens, or choose **Custom projector** and enter the native raster and the lens’s throw ratio range. Enter the lens-to-screen distance and choose front or rear projection.
3. Set the projector rows and columns. Enter overlap as a percentage of one projected image. The calculator shows the throw range, which lenses fit, spacing, overlaps in metres and pixels, and the canvas before cropping.
4. Turn on **Beams** to see the planned coverage in 3D. Select **Projection Plan** in the PDF export to include the schedule.

For mapping, select an existing wall, deck, or set piece and choose **Map front** or **Map from above**. **Add overhead table** creates a tabletop target with the projector pointing down. Use **Choose image** or **Load video** for the 3D preview, or **Test grid** to check coverage. Horizontal and depth/vertical offsets move the whole projector layout relative to the target.

Throw and blend calculations use a flat reference plane with matching, perpendicular projectors. The preview projects onto the target's geometry, so the image changes with surface depth. For show setup, calibrate masks, warp and edge blends on the projector or media server. Check the manufacturer's lens tables for exact focus and placement limits.

## Individual truss chords

Choose **Global Truss F45 five-chord** in Truss for the 400 mm profile with a bottom centre chord. Select a fixture or flown load and choose the truss, chord and station under **Truss chord mounting** in the Inspector. Ladder, triangle, box and ring profiles expose their own chord options. Mounts follow truss moves and rotations and appear on the fixture schedule.

The F45 profile is for layout. Use the [manufacturer’s table](https://shop.globaltruss.de/out/media/download/globaltruss/Datasheet_F45_E.pdf) to verify clamp fit, local chord loads and allowable spans. The beam model does not assess chord capacity or torsion.

## Show preflight, revisions and handover

- In **Plot & Paperwork**, open **Show paperwork**. Findings combine structural, DMX, power, media, and projection checks. Select a finding to open the relevant step and, where possible, select the affected object. The PDF export window also includes the preflight checklist.
- Save named comparison points in **Revisions**. Compare the current show with a saved revision to see added, removed, moved and repatched equipment. Revisions are comparison records. Use a separate project file if you need to restore an earlier layout.
- **Handover** creates a ZIP with the OpenRig project, linked media and available fixture profiles in use, a PDF of plans and equipment schedules, and a preflight report. It also includes a comparison against the last saved revision when available. Extract the whole ZIP before opening **Show.orig** and keep the assets folder beside it.

In the projection Inspector, open **Calibration & masks** for numbered test patterns, per-projector image offsets and crop masks. **Export test patterns** saves one full-raster PNG per projector and a CSV of the offsets and masks. Apply those settings on the projector or media server.

## Cable routes, stock, variants and crew paperwork

- Open **Tools → Cable routes**. Name the cable and its endpoints, enter slack, cable stock sizes and the applicable run limit, then add waypoints. **Draw waypoints in 3D** links equipment you click or adds floor points. Set waypoint height in the route editor for risers and drops. Choose truss end A or B where needed. Stock selection uses one continuous cable. The schedule includes text for both ends.
- In **Pick list**, enter spare quantities, stock counts and unit estimates. A blank stock field stays unknown. Export the complete pick list or known hire shortages as CSV.
- In **Variants**, create an alternative from the current layout. Switching preserves edits to the previous variant. Compare power, flown weight, patch and entered unit estimates in the table, or choose a variant for detailed changes. Stock and unit prices are shared.
- In **Crew & labels**, generate installation sheets for trusses, LED walls, PA and projection positions. For stickers, assign case names to group equipment. Lighting labels show fixture ID, position, universe and address. Choose an A4 layout and print at actual size. Turn on cable labels to print both ends.
- Drag the vertical dividers to resize the panes. Double-click a divider to reset it. In top or 3D view, drag truss, motors, speakers, set pieces, focus points or downloaded fixtures from the left pane into the drawing.

## Building a room from a venue drawing

- Import the PDF or DXF under **Venue & Stage → Import PDF / DXF**, open **Interpret venue drawings** and confirm the scale.
- In **Room and stage**, check the traced room (blue) and stage (orange). If the stage isn't found, click inside it on the sheet. The stage is 600 mm high unless the sheet prints a stage height. Change it before adding.
- In **Seating and stage set**, click **Build the scene from this sheet**. It builds the walls, the stage, and every chair, round, oval, trestle and cocktail table where it is drawn. It also adds a lectern with a presenter on the stage. Chairs face their table, or the stage in theatre rows.
- Options: set chairs around round tables drawn without them; chrome, gold or black chair frames; leave out the presenter. You can also add seating, or the lectern, on its own.
- Furniture goes on the **Venue furniture** layer. Hide it to clear the floor. Click any chair or table to move it. A selected piece is drawn on its own, and the rest stay instanced, so 1,000+ chairs orbit smoothly.
- Click a round or trestle table to see its **Seating** in the Inspector:
  - Use − and + (or type a number) to set how many chairs it has.
  - The first chairs go on the far side from the stage, so guests look across the table at the show. More chairs work round both sides, and the seat with its back to the stage is filled last. A trestle fills its far side, then the ends, then the stage side.
  - **Move with table** groups the chairs, so they move and turn with the table and are deleted with it.
  - **Re-set chairs towards the stage** lays them out again after the table or stage moves.
  - Clicking a chair shows which table it belongs to.
- Printed heights (ceiling, grid, stage, screen) and loads (*SWL 1t*, *500 kg each*) fill the matching fields. A legend or symbol key on the sheet teaches the importer what each symbol means. For a DWG, export it to DXF first. A DXF with layers for walls, doors, seats and the stage is read layer by layer.

### What the importer reads from a sheet

- **Title block**: client, event, venue, room, seating style, PAX, designer, crew chief, drawn by, dates, sheet number, paper size and printed scale. It is shown in **Interpret venue drawings**, and **Use for this project's title block** copies it into the project (existing entries are kept). Labels drawn as outlines are read with on-device text recognition on macOS.
- **Scale**: dimension lines (each dimension stops at its arrowheads), scale bars, ratios (*1:200 @ A3*), US architectural scales (*1/4" = 1'-0"*), and the title block's SCALE value. Numbers in the title block (PAX, job numbers, dates) are never read as dimensions. When nothing is printed, banquet rounds with a ring of chairs give the scale (10 seats means a 1.8 m round). Rows of chairs give it too, if the title block says it is a seating layout.
- **PAX check**: the chairs found are compared with the PAX in the title block.
- **Rigging point schedules**: tables headed POINT NAME / X DIM / Y DIM / LOAD are read into named points with offsets in metres and loads in kg (pounds are converted).
- **Image sheets**: JPG and PNG drawings can be imported too. Their text is read in tiles at high accuracy (macOS).

## Venue templates, imported paperwork and crew check-offs

- In **Venue & Stage**, save a venue template with its drawings, rig points, stage pieces, access notes and reviewed date. When adding it to a show, choose whether to apply its house circuits and voltage, then confirm the venue details for the new show.
- Under **Plot & Paperwork**, use **Import paperwork** for PDFs and images. Choose which imported pages to include in the PDF checklist. The filename becomes the drawing name. Multi-page sources keep their source page numbers as well as the pack’s sheet numbers. Export Word and spreadsheet documents to PDF first.
- In **Crew & labels**, turn on **Print offline QR codes**. A phone can read the short equipment details directly from a label. Open the crew HTML file and search by fixture, case or cable, or paste the QR text for the full entry.
- In **Load-in**, build a starter sequence or add your own checks. Assign departments, positions and prerequisites. Open checks appear in preflight and handover. The offline crew file supports device-local check-offs and can download a check-off record. The desktop project keeps its own checklist.
- Use **Compare console patch** in **Console Export** to review an incoming MVR or CSV. Accept individual fields or apply a checked group together. CSV files need a Fixture ID column and can include Previous Fixture ID, Mode, Position, Universe, Address, and X/Y/Z columns with explicit metre or millimetre units.

## Frequency-specific SPL mapping

In **Audio / PA**, set the audience X and Y limits and listening height, then enable **Show SPL map**. Choose broadband, subwoofers, or an octave band from 31.5 Hz to 16 kHz. Use **Map source** to isolate a cabinet or array. Use a fixed colour scale when comparing bands.

Select a speaker and open **Octave-band data** to enter or import a CSV with octave centre, SPL at 1 m, and optional horizontal and vertical −6 dB beamwidths. Without supplied band data, OpenRig uses catalogue maximum SPL and generic band estimates. The map estimates direct sound. Room reflections, room modes, and phase interference are outside this model.

The heat map appears in 3D and on the **Audio plan** preview. Include **Audience SPL Map** in PDF export to print the active band with its legend.

## Stage details and drawing checks

- **Draping** includes masking legs, borders, backdrops, split travellers and gauze. Set the finished opening, drop and cloth fullness. **Furniture** includes generic presets and supports importing preset JSON. Use **Save preset JSON** for the format.
- **Lighting → Special FX** places atmospheric effects and passive pyrotechnic markers on the plan. Use the manufacturer specifications to verify mains draw.
- In the **Checks** pane, choose errors, warnings or both. Turn on **On drawing** to mark affected objects. Click a finding to focus the view. Enable **Drag objects** in the view toolbar to move unlocked objects directly.
- Moving-head placement uses a clearance estimate based on fixture dimensions and available pan/tilt attributes. Confirm the full movement envelope against the manufacturer’s data.
- Projection screens can use a fixed frame or a motorised casing. Choose ground legs, EasyFly, rated frame eyes or applicable wall/ceiling brackets. Enter the installed screen weight and confirm the attachment ratings and pick positions.
- To combine separated LED sections, use **LED Setup → Ports → Use controller from** on each secondary wall. Configure shared processor count and ports on the canvas. Use the pixel gaps and section offsets to build the content raster and verify it in the controller software.
- When you import a venue PDF, the scale is read from dimension labels, scale bars and printed ratios (on macOS, outlined text is read too). The drawing review shows the detected scale, its confidence and its source dimension as a green line. Click **Confirm scale**, pick another reading with **Use this**, or measure a known dimension yourself. An AV, FOH or sound control box on the sheet becomes a row of clothed production desks for the consoles.
- The SPL map can show a single array or all sources, including an LF view with omni or approximate cardioid subs. Auto-splay uses the audience distances and discrete cabinet angles when available. Confirm the final deployment with manufacturer prediction data and on-site measurements.

## Console focus positions

Select a fixture to see its patch, wattage and circuit at the top of the Inspector. A proposed power-plan circuit is listed separately from a circuit written to the fixture. Assign fixtures to focus points in **Lighting**. **Console Export** can write focus points and aiming links into MVR, or export a CSV of stage XYZ coordinates and the fixture IDs assigned to each focus. For grandMA3, export a Position command sheet and choose the first empty Position preset slot. Review the command blocks, verify XYZ mode and the MArker space in a copy of the show, and confirm each target in 3D before storing it.

## Images for renders

Select a screen, projection target, or set piece and click **Choose image** in the Inspector. Drop an image into the preview, browse for a file, or reuse an image shown under **Project and recent images**. Click **Apply image** when the preview shows the artwork you want. New still images are saved inside the project so they travel with the file. Video sources still use their original files.

In **Venue & Stage**, **Choose set picture** uses the same picker to make a cut-out, flat, or backdrop from artwork.

## Power planning

- **Load figures** come from the fixture library, GDTF files (PowerConsumption), or the **Power** field on any object. **Spec** opens a web search for the manufacturer's sheet.
- **LED walls** use a panel type (built-in list, or your own figures) and are worked out as cols × rows. Power is at max or average draw; the panel weight also sets the wall's flown weight.
- **Circuits** are packed by position (truss) or fixture type, up to the breaker rating × load factor (80 % by default).
- **House power:** venue circuits are filled first.
- **3-phase distro:** choose a profile and optionally set a larger Powerlock profile for overflow. The plan lists outlets in L1, L2, L3 order. A 12-outlet unit has four planned positions per phase. Unused positions show as **Spare**, and current limits can require another distro before all outlets are assigned. Match the chart to the label and phase layout of the actual unit.
- **Equipment loads:** use **Add amp** for passive PA or **Add equipment load** for gear outside the drawing. Set quantity and mains draw using the manufacturer’s figures for the intended operating conditions.
- **Write circuits to fixtures** puts the circuit name on each fixture for the schedule.
- **PDF:** tick **Power Plan** in the PDF export to add a one-line schematic, phase loading and a circuit-by-circuit table.

## Rigging maths

- **Truss:** a 1-D beam model with supports at every hoist or tower and real loads at their stations. Corner cubes carry a hoist over the corner to every joined span, and uprights carry their spans to the floor.
- **Bridles:** leg lengths, angles and tensions; apex height from leg lengths and the reverse; steel make-up from stock lengths.
- **Rig stack per motor:** roof steel → roof attachment (beam clamp, round sling or wire-rope basket, STAC) → motor closed height (hook-up or climbing) → chain out and chain left in the bag → truss attachment (choke, basket, spanset, truss hanger) → truss top. It warns when the chain is too short or the stack too long, and adds hardware and full chain weight to the load on the structure.
- **Slings:** EN 1492/13414/818 mode factors for straight, choke, basket and multi-leg hitches.
- **Span tables:** UDL and centre, third, quarter and fifth-point loads, for simple, continuous and cantilever spans.
- **Speaker picks:** front/rear pick loads from the array's centre of gravity, with **Balance picks to CoG**.

![Rigging Calculator](images/rig-calc.jpg)

## Render modes

![Render mode](images/render.jpg)

- **Plan**: flat top view for drawing.
- **Shaded**: the fast everyday view.
- **Render**: beams, haze and gobos for checking focus and coverage.
- **Realistic**: materials, soft house light, shadows and haze. **Haze** and **House** sliders sit in the view bar. Everything is generated on the computer; nothing is downloaded.

### Smooth 3D on any computer

On first launch the app profiles the CPU, memory and GPU and picks a quality tier. While you work it watches the frame rate, stepping quality down or back up to stay smooth.

## Upright stability, ballast and ground support roofs

- Select an upright (a ground-support tower or a goalpost leg) to see **Stability** in the Inspector. It finds the direction the upright would tip in and shows the factor against overturning (1.5 is needed). It counts cantilevered arms on the head, a 2.5 % notional sideways load and, outdoors, wind on the upright, its beams and any screens.
- When the factor is too low, it offers fixes worked out from the shortfall:
  - Ballast on the base plate.
  - An outrigger or rear truss with ballast tied off at its end, on the side away from the tip. This is only offered when the floor behind is clear, so a wall close behind rules out a big rear structure.
  - A tie-back to the wall at height, with the horizontal pull it must take.
  - A wider base.
- **Place it** adds the ballast and outrigger on the **Ballast** layer. Placed ballast counts in the check straight away.
- **Layout Assistant → Hoists → Supported by → Ground support roof** builds towers to the floor on base plates, with a corner block on each head. The truss lines become roof beams between the blocks, side beams tie the heads together, and there is an optional roof canopy. Check every tower's stability, and outdoors use the supplier's wind and ballast tables.
- These figures are planning guidance. Have the final structure checked by a competent person.

## Views, layers and drawing tools

![Split viewports](images/split-views.jpg)

- **Views:** Perspective, Top, Front, Side and Iso (`1`–`5`). `V` cycles single, side-by-side, stacked and quad layouts. Click a pane to make it active.
- **Classes** separate rigging, lighting, audio, video, staging and venue architecture. **Layers** are your own groups. Each can be hidden or locked from the layers button on the view bar or in **Venue & Stage**.
- **Saved views** keep the camera, render mode, haze and visible layers and classes.
- **Snapping:** grid, truss ends, centres, truss chords and fixture mounting positions (every 250 mm on the lower chords, clear of couplers). `S` toggles object snaps.
- **Transform tools** (`T`): Move, Rotate, Mirror, Duplicate, Align, Distribute and Array (linear, grid, polar).
- **2D symbols** (`Y`): in the Top view, truss shows chords, lacing and section joints; fixtures show a plan symbol and aim line.
- **Truss sizing:** move a joined truss and OpenRig offers to resize the spans joined to it, or close a small gap. Choose Resize, Ignore, Always or Never. The Inspector shows the stock-section make-up.
- **Geometry checks** flag mounts past a truss end, objects inside decks or below the floor, truss through solid set, crossing or clashing truss, gaps, missing connections and low headroom.
- **Interface:** Settings → Interface & shortcuts swaps or collapses the side panels (`[` and `]`), picks the view-bar buttons and rebinds keys.

![Layers and classes](images/layers-classes.jpg)

## Show timeline and renders

Click **Timeline** above the 3D view to open the show timeline under it.

1. **Load audio…** puts the music on the top track with its waveform. It is saved inside the project file. Set the tempo under the show settings (click an empty part of the editor) to snap to beats.
2. Set the fixtures' looks in the Inspector or Programmer, then click **+ Cue** to record the selected fixtures (or all of them) at the playhead. Drag the cue's grip to set its fade.
3. **+ Effect** adds a waveform effect on the selected fixtures. Choose the parameter (intensity, pan, tilt, colour or zoom), shape, speed, size, spread and order. Draw on the graph to make your own shape.
4. **+ Camera** keys the current perspective view; the camera glides between keys while playing and in renders.
5. **+ Move** keys the selected truss or set piece where it stands. Move it, go later in the show and key it again. Select a key and click **Check the move** for loads, clamps and clearances along the way.
6. **+ Trigger** fires the selected effect units (lasers, sparks, CO2, flames, low fog, confetti) for a set time. **+ Firework** and **+ Drones** add shells and drone formations, edited on the right.
7. **Space** plays and pauses. **Preview** shows the timeline in the scene; **Edit** shows the fixtures' own settings for programming. The radio button chases MIDI timecode.

**Render video** renders the timeline one frame at a time at up to 4K and saves an MP4 with the show audio. It is slower than real time but never drops frames. **Still** (above the 3D view) saves the view at up to 8K; give it an exposure time to streak moving light like a long camera exposure.

### Light levels and reflections

Under **Visualise → Light levels**, tick **Show the lux map** to colour the stage floor (or a vertical plane at face height) by illuminance. Load each fixture type's IES file from the Inspector (**Photometrics → Load IES…**) for real photometrics; without one, OpenRig uses the beam angle and an estimated output. The map is direct light only: it does not account for shadows or bounce light.

Tick **Mirror surface** on any set piece to reflect beams from its largest faces: laser beams bounce up to 8 times, spot beams once.

### Outdoor shows

Under **Venue & Stage → Outdoor event**, tick **Real sun for the site and date** and enter the latitude, longitude, date, UTC offset and the compass direction the audience faces. You get a warning when a low sun sits behind the stage. **Surroundings** adds terrain to the horizon and a panorama or HDRI sky.

### 3D models

Import GLB, OBJ, FBX, COLLADA (.dae), 3DS or STL models from **My 3D models**. Files drawn in centimetres or millimetres are scaled to metres; check the size in the Inspector.

## Beams and lighting looks

![Gobo beams](images/beams-gobos.jpg)

Select one or more fixtures. The Inspector has **Colour mixing** (CMY/RGB and gels), **Beam shaping** (gobo, spin, iris, focus and shutters) and **Movement** (circle, sweep, tilt, fan, ballyhoo). Use Render or Realistic mode with haze to see beams. Hover over a fixture to see its universe, address, fixture number, weight and circuit. `I` turns this off. In split view, movement plays in the active pane.

![Hover info](images/hover-card.jpg)

## Stage objects library

![Stage objects library](images/stage-library.jpg)

Over 150 detailed 3D models: tables (including a dressed table for ten), seating, walls and architecture, instruments and backline (drum kit, grand piano, amps, double bass, harp, marimba), foldback wedges and side-fills, FOH and control desks, barriers, effects, cameras, decor and people for scale. Open it in **Venue & Stage → Stage details** or from the command palette. Click to place (it finds a clear spot), or drag into the view. Chandeliers and mirror balls start hung at height.

**My models:** import your own GLB (with embedded textures) or OBJ files from SketchUp, Blender, Vectorworks or a manufacturer. They're kept on this computer and placed like any other item.

## Keyboard

![Command palette](images/palette.jpg)

| Keys | Action | Keys | Action |
|---|---|---|---|
| `⌘/Ctrl K` | Command palette | `F1` | Help |
| `⌘/Ctrl S` | Save | `⌘/Ctrl O` | Open |
| `⌘/Ctrl Z` | Undo (`Shift` to redo) | `⌘/Ctrl D` | Duplicate |
| `W` / `E` | Move / rotate | `1`–`5` | 3D / Top / Front / Side / Iso |
| `F` | Frame selection | `M` | Measure |
| `L` | Labels on/off | `H` | Heat map on/off |
| Arrows | Nudge by the snap step (`Shift` ×10) | `Page Up/Down` | Trim up/down |
| `Delete` | Delete selection | `?` | All shortcuts |
| `V` | Cycle split layout | `T` | Transform tools |
| `I` | Fixture hover info | `B` | Beams on/off |
| `Y` | 2D symbols | `S` | Object snaps on/off |
| `[` / `]` | Hide step panel / inspector | `/` | Command search |

Single-key shortcuts can be rebound in **Settings → Interface & shortcuts**.

Number fields accept arithmetic, e.g. `12.2/2` or `6000+290/2`.

## Files, autosave and other apps

Projects save as `.orig` files. Double-click one to open it.

### Autosave and recovery

The app autosaves every 2 minutes (configurable) and keeps the last 10 copies. If it didn't close cleanly, the next launch offers to recover.

### Data sources and closed formats

- **Local GDTF files:** the Lighting step searches Downloads, its OpenRig GDTF subfolder and the app cache. Use **Import .gdtf** for files elsewhere.
- **Powered by GDTF.** Sign in with your own [GDTF Share](https://gdtf-share.com) account. Credentials are stored encrypted on this computer only.
- **Vectorworks `.vwx`:** Choose the file in the drawing picker. To convert supported files locally, install Rodeo separately, select its `dist/rodeo.mjs` using **Choose installed Rodeo**, then click **Convert with Rodeo**. Check the layers, units and drawing origin. If conversion fails, choose a companion DXF, PDF or MVR export.
- **AutoCAD `.dwg`:** Export DXF or PDF first.
- **CAST Vivien `.vvn`:** Open the design in the associated app and load a companion export.
- **NDI / Syphon:** use NDI Webcam / Syphon Virtual Webcam (or OBS virtual camera) and pick it as a camera source on the screen.
- **Soundvision / ArrayCalc / MAPP / EASE:** these have no open import format. Use the DXF (venue geometry) and the array sheet (positions, trims, angles, delays).

## Multiple LED walls and port assignments

- In **LED setup**, use **Duplicate wall** for a matching screen or select an existing target screen. **Copy cables from** transfers its data runs, power runs and cut-outs between walls with the same panel grid. **Mirror left/right** reflects the layout as viewed from the front and keeps each run’s panel order.
- Open **Ports** to choose a compatible extender and quantity. **Auto-assign** fills primary outputs first, then assigns secondary returns if enabled. Select any output to edit the assignments, including leaving a port unconnected. The LED Data Cabling PDF lists the outputs and shows any warnings.
- Assignments are local to each wall. Confirm processor and extender uplinks, fiber compatibility, and failover routing in the manufacturer’s software before connecting multiple walls to a shared processor.
- Open **Custom hardware** to enter a hanging bar, flying frame, ground support or floor frame. **Export JSON** saves a reusable OpenRig hardware file. Import it on another wall with the matching mount type. Include the actual weight and verified load limits.

New catalogue references include [ROE Jet](https://www.roevisual.com/en/jet), [INFiLED GXmk2](https://www.infiled.com/series/big-led-video-wall-rental-for-events-gxmk2-series/), [digiLED digiTILE MAX](https://www.digiled.com/digiLED_digiTILE-MAX_SERIES.pdf), [YES TECH MG7S Pro](https://www.yes-led.com/uploads/MG7Sseriesbrochure_Mar2023_YESTECH_1701916465.pdf), [Chauvet RB-F50CM](https://chauvetprofessional.com/product/rb-f50cm/) and [Ground Stack Kit](https://www.chauvetprofessional.com/wp-content/uploads/2024/06/Ground_Stack_Kit_UM_Rev2.pdf).

## Round truss and speaker frame picks

- In **Truss**, select a truss section, trim and upstage position, then enter a centreline diameter under **Round truss**. Round truss and catalogue profiles marked **Layout geometry only** require separate load analysis.
- In **Audio / PA**, select the array and frame. Choose **Single motor** or **Dual motor** and enter the permitted fore/aft hole offsets for that configuration from the frame drawing. **Use suggested frame positions** picks the nearest entered hole for a single motor or the widest pair that brackets the estimated centre of gravity for dual motors. The Inspector shows the resulting stage coordinates. Check the hole combination and resulting loads in manufacturer rigging software.

Catalogue references for recent additions: [ROE Vanish V8T](https://www.roevisual.com/en/products/vanish-8-touring?language=en), [ROE Vanish MKII](https://www.roevisual.com/uploads/files/Product%20File/Vanish/vanish-mkii-brochure-june-17-2024.pdf), [Chauvet Ovation Rêve F2](https://chauvetprofessional.com/product/ovation-reve-f2/), [Chauvet Ovation Rêve P2 IP](https://chauvetprofessional.com/product/ovation-reve-p2-ip/), [JBL SRX906LA](https://jblpro.com/en/site_elements/jbl-professional-specifications-srx906la-spec-sheet), [JBL SRX910LA](https://jblpro.com/en-US/products/srx910la.html), [JBL SRX928S](https://jblpro.com/en-US/site_elements/srx928s-spec-sheet), [Milos M290](https://www.milossystems.com/collections/m290) and [Prolyte H30L](https://www.prolyte.com/products/aluminium-truss/ladder-truss/h30l-l100-ladder-30-length-100-cm-48x3).

## Troubleshooting

| Problem | What to do |
|---|---|
| "App is damaged" / "can't be opened" on Mac | Confirm you have the correct architecture and verify the disk image with `hdiutil verify`. If macOS offers **Open Anyway** in Privacy & Security, use it only for a build you trust. Developer ID signing and Apple notarization are required for Gatekeeper to approve a public download automatically. |
| Windows SmartScreen blocks the installer | **More info → Run anyway**. The installer isn't code-signed yet. |
| The 3D view is slow | Settings → Quality → Medium or Low, or switch from Realistic to Shaded. |
| A fixture won't hang on a truss | Turn on **Auto-hang** and drop it near the truss, or set its height to the truss trim. |
| "Not connected" warning | Something in the air has nothing above it. Add a hoist or move it onto a truss. |
| A console sees no fixtures | Check the patch, Art-Net universe numbering (Art-Net 0 = universe 1), and that both are on the same network or on 127.0.0.1. |
| Lost work after a crash | Reopen the app and accept the recovery offer, or Settings → **Open autosave folder**. |

Found a bug or have an idea? Open an issue on the project's GitHub page.


## Auto cable and stagebox patch

1. Place the source equipment in the drawing. Patch fixtures, run the power plan or enter signal links for the system you want to cable.
2. Open **Patch & Power → Cable routes → Auto cable existing connections** or use **Tools → Cable routes**. Choose the routing method, add service slack and enter a maximum run length when known.
3. Select **Preview cable runs**. Check the endpoints, required lengths, stock sizes and warnings. Apply the plan after review. Rerunning a group updates its generated routes and keeps manual and edited routes.
4. Use **Audio / PA → Stageboxes and amp patch** to place analogue snakes, digital stageboxes, console outputs and amp racks. Enter the rack input count and optional labels. Use **Auto cable amp inputs** to choose the starting output and rack side, or patch individual outputs manually.
5. Use **Patch outs PDF** or **Patch outs CSV** to save the output schedule. **Stagebox Patch Outs** can also be included in the full PDF set. Patch outs cover line-level returns. Draw and verify the digital transport as a separate signal link.

![Automatic stagebox runs and stock lengths](images/stagebox-auto-cable.jpg)

## Recent how-to videos

Episodes **40–57** are in the separate **Male Australian narration** video collection. Open **New tutorial index.html** in that folder to play the clips.

| Episode | Workflow | Open in the app |
|---|---|---|
| 40 | Auto cable a patched truss | Patch & Power → Cable routes |
| 41 | Stagebox patch outs | Audio / PA → Stageboxes and amp patch |
| 42 | Phase-ordered distro plans | Patch & Power → Power |
| 43 | Linked layouts | Tools → Linked layout |
| 44 | Roof point alternatives | Rig Points & Hoists → Compare roof pairs |
| 45 | Revised venue drawings | Venue survey → Drawing discrepancies |
| 46 | Numbered LED processor map | LED Setup → Ports |
| 47 | Load-in route | Crew planning → Load-in route |
| 48 | Crew markups and snapshots | Problem snapshots and Production details → Crew markups |
| 49 | Compare and reissue | Issued packs → Compare with last issue |
| 50 | Commissioning test runs | Crew planning → Commissioning |
| 51 | Build and strike sheets | Crew planning → Build & strike |
| 52 | Projector substitution | Tools → Substitute equipment |
| 53 | Issue board and sign-off | Show-day desk → Issue board and Sign-off |
| 54 | Dependencies and operator handoff | Show-day desk → Dependencies and Operator sheets |
| 55 | Show modes | Show-day desk → Show modes |
| 56 | Equipment data sources | Show-day desk → Data sources |
| 57 | Console update preview | Console Export → Console round-trip review |

## 3D frame check

Structural Check → **3D frame check** solves the whole rig as one 3D frame: every horizontal truss, upright and joint together, with motors as springs (chain stretch, pendulum sideways) and upright bases held on their plates. Load shares through grids, crossings and ground-support roofs the way it does in the real structure, and sideways loads reach the bases.

- **Load cases.** Self weight + loads always. With weather turned on, it adds wind from four directions on top of that, and wind on self weight alone (the case for uplift and slack chains). Truss is taken at 30 % solidity (Cf 1.6), screens at Cf 1.3.
- **Members.** Moment and shear against the truss tables. Uprights, and any span in real compression, also get a column buckling check with bending interaction (N/Nallow + M/Mallow). Free-standing uprights are taken as cantilevers (K ≈ 2.1). Sag is limited to span/L (your deflection limit), cantilevers to 2L/L, and head sway to h/100.
- **Reactions.** Every motor and upright base for every case: down load, sideways force and base moment. Uplift (a chain going slack or a base lifting) is flagged.
- **Deflected shape.** Tick *Show deflected shape* to draw the solved shape in 3D, exaggerated and coloured by utilisation.
- **One motor failure.** Takes each motor out in turn and solves again. It shows whether the load finds another path, and which motor or truss then carries the most.

- **Design code.** *Working loads* compares unfactored loads with the truss tables. *ANSI E1.21* uses allowable-stress combinations (D + L, D + W, D + 0.75 L + 0.75 W, and 0.6 D + W for uplift). *EN 13814 / EN 1990* uses partial factors (1.35 G + 1.5 Q, 1.35 G + 1.05 Q + 1.5 W, 1.0 G + 1.5 W) against 1.5 × the working tables. Motor ratings and deflection always use the unfactored cases.
- **Line loads.** Select a horizontal truss and add line loads in the Inspector (cable looms, drape, a pipe of lamps): kg per metre between two distances from the truss start. They count in the piece check, the frame check and the reports.
- **Roof canopy.** Tick *Roof canopy over the truss* on a set piece (the Layout Assistant's roof does this for you). Its weight goes onto the truss under it, and in wind it lifts (net coefficient −0.9 on plan) and drags. A light roof in strong wind can lift the bases: the reactions table shows it.
- **Guy wires.** Select an upright and add guys in the Inspector (*Add four guys* places them at about 45°, shortened to clear walls and set pieces). Guys are tension-only: the solver drops any that would push. The frame check lists each guy's tension and what its anchor or ballast block must hold (1.5 margin, 0.5 friction). Guyed at the head, the upright buckles as a pinned column.
- **Hoists out of level.** Trims each motor high by the tolerance (50 mm by default) in turn and shows how much load it picks up from its neighbours, and the worst motor and truss that results.

The engineer's summary PDF includes the frame results and the motor-failure table. The **Hoist overview** and **Load overview** buttons in the engineer's summary save separate PDFs: every motor with its position, what it holds, hook load, frame load, rating and use, and every load on every truss. These are working-load checks against manufacturer tables. They support the structural engineer; they don't replace them.

## Show tools: console, power, safety and sharing

All of these open from **Tools** (the Planning tools window). Paperwork you hand out (preflight, drawings, reports, crew sheets) lives under **Paperwork**.

### Focus palettes

Point the fixtures where you want them (by hand, or at focus points), then **Record all fixtures**. Each palette stores every fixture's pan, tilt and zoom, and the focus point it aims at if there is one. *Recall onto the rig* puts the rig back into that palette, and *Update from the rig* or *Update selected* re-records it. The focus chart PDF lists each fixture's target, pan, tilt, zoom and throw with a plan, and the console command buttons give grandMA3 (`Store Preset 2.N`) or Eos (`Record Focus Palette N`) lines to paste, or to send with the console link.

### Console link

- **Eos (OSC).** Enter the console's IP and OSC ports and connect. *Pull patch from Eos* reads the console's patch and compares it with the show (missing, extra, address or type differences). Palette and patch commands can be sent straight to the command line.
- **grandMA3 (OSC).** Sends command lines to the console's OSC input (set an OSC prefix on the console to match).
- **PosiStageNet.** Receives trackers from a media server or tracking system and draws them in 3D. It can also send performer positions (from Tracking previz) to a console or media server.
- **CITP.** Announces OpenRig on the network and lists other CITP visualisers and consoles. The visualiser layers are closed formats, so the two-way link is OSC.

### Generator and distro

Sizes the generator from the patched load: running kVA at the power factor, the largest switch-on step, switch-mode (harmonic) share, chain-hoist starts at load-in, and single, dual or N+1 sets. It gives fuel for the show and the day, then sizes each distro's feeder and checks volt drop to the furthest load. Move the generator position to see the feeders change.

### Tracking previz

Add performers with a path over time: add keys at the playhead, or start from *Cross SR → SL*, *Walk down to the lip* or *Circle*. Set any fixture to *follow* a performer and it tracks them in 3D as the show clock plays. The coverage check shows where on stage the followers lose them: steep tilt, long throw, a set piece in the way, or pan faster than the fixture can move.

### Broadcast cameras

Place cameras with a sensor and focal length. The view shows each camera's frustum, and *Look through this camera* shows its shot. The checks flag LED walls that will moiré at that distance and lens, LED refresh rates that band at the shutter speed, mains flicker at the frame rate, and high-frame-rate PWM flicker on fixtures.

### Weather forecast

Set the site's latitude and longitude, the show date and which way the audience faces, then **Get forecast**. Only those coordinates and the date are sent, to Open-Meteo. Hourly wind, gusts, direction (as compass and stage side), rain and temperature are checked against the secure and stop limits of your wind plan. *Use the worst show hour* carries that wind into the structural wind cases.

### Tech spec and rider

The tech spec lists the rig by department (lighting, audio, rigging, video, staging) with the headline figures, as a PDF with a plan. Paste a rider's equipment list and each line is matched against the rig, or against a house stock list: OK, short, missing, or check the substitute.

### SFX safety

Every laser, spark, CO2, flame and confetti position is checked for its distance to the nearest seat or audience area, and for a clear column above it: nothing within the clear radius up to the clear height. Lasers are checked for how low their beams come over the audience (3 m minimum unless assessed). Defaults scale with the effect height. Change them to the supplier's figures. While the tab is open, the zones show in 3D, red where they fail. The SFX safety PDF includes the notes for each effect type. These are planning distances: the supplier and the local authority set the real ones.

### Crowd egress

Add the venue's exits with their clear width (doors placed from a venue drawing count automatically). Capacity comes from the seats, or the standing area at your density, or a figure you enter. The check uses the exit width left when the widest exit is lost, against the flow rate and evacuation time. It also gives how long each exit takes to clear the people nearest to it, and the walking distance from every seat or standing spot to an exit. That distance goes round the stage, FOH, towers and set, so a riser that blocks an aisle or a door shows up. The PDF includes a walking-distance plan. The venue's fire strategy and licence govern.

### Phone field viewer

A read-only copy of the show for phones and tablets: lighting and rigging plots, fixtures with address and circuit, hoists with loads and trims, focus palettes and power, all searchable.

- **Share on Wi-Fi** serves it from this computer with a QR code. Phones on the same network scan it and open the page, and it updates on the phones a moment after each edit. The link has a private code, and nothing goes to the internet. If a phone can't connect, allow OpenRig Studio through the firewall for private networks, and check guest Wi-Fi isn't isolating devices.
- **Save as HTML** makes one file that works offline, to send round.

### VR and AR walk-throughs

- **AR.** *Save for iPhone / iPad AR* writes a USDZ at full size or tabletop scale (1:25, 1:50, 1:100). Open it on the device from Files, Mail or AirDrop, then tap AR to stand the show on a table, or full size on the venue floor. *Save GLB* gives the same model for Android Scene Viewer, Meta Quest and Blender. Beams, labels and grids are left out.
- **VR.** With a PC VR headset connected (SteamVR, or Meta Quest with Quest Link), **Enter VR** puts you in the show. You can stand in the front row, at FOH, at the back of the house, centre stage looking out, or at any show camera, and change position while inside. Without a headset, *Preview on screen* shows each standing point at eye height.

## Planning tools and show paperwork

The top bar has two buttons. **Tools** opens the planning tools: seating, rigging, power, sound, sightlines, scripts and the rest of the editing work, grouped down the left. **Paperwork** opens only what you issue: preflight, revisions, issue packs, drawings, reports, pixel maps, carbon, pick lists, crew and load-in. The switch at the top of either window jumps to the other. Both are also in the command palette.

## Hover cards

Hold the pointer over a fixture, speaker, LED wall or truss to see a card with its name, weight, power circuit, DMX address, hoist and load. The card flips to the left near the right edge of the view.

## Kinetic arrays and automation hoists

Add a kinetic array from the Rigging tools: a grid of winches each lowering a ball, bar or panel. Pick a shape (wave, ripple, dome, tilt) and the heights animate on the timeline. Automation hoists show their speed, travel and load, and each move goes into the motor cue plan.

## Live load cells

Connect load cells (or type readings in) and each motor shows its measured load beside the calculated one. Readings above the warning or limit turn amber or red, and the difference from the model is listed so you can find a mis-hung point.

## Motor cue plan

List every motor move in cue order with its start and end heights, speed and time. The plan checks for clashes, overspeed and loads that change mid-move, and prints a cue sheet for the automation operator.

## Seat kills and accessible seating

**Tools → Seat kills** works out which seats you can't sell: blocked sightlines, camera positions, SFX zones and the FOH riser. Rows are lettered from the front (skipping I and O) and seats numbered from house left. Wheelchair spaces get companion seats and checks for people standing or seated in front. Export the box-office CSV, or shade the plan by status.

## Off-site noise

**Tools → Off-site noise** predicts levels at the neighbours from the PA, the FOH mix level and the weather, by octave band with air absorption. It suggests yaw turns, cardioid subs or a lower mix level to meet each limit, and draws a noise map you can export.

## Seating sections

**Tools → Seating sections**: draw an area on the floor (click points, click the first point or press Enter to close) and pick a style: round tables, cabaret, long tables, classroom or theatre rows. OpenRig fills it with tables and chairs, keeps clear of the edges, aisles and anything in the way, and re-flows the seating every time you move a stage, dance floor or aisle. Each section counts its covers.

## Carbon report

**Paperwork → Carbon** estimates the show's footprint in kg CO2e from the generator plan or mains, truck haulage from the kit weight, crew travel and hotels. The biggest savings are listed first. Factors are editable; save a PDF or CSV.

## Pixel maps

**Paperwork → Pixel maps** draws a template for each LED wall at its native resolution with panel seams, centre, safe areas and rulers, a master raster laid out as seen from the front (or packed in a row), and a view from each show camera. The ZIP has PNG and SVG of each, plus a spec CSV.

## Scripts and plugins

**Tools → Scripts** runs JavaScript against a copy of the show in a sealed sandbox: no network, files or storage, and a 4-second limit. Scripts can log, print tables and propose changes, which you review before applying in one undo step. Tick **Plugin** to run a saved script from the command palette.
