# Ink on Paper

A web app that puts handwriting from one photo on the paper in other photos. All image work runs in the browser (WebGL 2). Photos are not uploaded.

- `index.html`: the full app, with no build step
- `heic-worker.js`, `libheif-bundle.js`: HEIC decoder (libheif-js 1.23.7, LGPL-3.0, not modified, see `libheif-LICENSE.txt`)
- `sample-*.jpg`: computer-made sample photos

Live at https://sommon.cloud/ink/ (Docker project `ink-on-paper`). To publish a change: push to the `ink-on-paper` branch, then restart the project.
