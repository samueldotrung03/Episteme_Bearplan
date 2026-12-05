# Atelier A10 — Assistant (S9)

November 15, 2026. Restyle-only slice; acceptance check added to G-12.

## What changed

- One centred conversation column (720 px). Order is now: the question you asked
  (a bubble on the right, "You asked: …" for screen readers), the reply, then the
  composer card at the end, as in Figma. DOM order matches what is seen.
- Reply: small "Assistant / Model reply" label, larger answer text, proposals and
  "Details needed" as cards, and **Saved records used · N** as a closed
  disclosure.
- Composer: borderless question field, the model picker as a small pill in the
  footer, Ask in ink.
- Files: `Assistant.tsx`, `styles.css`, tests `Assistant.test.tsx` (open the
  sources disclosure before reading it; new order/bubble test).

## Differences from Figma, and gaps (not built)

- Chat history sidebar (new chat, search, pinned, folders, by date), rename,
  move, delete with Undo, and old chats: replies stay in the page until reload
  today; saved chat history is new data.
- Chat title, "Context: all projects · today · plan for …" line and the
  "…" chat menu: depend on saved chats.
- Answer cards with Start / Open in Projects for a referenced task: new
  behaviour.
- The user's Nov 14 report (after narrow → wide, "the selected work" moves left
  while the chat stays centred) was still not reproduced; see the summary.

## Checks

- Screenshots at 1440 light, 800 light, 640 dark, before and after a question
  with a stubbed model reply; no overflow. [Evidence](evidence/2026-11-15-atelier-a5-a10/).
- Full check: passed on the final run after A10 (typecheck; 229 frontend tests; build; 1186 backend/browser passed, 1 skipped; 318 s). Earlier runs: see COMPLETED.

## Not verified

User acceptance (G-12 item). A real local model (Ollama) answer.
