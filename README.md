# Wardrobe

A virtual wardrobe app. Photograph your clothes, sort them into categories, browse and search them, build outfits, and track what you wear. Everything is stored on your device. No account, no server, no dependencies.

## Features

- **Add items with your camera** or from your photo library, one at a time or several at once. Photos are resized on the device before they're stored.
- **Categorise** each item: category, type, colour, brand, size, seasons, free-form tags, and notes.
- **Browse** a photo grid filtered by category, season, colour, or favourites, with search across name, brand, tags, and notes, and sorting by newest, name, most worn, or recently worn.
- **Outfits**: combine items into named outfits and log a wear for every piece with one tap.
- **Wear tracking**: log when you wear something, see wear counts, last worn dates, most worn items, and items you haven't worn in over 90 days.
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
| `db.js` | IndexedDB wrapper (items and outfits stores) |
| `styles.css` | Styling, light and dark themes |
| `sw.js` | Service worker: offline cache and share target |
| `manifest.webmanifest` | PWA manifest |

## Data model

Items and outfits are stored in IndexedDB. An item holds its metadata plus two JPEG blobs: a full-size photo (max 1400px) and a thumbnail (max 400px). Backups embed photos as data URLs.
