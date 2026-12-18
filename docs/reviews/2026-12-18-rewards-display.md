# Rewards display and saved focus activity

## Scope

After hearing about the six existing trial/alpha gates, the user selected
“Override for rewards/streak only” on December 18, 2026. This change covers
display and does not authorize a new study or provider build.

- **Settings → Appearance → Hide rewards** defaults off. It is browser-profile
  local, persists after reload, and can be undone. When storage is blocked the
  interface explains that the choice lasts for the visit only.
- When hidden, Track keeps the real timer, task controls, errors, and saved
  result. Tree decoration, the species picker, and the coin message are hidden.
  The live bar uses a simple fade rather than starting a new celebration.
  The shop stays accessible for an existing unresolved purchase. The Forest
  and previous reward UI are accessible by turning Hide rewards off again.
  Coin changes shown in correction previews are still disclosed.
- Today and quiet Track show days with saved focus in the last seven days;
  Stats counts days in the selected date and project scope. Nonconsecutive days
  count. As the seven-day window rolls forward older days may age out.
- There is no API, migration, timer, reward-ledger, earned-coin, or streak-rule
  change. No saved planner data was read or changed. The installed app is not
  updated by this review.

## Verification

Production typecheck/build passed. The full frontend suite passed (430 tests,
one existing skip).

This change is tested against a local service and synthetic records. The browser
exercise toggles the preference with the keyboard, reloads, visits Plan/Track/Stats,
shows two nonconsecutive saved days despite a zero legacy streak, restores the
Shop and Forest, and compares the ledger and other stored rows before and after.
The timer check covers pause and resume of the same session with rewards hidden
and a deliberately interrupted local purchase retry with the original request ID.

The renderer uses the existing kit switch and accessible date labels. Real
macOS VoiceOver and daily-use acceptance are still unverified (G-19). Existing
core trial/alpha gates are not closed by these tests.

## Not part of this pass

The planned weekly target, rest tokens, 48-hour repair, an exam pause, daily
coin cap, review awards, and motivation check-in are not implemented. A later
policy decision needs an explicit cap/award amount, timezone and overnight
behavior, policy changes during an active session, and correction semantics
before changing any ledger rules. No study or external-connection functionality
was started here.
