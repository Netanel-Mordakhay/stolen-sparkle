# content/

Game-ready data and text. Engine code lives in `src/`; nothing here is code.
Full format: `docs/design/tech-plan.md` §3 (private docs).

- `content/*.yaml`, `content/dialogue/`: what happens (ids, flow, numbers). No player-facing text.
- `content/locales/<lang>/`: every word the player sees, one folder per language (`en` now).
  A key is file path + path inside the file: `menus.title.new_game` → `locales/en/menus.yaml` → `title.new_game`.
- `npm run check` validates everything (missing keys, hard-coded text in `src/`, typos in ids).
