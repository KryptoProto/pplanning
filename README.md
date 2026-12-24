# Shoot planner

A static, installable planner for film and photo shoots. Plans stay on your device, and can also be kept in your own Google Drive once a client ID is set in `js/config.js`. Bring your own template as a JSON file.

There is no build step. Serve this folder over HTTPS, or run `python3 -m http.server` and open localhost. When you change a file, raise `VERSION` in `sw.js`, and list new files there.

The Gabarito font is under the SIL Open Font License, in `fonts/LICENSE.txt`.

HEIC photos are read with [libheif](https://github.com/strukturag/libheif), through [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7, unmodified in `lib/`, under the LGPL 3.0 (`lib/libheif-LICENSE.txt`).

Encrypted records use Argon2id and SHA-256 from [noble-hashes](https://github.com/paulmillr/noble-hashes) 2.5.1, in `lib/noble/`, under the MIT license. ID barcodes are read with [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.9, unmodified in `lib/zxing/`, under the MIT license.

## How records are locked

- A random 256-bit vault key encrypts every record and ID photo with AES-GCM, using a new random number each time.
- The vault key is wrapped by a key made from the passphrase (Argon2id, 64 MiB, 3 passes) and by a key made from a 160-bit recovery key. Neither is ever stored.
- Saves only add items. An item's name is the SHA-256 of its encrypted bytes, and each version names the one before it.
- Google Drive receives encrypted bytes. It can still see how many locked files belong to a shoot, their sizes and when they were saved.
