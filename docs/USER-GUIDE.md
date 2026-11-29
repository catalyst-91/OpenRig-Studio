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
9. [Keyboard](#keyboard)
10. [Files, autosave and other apps](#files-autosave-and-other-apps)
11. [Troubleshooting](#troubleshooting)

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

## Images for renders

Select a screen, projection target, or set piece and click **Choose image** in the Inspector. Drop an image into the preview, browse for a file, or reuse an image shown under **Project and recent images**. Click **Apply image** when the preview shows the artwork you want. New still images are saved inside the project so they travel with the file. Video sources still use their original files.

In **Venue & Stage**, **Choose set picture** uses the same picker to make a cut-out, flat, or backdrop from artwork.

## Power planning

- **Load figures** come from the fixture library, GDTF files (PowerConsumption), or the **Power** field on any object. **Spec** opens a web search for the manufacturer's sheet.
- **LED walls** use a panel type (built-in list, or your own figures) and are worked out as cols × rows. Power is at max or average draw; the panel weight also sets the wall's flown weight.
- **Circuits** are packed by position (truss) or fixture type, up to the breaker rating × load factor (80 % by default).
- **House power:** venue circuits are filled first.
- **3-phase distro:** choose a base profile and optionally set a larger Powerlock profile for overflow after a specified number of base distros. Confirm that the venue has the appropriate feeds and outlets.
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

## Keyboard

![Command palette](images/palette.jpg)

| Keys | Action | Keys | Action |
|---|---|---|---|
| `⌘/Ctrl K` | Command palette | `F1` | Help |
| `⌘/Ctrl S` | Save | `⌘/Ctrl O` | Open |
| `⌘/Ctrl Z` | Undo (`Shift` to redo) | `⌘/Ctrl D` | Duplicate |
| `W` / `E` | Move / rotate | `1`–`4` | 3D / Top / Front / Side |
| `F` | Frame selection | `M` | Measure |
| `L` | Labels on/off | `H` | Heat map on/off |
| Arrows | Nudge by the snap step (`Shift` ×10) | `Page Up/Down` | Trim up/down |
| `Delete` | Delete selection | `?` | All shortcuts |

Number fields accept arithmetic, e.g. `12.2/2` or `6000+290/2`.

## Files, autosave and other apps

Projects save as `.orig` files. Double-click one to open it.

### Autosave and recovery

The app autosaves every 2 minutes (configurable) and keeps the last 10 copies. If it didn't close cleanly, the next launch offers to recover.

### Data sources and closed formats

- **Local GDTF files:** the Lighting step searches Downloads, its OpenRig GDTF subfolder and the app cache. Use **Import .gdtf** for files elsewhere.
- **Powered by GDTF.** Sign in with your own [GDTF Share](https://gdtf-share.com) account. Credentials are stored encrypted on this computer only.
- **Vectorworks `.vwx` / AutoCAD `.dwg`:** export DXF, PDF or MVR from those apps first, then import.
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
