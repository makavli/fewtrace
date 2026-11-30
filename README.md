# Fewtrace

Leave few traces. Fewtrace is an offline web app that helps you shrink your footprint on the internet: find what
holds your data, delete it, lock down what stays, and stop new traces.

It holds links and approximate help. It never connects to anything: you sign in to each service on that service's
own site, in your own browser. English and French.

## What is in it

- **Start**: the method in six steps, and what stays whatever you do, said first so no decision rests on a false
  hope.
- **Delete**: 2,672 services, how hard each one makes deleting an account, its deletion page and, when known, its
  privacy address. From [JustDeleteMe](https://github.com/jdm-contrib/jdm)'s open data (MIT).
- **Checkups**: a light lock for nine big platforms: who finds you by phone or mail, who sees your posts, ads,
  activity from other sites, connected apps, AI training, and a copy of your data.
- **Search & leaks**: removing search results about you, what to do after a breach, and leaving brokers' lists.
- **New traces**: aliases, passwords and 2-step verification, photo and file data, browser and phone settings.
  Every guide item links the official page it was read from, with the month it was checked; you tick what you
  have done, and the ticks stay in your browser.
- **My list**: the services you are dealing with: erase, lock or keep; to do, requested, done or refused; the date
  and a note. A request unanswered after a month shows as overdue, with its reminder one click away. Export
  (your ticks included), import, forget everything.
- **Letters**: erasure (GDPR Articles 17, 19, 21(2), 12(3)), access (Article 15), objection (Article 21) and a
  reminder, in English and French, the French after the CNIL's model letters. You type the service and your sign-in;
  the letter is built on your device; copy it, or open it in your own mail app, then mark the service as requested
  today.

## The walls

Each one is a test that fails the build: a page that forbids itself every request, no field that asks for a secret,
the list kept in your browser only. See [SECURITY.md](SECURITY.md) for how to check them yourself.

## Use it

Open `index.html` from a release, or the project's GitHub Pages site and install it from there (Chrome, Edge, or
Safari's "Add to Dock" / "Add to Home Screen"). Installed, it works with your connection off. To host your own
copy, see [SECURITY.md](SECURITY.md#its-address) first: it wants an origin of its own.

## Develop

Node 22 or later, no dependencies.

```sh
npm run build       # writes index.html and sw.js from src/ and data/
npm run check       # the build is current, then every test, a headless Chrome or Edge included
npm run catalogue   # refreshes data/services.json from JustDeleteMe's data, then run npm run build
npm run guides      # lists the guide items checked more than six months ago: read those pages again
npm run links       # opens every page the guides link (needs the network) and lists the ones to read by hand
npm run icons       # redraws the icons
npm run bump 0.3.0  # a new version and its changelog entry
```

The strings live in `src/i18n/en.json` and `src/i18n/fr.json`, with the same keys (a test checks). The guides
live in `data/guides.json`: each item in both languages, the official page it was read from (`source`), where to
act when that is another page (`url`), and the day it was checked; the build refuses an item that lacks one. The page's
markup is `src/page.html`; its logic `src/core.js` (letters, the overdue rule, the import check) and `src/app.js`.

## Licence

MIT. The catalogue is JustDeleteMe's data, under its own MIT licence.
