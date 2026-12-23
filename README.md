# Stolen Sparkle

A small pixel-art adventure about a knight, two cats and a very rude magpie.

Built with Phaser 3, TypeScript and Vite.

## Run

```bash
npm install
npm start          # http://localhost:8090 (this computer only)
npm run start:lan  # same, reachable from a phone on the same Wi-Fi
npm run check      # validate content/ (text keys, YAML) and types
npm run build      # production build into dist/
```

## Layout

- `src/`: engine code (scenes, UI, input, i18n)
- `content/`: game data and text (`content/locales/<lang>/` for every word the player sees)
- `public/assets/`: art, audio, maps
