# Security

Fewtrace is built so that nothing you type in it can leave your device.

## What it never does

- **No network.** The page carries a Content-Security-Policy of `default-src 'none'`: the browser refuses every
  request the page could make (fetch, XHR, WebSocket, beacons, images, fonts and scripts from elsewhere). Its one
  script and its one stylesheet are inline and named by their hash, and Trusted Types allow a single policy, for the
  offline worker's own file. The worker caches the app's own files and answers its own origin only.
- **No secrets.** No field asks for a password, a recovery code, a card or an ID number, and the app never reads a
  password export.
- **No account, no sync, no analytics.** Your list lives in this browser's `localStorage`; a saved list the app
  cannot read is kept beside it as `fewtrace.backup`. "Forget everything" removes both; an export is a JSON file you
  keep.
- **Outbound links only.** A link to a service opens that service's own site in a new tab, with no referrer. "Open in
  my mail" hands the letter to your own mail app; Fewtrace sends nothing.
- **No frame.** Opened inside another site's page, Fewtrace hides itself and stops, so no other site can steer your
  clicks onto its buttons.

## Its address

A browser keeps a page's storage per origin (scheme, host and port), not per page. On a `<account>.github.io`
address, every project site of that account shares one origin, so their scripts could read Fewtrace's list and its
offline copy. If you host your own copy, give it an origin of its own (a custom domain or subdomain), or keep every
other site on that origin free of scripts you do not control.

## Check it yourself

1. Open the page, then your browser's developer tools on the Network tab, and use the app: every request stays on
   the page's own address (the page, its icons, its manifest and its worker).
2. Read the policy: view the page's source and find the `Content-Security-Policy` meta tag in its head.
3. Install the app, turn your connection off and use it: it keeps working.
4. Run the tests: `npm run check` builds the page, checks each wall in the sources, and drives the app in a headless
   Chrome or Edge, failing on any request outside the page's origin.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository (Security, then "Report a vulnerability").
Do not open a public issue for a vulnerability.
