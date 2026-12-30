<p align="center">
  <img src="public/brand/owlcad-mark-l1.png" width="120" alt="OWLCAD logo">
</p>

<h1 align="center">OWLCAD</h1>
<p align="center"><b>Your drawings. Your models. In your pocket.</b></p>
<p align="center">A CAD and BIM viewer and editor for Android phones: DWG, DXF, DGN, RVT, IFC and GLB, with AutoCAD-style commands, real dimensions, take-off and markup, in English and Arabic.</p>

<p align="center">
  <a href="https://github.com/Moatefemara/owlcad-app/releases/latest"><b>⬇ Download the latest APK</b></a>
  · <a href="https://github.com/Moatefemara/owlcad-app/raw/downloads/OWLCAD-2.7.0.apk">direct link (2.7.0)</a>
</p>

<p align="center">
  <img src="docs/screens/home.jpg" width="200" alt="Home screen">
  <img src="docs/screens/bim-plan.jpg" width="200" alt="Level plan cut from the model">
  <img src="docs/screens/cad-compare.jpg" width="200" alt="Two revisions compared">
</p>

## What it does

### CAD (DWG · DXF · DGN)
- Fast WebGL view of large drawings with lineweights, linetypes (including batting and complex shapes), colour modes, layouts, xrefs and images.
- Selection like AutoCAD: tap, window (drag right), crossing (drag left), lasso, Quick Select.
- **Compare revisions (new in 2.8):** the compare button on the top bar overlays another revision of the drawing: new parts in red, removed parts in green, with counts and a zoom to the changes.
- **Grip editing:** blue grips on lines, polylines, arcs and circles. Drag a vertex or a whole segment with object snaps and a live length and angle; tap a grip to type a length and angle, add or remove a vertex, or bend a segment into an arc. JOIN and PEDIT.
- **See under your finger:** a loupe above the finger while drawing, and a place-with-button mode for exact points.
- Drawing: LINE, PLINE, CIRCLE, ARC, RECT, TEXT, MTEXT and LEADER with Arabic text.
- Modify: MOVE, COPY, ROTATE, MIRROR, SCALE, TRIM, OFFSET, FILLET, ERASE, with undo, saved per file.
- Real dimensions you can select, move and delete, the file's own dimension styles, DIMSCALE and DIMLFAC.
- Hatches: select, edit pattern, scale and angle, create from closed boundaries, show or hide.
- Plot to PDF with paper size, scale and a CTB file. Export to DXF.

### Revit and IFC 3D (RVT · IFC · GLB)
- Realistic view with sun shadows, soft ambient occlusion and faint edges, plus shaded, edges, wireframe and x-ray modes.
- The model's own materials, with suggested colours for each part of furniture, kitchens, bathrooms and lights.
- **Level plan (new in 2.8):** the Plan button cuts the level you pick at a chosen height and shows it from above in black cut lines, with measuring.
- Browser by category, family, type and level; full properties; schedules with Excel and CSV export.
- Doors, windows, shutters and curtains open and close.
- **Walk:** pick where to start on a level plan, a mini-map to jump around, and saved views.
- Section box, isolate and hide, view cube, window zoom.

### Take-off and markup
- Total lengths, areas, perimeters and block counts by layer, tap-an-area with add and subtract, export to Excel (new in 2.8: real numbers with units) and CSV.
- Markup with colour and width that you can edit, move and export to DXF.

<p align="center">
  <img src="docs/screens/whats-new.jpg" width="180" alt="What's new in 2.8">
  <img src="docs/screens/about.jpg" width="180" alt="About">
  <img src="docs/screens/cad-grips.jpg" width="180" alt="Dragging a vertex with the loupe">
  <img src="docs/screens/bim-realistic.jpg" width="180" alt="IFC model in realistic 3D">
</p>
<p align="center">
  <img src="docs/screens/cad-hot-grip.jpg" width="180" alt="Typed length and angle on a hot grip">
  <img src="docs/screens/cad-loupe.jpg" width="180" alt="Loupe while drawing a line">
  <img src="docs/screens/cad-takeoff.jpg" width="180" alt="Take-off">
  <img src="docs/screens/bim-schedule.jpg" width="180" alt="Schedule">
</p>
<p align="center">
  <img src="docs/screens/cad-dimensions.jpg" width="180" alt="Editing a dimension">
  <img src="docs/screens/cad-draw.jpg" width="180" alt="Drawing with the loupe and place buttons">
  <img src="docs/screens/cad-display.jpg" width="180" alt="Display options">
  <img src="docs/screens/cad-linetypes.jpg" width="180" alt="Complex linetypes">
</p>
<p align="center">
  <img src="docs/screens/cad-plot.jpg" width="180" alt="Plot to PDF">
  <img src="docs/screens/cad-layout.jpg" width="180" alt="A3 layout">
  <img src="docs/screens/bim-browser.jpg" width="180" alt="Model browser by category">
</p>
<p align="center">
  <img src="docs/screens/bim-walk-pick.jpg" width="180" alt="Choosing where the walk starts">
  <img src="docs/screens/bim-walk.jpg" width="180" alt="Walking through the model">
</p>

Screenshots are from the app running on an Android 14 emulator, with the public sample files used by the automated tests.

## Install
Download `OWLCAD-<version>.apk` from [Releases](https://github.com/Moatefemara/owlcad-app/releases/latest) and open it on your phone. Every release is signed with the same key, so a new version installs over the old one and keeps your settings.

## Known limits
- DWG files open for viewing and editing, but are saved as DXF: the DWG engine reads only.
- Revit files are read only, and sheets are not shown.
- Revit families come with one material each, so OWLCAD suggests colours for each part from the model's own materials. For the exact designed colours, export IFC4 from Revit with materials and open the IFC.
- Plot to PDF is an image at paper size, not vector.

## Build it yourself
Requires Node 22 and JDK 21.

```
npm ci
npm test
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

The build produces a debug APK signed with the standard Android debug key (it installs beside the official app, not over it) and an unsigned release APK.

Every push to `main` runs GitHub Actions: unit tests, both APKs, a mobile Chrome test and an Android 14 emulator test. The signing key is never stored in this repository: official APKs on the Releases page are signed with the OWLCAD key outside GitHub, so each version installs over the one before.

## بالعربي
OWLCAD عارض ومحرر كاد وريفيت للموبايل، من عيلة تطبيقات OWLEMAR. بيفتح DWG وDXF وDGN وRVT وIFC وGLB، وفيه أوامر زي الأوتوكاد، وأبعاد حقيقية، وحصر كميات بتصدير Excel، ومسقط الدور من الموديل، ومقارنة نسختين من الرسمة، وماركب، والواجهة عربي وإنجليزي. نزّل آخر نسخة من [Releases](https://github.com/Moatefemara/owlcad-app/releases/latest).

## Credits
OWLCAD is built on open-source engines: cadkit-wasm, rvt-rs, web-ifc, three.js, Preact and Capacitor. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for their licences.

"Autodesk", "AutoCAD" and "Revit" are registered trademarks of Autodesk, Inc. OWLCAD is not affiliated with or endorsed by Autodesk.

OWLCAD is part of the OWLEMAR family of apps.

© 2026 OWLEMAR · Mohamed Atef Emara. All rights reserved.
