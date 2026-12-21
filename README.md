# Printability Checker — Instant (In-Browser)

**100% client-side, zero-server** 3D printability & support-free checker that runs directly in your browser using **Web Workers + WebGL**. Files never leave your computer, and hosting on **GitHub Pages** is free forever.

## Features
- **Instant Local Analysis**: Parses `.stl` (binary/ASCII) and multicolor `.3mf` files right inside a browser Web Worker — zero upload waits and zero server timeouts.
- **Auto-Lay Flat Optimization**: Tests cardinal orientations to minimize overhangs.
- **Layer-by-Layer Support Simulation**: Detects unsupported overhangs and floating islands, dropping vertical orange support columns down to the build plate or lower surfaces.
- **60 FPS WebGL 3D Inspector**: Hardware-accelerated solid shading, orange support columns, build-plate grid, camera presets (`Iso`/`Front`/`Side`/`Top`), and wireframe mode.
- **Downloadable PNG & HTML Reports**: Clean Support Check visual summary sheets generated straight on HTML5 `<canvas>`.

## Host Free on GitHub Pages
Push this folder to a GitHub repo, go to **Settings → Pages → Source: GitHub Actions**, and `.github/workflows/pages.yml` automatically publishes your live site.

> *Note: This static web app performs fast **Browser Layer Simulation**. For native C++ **CuraEngine 5.0** G-code slicing and articulated joint-clearance checks, use the companion Blender add-on.*

## License
MIT License.
