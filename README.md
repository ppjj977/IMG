# Wardrobe

A virtual wardrobe app. Photograph your clothes, sort them into categories, browse and search them, build outfits, and track what you wear. Everything is stored on your device. No account, no server, no dependencies.

## Features

- **Add items with your camera** or from your photo library, one at a time or several at once. Photos are resized on the device before they're stored.
- **Categorise** each item: category, type, colour, brand, size, seasons, free-form tags, and notes.
- **Browse** a photo grid filtered by category, season, colour, or favourites, with search across name, brand, tags, and notes, and sorting by newest, name, most worn, or recently worn.
- **Outfits**: combine items into named outfits and log a wear for every piece with one tap.
- **Background removal**: cut the garment out of the photo on the device so the grid shows clean cutouts. Choose the AI model (an on-device neural network, about 40 MB downloaded once and cached) or a quick offline flood fill that works on plain backgrounds. Undo at any time; the original photo is kept.
- **AI tagging with Claude**: with your own Anthropic API key, one tap asks Claude to suggest the name, category, type, colour, seasons, tags, brand, and a note. Suggestions only fill empty fields. Optional automatic tagging for new photos.
- **Planner calendar**: plan outfits or individual pieces for any day, mark a day as worn to log every piece at once, and see your wear history month by month.
- **Wear tracking**: log when you wear something, see wear counts, last worn dates, most worn items, and a nudge for items you haven't worn in over 90 days.
- **Cost per wear**: add what you paid and see cost per wear on each item, wardrobe value, average cost per wear, best-value pieces, and money spent on items never worn.
- **Laundry basket**: mark items as in the wash and return them to the closet.
- **Backup and restore** to a JSON file so you can move your wardrobe to another phone.
- **Installable**: works offline as a progressive web app and appears as an app on your home screen. On Android you can share photos straight into the app from the gallery.

## Run it

The app is plain HTML, CSS, and JavaScript. It needs to be served over HTTP (or HTTPS) for the camera and offline features.

Locally:

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

To use it on your phone, host the files anywhere that serves static sites over HTTPS, for example GitHub Pages: in the repository settings, enable **Pages** from the branch root, then open the published URL on your phone and add it to your home screen.

## Project layout

| File | Purpose |
|---|---|
| `index.html` | App shell and navigation |
| `app.js` | UI, filtering, camera handling, image resizing, backup |
| `db.js` | IndexedDB wrapper (items, outfits, and plans stores) |
| `cutout.js` | Background removal: on-device AI model or quick flood fill |
| `ai.js` | Claude tagging via the Anthropic SDK with structured JSON output |
| `styles.css` | Styling, light and dark themes |
| `sw.js` | Service worker: offline cache and share target |
| `manifest.webmanifest` | PWA manifest |

## Privacy and third parties

- Photos, details, plans, and your API key never leave the device unless you use AI tagging, which sends the tagged photo to the Anthropic API with your key.
- The AI cutout downloads the `@imgly/background-removal` library and its model from a CDN on first use. Inference runs in the browser; no image is uploaded. That library is licensed under the AGPL-3.0 for open source use; see its licence before using this app commercially.
- The Anthropic SDK is loaded from jsDelivr on first use of AI tagging.

## Data model

Items and outfits are stored in IndexedDB. An item holds its metadata (including an optional price) plus a full-size photo (max 1400px) and a thumbnail (max 400px). Cutouts are stored as transparent PNGs with the original photo kept alongside for undo. A plan is one record per calendar day holding outfit ids, item ids, a note, and whether it was worn. Backups embed photos as data URLs.
