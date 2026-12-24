# Shoot planner

A static, installable planner for film and photo shoots. Plans stay on your device, and can also be kept in your own Google Drive once a client ID is set in `js/config.js`. Bring your own template as a JSON file.

There is no build step. Serve this folder over HTTPS, or run `python3 -m http.server` and open localhost. When you change a file, raise `VERSION` in `sw.js`, and list new files there.

The Gabarito font is under the SIL Open Font License, in `fonts/LICENSE.txt`.

HEIC photos are read with [libheif](https://github.com/strukturag/libheif), through [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7, unmodified in `lib/`, under the LGPL 3.0 (`lib/libheif-LICENSE.txt`).
