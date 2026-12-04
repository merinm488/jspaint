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

The live root loads the editor, the old `/server` page redirects, and signed-out
drawing APIs return 401. A Chrome navigation from Holm's login page back to Paint
(without signing in) returned without a Paint error dialog on generation 9. For
generation 10, a local Chrome run with mocked APIs confirmed there is no storage
toggle, signed-in Save and Open use the server, the collapsed 100-item picker
works, and Save uses the device immediately after sign-out.
A real signed-in save/reopen and two-member isolation test are still pending.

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
