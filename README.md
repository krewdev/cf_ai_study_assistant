## Smart Study Buddy (Cloudflare AI)

An interactive, chat-based study tool that quizzes users on a chosen topic, evaluates answers with Workers AI (Llama 3.3), and tracks progress using Durable Objects. Frontend is served on Cloudflare Pages, backend is a Cloudflare Worker.

### Architecture

- **Cloudflare Pages (Frontend)**: Single-page web app with a chat UI making HTTP requests to the Worker.
- **Cloudflare Worker (Backend)**: Handles routes, proxies requests to a Durable Object, and calls Workers AI (`@cf/meta/llama-3-8b-instruct`).
- **Durable Object `StudySession`**: Stores per-session state: `topic`, `questionsAsked`, `correctAnswers`, and `lastQuestion`. Implements logic for generating questions, evaluating answers, and interpreting chat intents.
- **Workers AI (Llama 3.3)**: Generates quiz questions, checks answers, explains results, and classifies user intents.

Flow:
1. Pages app starts a session via `POST /session/start`.
2. Worker creates/gets a DO instance keyed by `sessionId` and initializes state.
3. User requests a question: `POST /session/:id/question` → DO uses AI to generate and store `lastQuestion`.
4. User answers: `POST /session/:id/answer` or freeform `POST /session/:id/chat` → DO evaluates via AI, updates score, and clears `lastQuestion`.
5. Score anytime: `GET /session/:id/score`.

Reset session state on server: `POST /session/:id/reset`.

### Local Development

Prereqs: Node 18+, `wrangler` (installed via devDependencies), Cloudflare account.

1) Install deps
```
npm install
```

2) Configure `wrangler.toml`

The file already includes:
```
[ai]
binding = "AI"

[durable_objects]
bindings = [
  { name = "STUDY_SESSION", class_name = "StudySession" }
]

[[migrations]]
tag = "v1"
new_sqlite_classes = ["StudySession"]
```

3) Authenticate Wrangler
```
npx wrangler login
```

4) Run the Worker locally
```
npm run dev
```

5) Run Pages locally (serves the frontend from `frontend/`)
```
npm run pages:dev
```

The frontend needs the Worker base URL. Edit `frontend/config.js` and set:
```
window.CF_API_BASE = 'http://127.0.0.1:8787';
```

Start a session, ask questions, answer, and show score.

### Deploy

1) Deploy the Worker
```
npm run deploy
```

2) Note the Worker URL (e.g., `https://cf-ai-study-assistant.<account>.workers.dev`).

3) Deploy Pages
```
npm run pages:deploy
```

4) Update `frontend/config.js` in your repo to point to the Worker URL and redeploy Pages if needed.

#### CORS

The Worker allows all origins by default. To restrict in production, set an allowed origin:

```
[vars]
ALLOWED_ORIGIN = "https://your-pages-site.pages.dev"
```

Or set `ALLOWED_ORIGIN` via your dashboard/environment. The Worker reads `env.ALLOWED_ORIGIN`.

### API Endpoints

- `POST /session/start` body: `{ topic: string }` → `{ sessionId }`
- `POST /session/:id/question` → `{ type: 'question', question: { type, question, choices? } }`
- `POST /session/:id/answer` body: `{ answer: string }` → `{ type: 'feedback', correct, explanation }`
- `GET /session/:id/score` → `{ type: 'score', topic, questionsAsked, correctAnswers }`
- `POST /session/:id/chat` body: `{ message: string }` → smartly handles "ask", answers, or "score".
- `POST /session/:id/reset` → `{ ok: true }` clears server-side session state.

### Deployed App

Add your deployed Pages URL here and the Worker URL:

- Frontend: <your-pages-url>
- Worker: <your-worker-url>

# cf_ai_study_assistant
Cloudfare powered study assistant 
