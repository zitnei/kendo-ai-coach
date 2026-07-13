# AGENTS.md

## Project Context

This is a Base44 app repository. Treat it as user-owned application code, keep changes focused on the user's request, and preserve existing project conventions.

Start with `README.md` for local setup, environment variables, and publish workflow.

## Base44 References

- CLI overview: https://docs.base44.com/developers/references/cli/get-started/overview.md
- Agent skills: https://docs.base44.com/developers/backend/overview/skills.md

If your agent supports Agent Skills, install or update Base44 skills before Base44-specific work:

```bash
npx skills add base44/skills
```

## Repository Layout

This repo is split into a frontend and a backend directory:

- `frontend/`: React + Vite application (the Base44 app). All frontend commands (`npm install`, `npm run dev`, `npm run build`) run inside this directory.
- `backend/`: Python + FastAPI pose-extraction server (YOLOv8-pose). See `backend/README.md`.
- `base44/`: Base44 platform config (entities + serverless Deno functions). Must stay at the repo root; `base44/config.jsonc` points build/serve commands into `frontend/`.

## Key Files

- `frontend/src/`: frontend application source.
- `frontend/src/api/base44Client.js`: frontend Base44 SDK client.
- `frontend/vite.config.js`: Vite config and Base44 Vite plugin setup.
- `frontend/.env.local`: local-only environment values; never commit secrets.
- `backend/main.py`: FastAPI server exposing `/health` and `/extract`.

## Working Notes

- Use `base44 dev` as the default local development command when you need the local Base44 backend. It can run the backend and frontend together.
- When docs or code mention the frontend being started automatically, that usually means the Base44 project config includes `site.serveCommand`, for example `"serveCommand": "npm run dev"` in `base44/config.jsonc`.
- Use `npm run dev` (from inside `frontend/`) only for frontend-only work against the hosted Base44 backend.
- Start the pose backend from `backend/` with `py -m uvicorn main:app --host 127.0.0.1 --port 8000` (or `backend/start.bat`). The frontend auto-detects it and falls back to in-browser MediaPipe if it is not running.
- Prefer the existing Base44 CLI workflow over adding new npm scripts for Base44-specific tasks.
- Reuse the existing SDK client and Vite plugin patterns before adding new Base44 integration paths.
- Run the relevant checks from `package.json` before finishing code changes.
