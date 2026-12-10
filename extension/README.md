# BearPlans job helper (Chrome extension)

A Manifest V3 side panel that reads a job application, asks the BearPlans app on this Mac what to put in each blank, and writes the answers you approve. It never clicks Submit, Next, or Apply.

BearPlans has to be running on your machine. The extension talks only to `http://127.0.0.1`. Drafts use the same local Ollama model as the BearPlans Assistant. Nothing is sent to a cloud model.

## Install

From the repository root, once:

```sh
npm --prefix extension ci
npm --prefix extension run build
```

The end-to-end test also needs Playwright's Chromium (not the system Chrome, which no longer loads unpacked extensions from the command line):

```sh
npx --prefix extension playwright install chromium
```

Then in Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `extension/dist` folder (the built extension, not `extension/` itself).
4. Pin BearPlans. Clicking the toolbar icon opens the side panel.

Rebuild with `npm --prefix extension run build` after pulling changes, then click **Reload** on the extension card.

## Pairing

1. In BearPlans, open the job helper and create a pairing token. The app shows the full token once.
2. In the extension, choose **Pairing** (or right-click the icon and choose **Options**).
3. Port defaults to **8771**, which is the port BearPlans uses unless you started it on another one. Paste the token.
4. **Test connection**. A paired app answers with whether a profile is saved and whether local AI is up.

The token is stored in `chrome.storage.local` on this browser profile. It is sent only as the `X-BearPlans-Token` header, and only to `127.0.0.1`.

## Using it

1. Open a Greenhouse or Lever application.
2. In the side panel, choose **Scan this page**.
3. Review each proposed value. The badge says where it came from: Profile, Saved answer, Needs AI, Answer yourself, or Attach manually.
4. Uncheck anything you do not want written. Edit the text in place.
5. For an open question, **Draft** asks the local model. You can then type a note such as "make it shorter" and choose **Revise**. **Save answer for reuse** stores that answer in BearPlans.
6. **Fill selected** writes the checked values into the page and outlines them briefly. Attach résumé files yourself. Read the page, then submit it yourself if you want to.

## What it is allowed to reach

- `http://127.0.0.1/*` — the BearPlans app.
- `https://boards.greenhouse.io/*`
- `https://job-boards.greenhouse.io/*`
- `https://jobs.lever.co/*`

Scripts are injected only when you scan or fill, including frames, so an embedded Greenhouse form is included. On any other site the extension can read the tab only after you click the toolbar icon (`activeTab`).

## Privacy

- Page labels, the job text (capped at 20 000 characters), and the answers you draft stay on this Mac.
- The extension has no analytics and does not load remote fonts, scripts, or images.
- It cannot create or rotate the pairing token. That stays in the BearPlans window.
- It cannot see tasks, timers, or connected accounts. The extension routes only read your profile and saved answers, and can save an answer you explicitly keep.

## Known limits

- It does not submit the form, move to the next page, or upload files.
- Workday and other boards are not adapted. A generic scan still lists ordinary fields.
- Greenhouse iframes are read when they are served from the two Greenhouse hosts above.
- A draft needs Ollama running locally. If it is down, the panel says so and leaves the field for you.
- Choice fields are filled by matching the option text. If BearPlans' phrase is not one of the options, that field is reported instead of guessed.
- Demographic and self-identification questions are left blank on purpose.
