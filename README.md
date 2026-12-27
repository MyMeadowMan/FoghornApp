# Foghorn

One app for the Giants, 49ers, Sharks and Warriors. It looks like a night game in fog: a ball for each team under the lights, printed with the club's logo, and a swipe to move between them.

## Put it online

1. Make a new public repository, for example `foghorn`.
2. Choose **Add file**, then **Upload files**, and add every file in this folder. They all sit at the top level, so this works from a phone.
3. Open **Settings**, then **Pages**. Under **Branch** pick `main` and save.
4. After a minute or two, open `https://YOUR-NAME.github.io/foghorn/` in Safari, tap **Share**, then **Add to Home Screen**. That gives you the tennis icon. For the volleyball icon, open `https://YOUR-NAME.github.io/foghorn/volleyball.html` and do the same there.

## Lock-screen alerts and the calendar (optional)

Open Foghorn from the Home Screen, then **Settings**, then **Set up alerts**. The app walks through it and opens the right GitHub pages for you.

## Update it

Upload a newer `index.html` over the old one. The phone picks it up the next time the app opens. Your ticket stubs, calls and settings stay on the phone and are not touched.

## What each file does

| File | Job |
|---|---|
| `index.html` | The whole app |
| `sw.js` | Opens the app without a connection, keeps the club logos, and shows alerts |
| `foghorn.mjs` | The timer GitHub runs for alerts and `games.ics` |
| `manifest.json`, `tennis-*.png`, `splash.png` | Home Screen name, main icon and launch screen |
| `volleyball.html`, `volleyball.json`, `volleyball-*.png` | The other icon, for anyone who prefers it |
| `robots.txt` | Asks search engines to stay away |

`games.ics` and `foghorn.json` appear by themselves once the timer runs.

## Where things come from

Scores, stats, standings and projections: ESPN's public feeds, which are unofficial and could change. News: ESPN, NBC Sports Bay Area, The Athletic, and the team sites and blogs named on each story, read through rss2json. Club logos: ESPN, shown just as the clubs drew them. They belong to the clubs, and no copies are in these files. Weather: [Open-Meteo](https://open-meteo.com/), under CC BY 4.0, free for personal use. It is sent the stadium's location, never yours. Typeface: Barlow by Jeremy Tribby, under the SIL Open Font License. No accounts, ads, tracking or betting lines. The balls, fog, lights and launch screen are drawn by code. The two app icons are pictures the owner supplied, cropped and resized only. No image generator was used, and photographs are shown as published.
