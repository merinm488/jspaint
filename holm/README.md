# JS Paint on Holm — prototype

This is an optional deployment; it does not change the browser or Electron paths
in the original project. At `/`, signed-out visitors use device files. The Holm
build adds a small **Sign in** button beside the original menus, without changing
the File menu. Signed-in visitors use **Server storage**, including when
visiting the root directly. The regular **File → Open**, **Save**, and **Save As**
commands then use your private library. Each save creates a new PNG snapshot;
it does not overwrite earlier snapshots. Click your avatar beside the menus for
**Your Sign-Ins** or **Sign out**. Signing out returns Open and Save to your device
without closing the canvas. Browser autosave remains local. Old `/server` links
redirect to `/`.
Other file commands are unchanged. See [upstream issue #396](https://github.com/1j01/jspaint/issues/396).

From the repository root:

```sh
node holm/build.mjs
holm app validate ./holm --spec-v1
```

The staging script regenerates `holm/web/` from browser files in the checkout. It
excludes Tracky Mouse's separate demo/desktop sites, the standalone PDF.js
viewer, raw translation sources, and design originals. It keeps the libraries,
PDF character maps, and generated translations used by the editor. The generated bundle
is ignored on development branches; a release tag needs the staged runtime files.

| Route | Purpose |
| --- | --- |
| `GET /api/me` | Member name, avatar, and account/sign-out URLs, or 401 with sign-in URL |
| `POST /api/drawings?name=Sketch` | Save a new snapshot with an `image/png` body |
| `GET /api/drawings` | List the caller's latest 100 drawings |
| `GET /api/drawings/:id` | Download a PNG from the caller's library |

All drawing routes require the same-origin Holm session. The prototype caps
files at 1,000,000 bytes and checks the PNG header and declared dimensions; it
does not decode images server-side.

### Install from a release tag

Once `holm/v0.1.0` is published on the fork, install the prebuilt app with:

```sh
holm app install github.com/merinm488/jspaint/holm@v0.1.0
```

Use `holm @<peer> app install ... --host <allowed-host>` to target a remote peer
and an available, authorized hostname. Holm resolves `@v0.1.0` to the
`holm/v0.1.0` tag and pins the release checksum. Nothing builds on install, so
the tag must contain `holm/web/` and `holm/api/main.js`. The development branch
is not an installable release.

### Reproducible tests

From the repository root with Node.js 22 or later:

```sh
node --test holm/test/api.test.mjs
node holm/build.mjs
npm ci --prefix holm/test
npm exec --prefix holm/test -- playwright install chromium
npm run --prefix holm/test test:browser
```

The API tests use in-memory Holm bindings. The browser test serves `holm/web/`
on loopback and mocks the Holm routes; it covers sign-in UI, a PNG round trip,
the scrollable picker, and return to device Open and Save after sign-out. Set
`PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome instead of downloading
Chromium. Neither test substitutes for live Holm member isolation.

### Verification record

On 2026-12-05, Chrome traces showed editor scripts starting late and public
assets revalidating on return visits. The Holm build now preloads startup
scripts without changing execution order, and Holm caches only public asset
paths for five minutes. The root HTML still revalidates, and the account and
drawing APIs still return `Cache-Control: private, no-store`.

On generation 14, the first canvas appeared in 2.7–4.4 seconds in two fresh
Chrome profiles, down from 15.9 seconds in the pre-change trace. Return visits
reused almost all public assets; measured canvas times were 0.8 and 6.0 seconds,
the slower visit spending 4.7 seconds waiting for the root response. Live
Chrome sign-in navigation and return to the same recovery session still worked.

The live root loads the editor, the old `/server` page redirects, and signed-out
drawing APIs return 401. A Chrome navigation from Holm's login page back to Paint
(without signing in) returned without a Paint error dialog on generation 9. For
generation 10, a local Chrome run with mocked APIs confirmed there is no storage
toggle, signed-in Save and Open use the server, the collapsed 100-item picker
works, and Save uses the device immediately after sign-out.
On 2026-12-04, a live signed-in Chrome check on `mer-jspaint.fazt.sh` saved
one check-mark PNG (HTTP 201). The owner's list and direct PNG requests returned
HTTP 200, and the canvas reopened through File → Open matched the downloaded PNG
pixel for pixel. The same list and direct PNG requests returned HTTP 401 when
signed out.

On 2026-12-04, a manual check with a different Holm member confirmed that the
first member's test drawing was absent from both the Paint picker and the list
API, and the exact drawing URL returned `drawing_not_found` (HTTP 404). An
earlier run using the same Holm member in both profiles was not an isolation test.

### Two-account live check

1. In browser profile A, open the app root and sign in. With your avatar showing
   beside the menus, draw a recognizable mark and save a small PNG with a unique name.
   Create a new canvas, use **File → Open**, and reopen that snapshot. Verify
   that the mark is present.
2. From profile A, identify the saved drawing ID via `GET /api/drawings` (match the
   unique name). Verify `GET /api/drawings/<id>` returns the PNG in that profile.
3. In a separate browser profile B, sign in as a different Holm member. Verify
   that the snapshot is absent both from **File → Open** and `GET /api/drawings`.
   Open `/api/drawings/<id>` for the exact ID from profile A; expect HTTP 404.
   Do not copy session cookies or credentials between profiles.
