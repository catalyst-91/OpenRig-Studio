<h1 align="center">OpenRig Studio</h1>

Browse the Event Lighting, Show Technology Australia, Chauvet Professional, Martin, ACME and Astera catalogues in **Lighting → Catalogues**. **Find GDTF** searches for a downloadable fixture profile. The Truss step links to Global Truss and CLS product references and includes additional section profiles.

The LED library includes Absen PL2.9 Pro V2 and Plus V2 half and full cabinets and Event Pixels models. The **Panels** tab can create triangle and circle outlines using whole cabinets, then regenerate data and power runs. Flexible cabinet profiles include Absen Flex and Saturn-C, ROE Ruby-C and INFiLED Xmk3. Set the bend per cabinet and enter the verified curved-mount data in Custom hardware.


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
| 5 | **Audio / PA** | ~150 speakers and flying frames with frame limits, auto-splay, CoG-balanced picks, delays and octave-band audience SPL maps |
| 6 | **LED Walls** | Flown wall support planning, wall rigging, processor and cabling setup |
| 7 | **Projection** | Projector and lens library, throw and edge blends, mapping previews for walls, tables and set pieces |
| 8 | **Structural Check** | Beam analysis of every truss, hoist loads × dynamic factor, 3D heat map, connection check |
| 9 | **Patch & Power** | DMX auto-patch and checker; power plan across house circuits and 3-phase distros |
| 10 | **Visualise & DMX** | Art-Net / sACN input and output, built-in faders, media on LED walls |
| 11 | **Plot & Paperwork** | Plots, elevations, schedules, reports, attachment pages, preflight, revisions, crew labels and handover packages |
| 12 | **Console Export** | grandMA3, grandMA2 / MA 3D, ETC Eos, ChamSys, any MVR app, Vectorworks/Lightwright, CSV, DXF, array sheets |

Not sure where to start? **Layout Assistant** asks about the stage, truss, hoists, lights and PA, then builds a working rig.

## Production workflows

- Mount fixtures or flown loads to a selected chord on ladder, triangle, box, round or five-chord F45 truss. The Inspector controls chord and station. See the [manufacturer’s F45 load data](https://shop.globaltruss.de/out/media/download/globaltruss/Datasheet_F45_E.pdf) for limits.
- Preview broadband, subwoofer and octave-band coverage from 31.5 Hz to 16 kHz. Import per-cabinet band data and export the active heat map as a PDF sheet.
- Run preflight, compare console patches, plan cable routes, and compare variants by patch, power, weight and entered equipment costs.
- Import PDFs or images into the titled drawing pack. Export crew installation sheets, QR labels, an offline crew view and a ZIP containing the project, linked media and reports.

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
git tag v0.1.0
git push origin v0.1.0
```

Installed copies check for new releases on launch and every 4 hours, download in the background and offer **Restart to update**.

Configure all five Mac secrets together to publish a Developer ID-signed, notarized installer. The release checks the bundle signature in either mode and validates the notarization ticket when configured.

| Secret | Purpose |
|---|---|
| `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD` | Developer ID Application certificate |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisation (needed for Mac auto-update) |
| `WIN_CERT_PFX_BASE64`, `WIN_CERT_PASSWORD` | Removes the Windows SmartScreen warning |

The repository must be **public** for installed copies to see new releases without a token.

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
