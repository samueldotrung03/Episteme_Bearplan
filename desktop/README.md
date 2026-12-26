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
- **Open at login:** Settings › Appearance has "Open BearPlans when I log in", off by
  default and only usable in the packaged app. A start at login runs the service
  without a window; click the Dock icon to open one. macOS lists the login item in
  System Settings › General › Login Items and may ask for approval there. Electron's
  documentation says login items work reliably only in a signed and notarized app, so
  the switch shows what macOS reports after each change. An app packaged before this
  existed has no switch: run `npm run package` again.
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
  the page. `preload.cjs` gives the page four calls: switch the mini timer on or
  off, read or change open at login, and show a fixed sample notification.
- **Signing:** the app is only ad-hoc signed and is meant for this Mac only.

## Notifications

The service decides what is due and hands each notification out once. The shell
(`notify.cjs`) asks for them and shows them, with or without a window. Settings ›
Appearance › Notifications has the choices and a test button. An app packaged before
this existed shows none: run `npm run package` again.

- **When it asks:** when the service is ready, when the Mac wakes or is unlocked, when
  you switch back to your user account, and at 05:01. The service has nothing before
  05:00 local time. A Mac left awake and unlocked gets the morning summary at 05:01
  from the timer, not when you first use it. There is no polling, and at most one
  request a minute unless the date changed.
- **How many:** one a second, and at most 12 for each request. If you quit while some
  are left, up to 3 are shown at once; if more are left, none of them are shown.
  Quitting waits at most 2 s for this. `launcher.log` has the number left out.
- **How they are shown:** with `osascript` (`display notification`), because macOS
  refuses Electron's `Notification` from an app that is only ad-hoc signed. So they
  appear under Script Editor's name, and clicking one does not open BearPlans. To
  silence them, use Script Editor in System Settings › Notifications.
- **If one fails to show:** it is logged in `launcher.log`, without its text, and is
  not retried.
- **Changing how they are shown:** once the app is properly signed, replace the body
  of `deliver` in `notify.cjs` with Electron's `Notification`. Keep its contract: it
  takes `{ title, body }`, resolves true or false, and never rejects. Then update the
  Script Editor wording here and in `frontend/src/Settings.tsx`.

## Measure idle use

From the checkout:

```sh
python3 tools/measure_idle.py                  # finds the running app
python3 tools/measure_idle.py --pid 1234 --seconds 120 --json
```

It prints the average memory and CPU of the shell, its pages, its helpers and the
Python service. With the window closed, Pages should show 0 processes. Wait a minute
after closing the window, because macOS averages CPU over up to the last minute.
Memory that processes share is counted in each of them, so the total is an upper bound.
