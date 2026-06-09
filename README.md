# gemini

**Gemini Studio** — a tiny local web app to generate **text answers, images, and videos** with the Google Gemini API. Type a prompt, pick a model, see the cost up front, hit go.

## What it does
- 🗣️ **Ask** — text answers (Gemini 2.5 Flash / Pro / 3.1 Flash-Lite)
- 🖼️ **Image** — Imagen 4 (Fast / Standard / Ultra)
- 🎬 **Video** — Veo 3.1 (Lite / Fast / Standard), 8-second clips

Every mode shows the price per model and a live cost estimate before you spend anything. Video asks you to confirm first.

## Run it
```bash
npm install
cp .env.example .env      # then open .env and paste your Gemini API key
npm start
```
Open **http://localhost:3000**.

> Requires **Node.js v20 or newer** (check with `node --version`). Get Node at https://nodejs.org.

### Where's the API key?
The key is **not** committed — this is a public repo, and a committed key would be disabled by Google within minutes (and anyone could spend your credits). So each person adds their own:
1. Get a key at https://aistudio.google.com/apikey — **Image & Video need a paid (billing-enabled) key**; text works on the free tier.
2. `cp .env.example .env`, then paste your key: `GEMINI_API_KEY=...`
3. `npm start`

> Cloned this from a friend? Ask them to send you a key privately, or use your own.

## 💸 Costs (real money)
- **Text** is basically free (fractions of a cent).
- **Images** cost ~$0.02–0.06 each.
- **Videos** cost ~$0.40–$3.20 per 8-second clip — the app makes you confirm before generating.

Keep an eye on your balance in Google AI Studio.

## Troubleshooting
- **"Invalid API key"** → check `GEMINI_API_KEY` in `.env`.
- **"Quota / billing"** → Image and Veo need a paid key; check your credits.
- **Video stuck / slow** → Veo takes 1–6 minutes; the app polls automatically.
- **Port 3000 in use** → run `PORT=4000 npm start`.

## Notes
- Generated files are saved in `outputs/` (ignored by git, auto-pruned after 24h).
- Built with Express + the official `@google/genai` SDK. Frontend is plain HTML/CSS/JS — no build step.
