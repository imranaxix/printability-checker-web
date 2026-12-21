# Printability Checker

A **free, open-source, 100% in-browser** tool that checks whether your **`.stl`** and multicolor **`.3mf`** 3D models can be printed **without supports** — with **zero installs**, **zero uploads**, and **instant visual reports**.

Drop a 3D model into the page, and it runs right on your computer using Web Workers and WebGL. Your files **never leave your device**.

---

## What It Does
- **Support-Free Verification**: Simulates layer-by-layer printing from the build plate up, spotting overhangs and floating geometry that would fail without supports.
- **Auto-Lay Flat Optimization**: Automatically tests cardinal print orientations (`±90°`, `180°`) to find the lowest-support angle.
- **Multicolor `.3mf` Color Breakdown**: Reads `.3mf` material and color groups and displays filament color percentages alongside each part.
- **60 FPS WebGL 3D Inspector**: Inspect every part in solid 3D with a build-plate grid, toggleable orange support columns, wireframe mode, and camera presets (`Iso`, `Front`, `Side`, `Top`).
- **Shareable Client Reports**: Download clean **PNG summary sheets** and self-contained **HTML reports** with blue model silhouettes, orange support zones, print time, and filament estimates.
- **Printer Presets & Dark Mode**: Built-in presets for Bambu Lab (`A1/P1S/X1C`), Prusa MK4, Ender 3, and Fine Detail (`0.2 mm`), plus a Light/Dark theme toggle.

## Why It's Fast & Private
Unlike cloud slicers that make you wait for uploads and slow servers, **everything runs locally inside your browser tab**:
- No account or login required.
- No software, Python, or slicer to install.
- No server limits — works on any modern laptop, desktop, or phone.

## How to Use
1. Open the website (or serve locally with `python3 -m http.server 8780`).
2. Drag and drop one or more **`.stl`** (binary/ASCII) or **`.3mf`** files.
3. Choose a **Printer Preset** (or customize nozzle size, layer height, support angle, infill, and material).
4. Click **Verify Printability**.
5. Review the green (**SUPPORT-FREE**) or red (**NEEDS SUPPORTS**) cards, click **3D Inspect** to orbit in 3D, and download your **PNG** or **HTML** client report.

## Requirements
- Any modern web browser: **Chrome**, **Brave**, **Edge**, **Firefox**, or **Safari 16.4+**.
- No external libraries, plugins, or downloads needed.

## Accuracy Note
This web app runs a fast **Browser Layer Simulation** — great for rapid screening, orientation checks, and visual client reports. Support behavior depends on your printer, filament, and cooling, so **physical print testing is still recommended**.

## Host Your Own Copy (Free on GitHub Pages)
1. Fork or push this repository to GitHub.
2. Go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The included workflow (`.github/workflows/pages.yml`) automatically publishes the site to `https://<your-username>.github.io/<repo-name>/`.

## License
MIT License — free to use, modify, and share.
