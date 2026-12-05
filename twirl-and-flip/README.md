# Twirl and Flip

A dance and gymnastics game. Design a dancer, build a routine from gym and dance moves, then perform it by tapping the ring in time with the music.

No build step, no ads, no accounts. Progress is saved on the device.

## Play on Android (easiest)
1. Host the folder over HTTPS (for example GitHub Pages, Netlify drop, or any web server). A PWA only installs from HTTPS or localhost.
2. Open the address in Chrome on the phone or tablet.
3. Menu (three dots) then "Add to Home screen" or "Install app".
It then opens full screen like a normal app and works offline.

To try it on a computer first: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

## Make a real APK (optional)
Needs Node and Android Studio.
```
npm init -y
npm i @capacitor/core @capacitor/cli @capacitor/android
npx cap init "Twirl and Flip" com.example.twirlflip --web-dir=.
npx cap add android
npx cap sync
npx cap open android   # then Build > Build APK in Android Studio
```

## How it plays
- **Dancer tab**: skin, hair, leotard, pattern, accessories and ribbon. Some items cost coins.
- **Routine tab**: tap moves to add up to 8, press the play button on a card to preview, pick a stage and music speed, then Perform. "Show off" runs the routine with no scoring.
- **Scoring**: tap when the shrinking ring meets the star. Perfect, Great, Nice or Miss. Streaks build a multiplier. Bonus for using different moves and for mixing gym with dance. 1 to 3 stars.
- **Coins** unlock new moves (Split Leap, Balance Hold, Wave Dance, Tuck Flip, Handstand), stages and outfits.
- "Easy timing" is on by default. Turn it off for a harder challenge.

## Ideas for next
New moves are one entry in `MOVES` in `index.html` (a list of poses plus a movement function). Stages are in `drawStage`. Outfits are in `CAT`.
