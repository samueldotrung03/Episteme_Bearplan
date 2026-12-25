# BearPlans desktop (Electron)

BearPlans in its own Mac window, with a Dock icon. This adds no new app code. The
window starts the same local service that `python3 launch.py` starts and shows it.
Your data stays in the usual BearPlans data folder.

## Set up once

```sh
cd desktop
npm ci
node node_modules/electron/install.js   # only if npm skipped Electron's download
```

## Run from the checkout

```sh
npm start
```

## Build the Mac app

```sh
npm run package
```

This writes `desktop/out/BearPlans-darwin-<arch>/BearPlans.app`. Drag it to
Applications or the Dock.

The app runs `launch.py` from this checkout: the path is recorded in
`desktop.json` at build time. Rebuild it after moving the checkout or changing
`desktop/`. Interface and backend changes need no rebuild, because `launch.py`
rebuilds `frontend/dist` itself.

## Behaviour

- **Starting:** shows "Starting BearPlans…" until the service prints its address.
  The first start can take a minute while `.venv` and the interface are set up.
- **Already running:** if BearPlans is already running for the same data folder,
  for example from `python3 launch.py`, the window shows that instance. Quitting
  the window then leaves that instance running.
- **Closing and quitting:** closing the window keeps BearPlans running (the Mac
  convention), and clicking the Dock icon opens it again. Cmd+Q stops the service
  gracefully with SIGTERM through `launch.py`. If the service hasn't stopped after
  20 s, it is left running rather than force-killed.
- **Mini timer:** Mini window on Track shrinks the window to a small countdown that
  stays on top, on every desktop but not over another app's full-screen space.
  Expand restores the previous size. Closing the window, reloading it or a service error also returns it to full size.
- **Links:** only the local app opens inside the window. Any other link opens in
  your default browser.
- **Startup errors:** a failed start shows the reason with Try Again and Quit. The
  full output is in `~/Library/Logs/BearPlans/launcher.log`.
- **Environment:** `BEARPLANS_DATA_DIR` and `BEARPLANS_PORT` pass through.
  `BEARPLANS_ROOT` overrides the checkout path. For a test run on throwaway data:
  `open -n --env BEARPLANS_DATA_DIR=/tmp/bp-test out/BearPlans-darwin-arm64/BearPlans.app`.
- **Security:** the window runs sandboxed with context isolation and no Node in
  the page. `preload.cjs` gives the page one call, to switch the mini timer on or off.
- **Signing:** the app is unsigned and is meant for this Mac only.
