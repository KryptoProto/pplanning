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

## Invitation links

- `worker/inbox/` holds a small online inbox for Cloudflare Workers. It uses SQLite-backed Durable Objects and fits the free plan. To use your own, set `SITE` in `worker/inbox/wrangler.jsonc`, deploy it, then put its address in `js/config.js` and in the content security policy in `index.html`.
- The secret part of a link is after the `#`, so browsers never send it. It makes the key for the invitation and the code that allows sending. The inbox stores only a SHA-256 of each code.
- Answers and ID photos are locked on the sender's phone to a P-256 key made for that link (ECDH, HKDF-SHA-256, AES-GCM). The matching key stays in the producer's vault, so the link alone can't open what was sent.
- What arrives is checked against the invitation before it is saved. It is deleted from the inbox once it is saved, and in Google Drive too if that is connected.
- The first vault to turn links on becomes the only one that can make them.

## Staying signed in to Google Drive

- `worker/signin/` is a small Cloudflare Worker that keeps Google's refresh token, encrypted, and gives signed-in devices short-lived access tokens. It accepts one Google account, set in the `OWNER_EMAIL` secret. The Google client secret goes in the `GOOGLE_SECRET` secret. Neither belongs in this repo. It also finds the videos in X posts for references, through the `x-lookup` Worker in the same account.
- `CLIPS` in its settings is an optional binding to another Worker of yours that keeps a video list. **Send to Videos** on a shoot gives it the shoot's name and date, the names of filmed shots, and whether releases are on file. Leave the binding out if you don't have one.
- Sign-in uses the authorization code flow with PKCE. Add `https://your-address/signin.html` as an authorized redirect URI in Google Cloud.
- Each device signs its requests with a P-256 key that the browser won't export. Disconnecting the last device, or all of them, revokes access at Google.
- New visitors see a page saying the site is private. That is for tidiness only. Nothing private is in this repo or on the site.

## Site menu

`menu/tabs.js` is an exact copy of the menu file in the `vibe` repo, kept here so the page only runs its own scripts. After changing it there, copy it here and raise `VERSION` in `sw.js`. It shows nothing until one of my other sites has saved its list, and it stays hidden while a co-star has the device.
