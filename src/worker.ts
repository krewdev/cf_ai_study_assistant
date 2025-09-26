export interface Env {
	AI: Ai;
	STUDY_SESSION: DurableObjectNamespace;
	ALLOWED_ORIGIN?: string;
}

function jsonResponse(env: Env, body: unknown, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	headers.set("content-type", "application/json; charset=utf-8");
	headers.set("access-control-allow-origin", env.ALLOWED_ORIGIN || "*");
	headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
	headers.set("access-control-allow-headers", "content-type, x-session-id");
	return new Response(JSON.stringify(body), { ...init, headers });
}

export default {
	async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		if (request.method === "OPTIONS") {
			return jsonResponse(env, { ok: true });
		}

		const path = url.pathname.replace(/\/+$/, "");

		try {
				if (request.method === "POST" && path === "/session/start") {
				const { topic } = await request.json() as { topic?: string };
				if (!topic || topic.trim().length === 0) {
						return jsonResponse(env, { error: "Missing 'topic'" }, { status: 400 });
				}
				const sessionId = crypto.randomUUID();
				const id = env.STUDY_SESSION.idFromName(sessionId);
				const stub = env.STUDY_SESSION.get(id);
				const initResp = await stub.fetch("https://do/session/init", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ topic })
				});
				if (!initResp.ok) {
					const text = await initResp.text();
						return jsonResponse(env, { error: "Failed to initialize session", detail: text }, { status: 500 });
				}
					return jsonResponse(env, { sessionId });
			}

				// Routes that require a session id as /session/:id/...
				const match = path.match(/^\/session\/([^/]+)\/(question|answer|score|chat|reset)$/);
			if (match) {
				const [, sessionId, action] = match;
				const id = env.STUDY_SESSION.idFromName(sessionId);
				const stub = env.STUDY_SESSION.get(id);
				const targetUrl = `https://do/session/${action}`;
				const init: RequestInit = {
					method: request.method,
					headers: { "content-type": request.headers.get("content-type") ?? "application/json" },
					body: request.method === "GET" ? undefined : await request.text()
				};
				const resp = await stub.fetch(targetUrl, init);
				const contentType = resp.headers.get("content-type") || "";
				const body = contentType.includes("application/json") ? await resp.json() : await resp.text();
					return jsonResponse(env, body, { status: resp.status });
			}

				return jsonResponse(env, { error: "Not found" }, { status: 404 });
		} catch (err) {
				return jsonResponse(env, { error: (err as Error).message }, { status: 500 });
		}
	}
} satisfies ExportedHandler<Env>;

export { StudySession } from "./do/StudySession";


