# Pocket Stacks

**Build your own small app by talking to your phone. Use it offline. Your data never leaves the device.**

Pocket Stacks revives the 1980s idea of personal apps made of *cards* grouped into *stacks*, for phones and for people who have never written code: tailors, shopkeepers, home bakers, teachers and students.

> Kiroween 2026 · Resurrection track

## The golden rule

**Online to build, offline to use.** The AI builds your app once. After that it runs offline on your phone: records, totals, saved questions, PDF bills and backups all work in airplane mode.

## Features (planned)

- Build an app by voice or chat. The AI writes a safe JSON description, never code.
- Tap to use, long-press to edit, on the same screen.
- Saved questions such as "Who owes me money?", answered offline.
- Undo, version history, and backup to a file.
- WhatsApp: share a whole app by link, send customers an order form, send PDF bills.

## Run locally

```bash
npm install
npm run dev
npm test
```
For AI chat in `npm run dev`, copy `infra/.env.example` to `infra/.env` and set `GEMINI_API_KEY` (free key from Google AI Studio) and `GEMINI_MODEL_ID`. Restart the dev server after editing it.

## How it's built with Kiro

Steering docs live in [`.kiro/steering`](.kiro/steering), specs in [`.kiro/specs`](.kiro/specs), and agent hooks in [`.kiro/hooks`](.kiro/hooks). A full write-up will be added before submission.

## License

[MIT](LICENSE). Third-party assets are listed in [CREDITS.md](CREDITS.md).
