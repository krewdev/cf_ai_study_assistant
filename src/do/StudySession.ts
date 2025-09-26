interface StudySessionEnv {
	AI: Ai;
}

interface StudyState {
	topic: string | null;
	questionsAsked: number;
	correctAnswers: number;
	lastQuestion: LastQuestion | null;
}

type QuestionType = "mcq" | "short";

interface LastQuestionBase {
	type: QuestionType;
	question: string;
}

interface McqChoice {
	id: "A" | "B" | "C" | "D";
	text: string;
}

interface LastQuestionMcq extends LastQuestionBase {
	type: "mcq";
	choices: McqChoice[];
	correctOptionId: McqChoice["id"];
}

interface LastQuestionShort extends LastQuestionBase {
	type: "short";
	expectedKeywords: string[];
}

type LastQuestion = LastQuestionMcq | LastQuestionShort;

export class StudySession {
	private state: DurableObjectState;
	private env: StudySessionEnv;

	constructor(state: DurableObjectState, env: StudySessionEnv) {
		this.state = state;
		this.env = env;
	}

	private async getState(): Promise<StudyState> {
		const stored = await this.state.storage.get<StudyState>("state");
		if (stored) return stored;
		const fresh: StudyState = {
			topic: null,
			questionsAsked: 0,
			correctAnswers: 0,
			lastQuestion: null
		};
		await this.state.storage.put("state", fresh);
		return fresh;
	}

	private async saveState(next: StudyState): Promise<void> {
		await this.state.storage.put("state", next);
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const path = url.pathname.replace(/\/+$/, "");
		try {
			if (request.method === "POST" && path.endsWith("/session/init")) {
				const { topic } = await request.json() as { topic?: string };
				if (!topic || topic.trim().length === 0) {
					return this.json({ error: "Missing 'topic'" }, 400);
				}
				const next: StudyState = { topic: topic.trim(), questionsAsked: 0, correctAnswers: 0, lastQuestion: null };
				await this.saveState(next);
				return this.json({ ok: true, topic: next.topic });
			}

			if (request.method === "POST" && path.endsWith("/session/question")) {
				const st = await this.getState();
				if (!st.topic) return this.json({ error: "Session not initialized" }, 400);
				const q = await this.generateQuestionAI(st.topic);
				const updated: StudyState = { ...st, lastQuestion: q, questionsAsked: st.questionsAsked + 1 };
				await this.saveState(updated);
				return this.json({ type: "question", question: this.publicQuestion(q) });
			}

			if (request.method === "POST" && path.endsWith("/session/reset")) {
				const fresh: StudyState = { topic: null, questionsAsked: 0, correctAnswers: 0, lastQuestion: null };
				await this.saveState(fresh);
				return this.json({ ok: true });
			}

			if (request.method === "POST" && path.endsWith("/session/answer")) {
				const st = await this.getState();
				if (!st.lastQuestion) return this.json({ error: "No question pending" }, 400);
				const { answer } = await request.json() as { answer?: string };
				if (typeof answer !== "string" || answer.trim().length === 0) return this.json({ error: "Missing 'answer'" }, 400);
				const evalResult = await this.evaluateAnswerAI(st.lastQuestion, answer.trim());
				const isCorrect = !!evalResult.isCorrect;
				const updated: StudyState = { ...st, correctAnswers: st.correctAnswers + (isCorrect ? 1 : 0), lastQuestion: null };
				await this.saveState(updated);
				return this.json({ type: "feedback", correct: isCorrect, explanation: evalResult.explanation });
			}

			if (request.method === "GET" && path.endsWith("/session/score")) {
				const st = await this.getState();
				return this.json({ type: "score", topic: st.topic, questionsAsked: st.questionsAsked, correctAnswers: st.correctAnswers });
			}

			if (request.method === "POST" && path.endsWith("/session/chat")) {
				const { message } = await request.json() as { message?: string };
				if (!message || message.trim().length === 0) return this.json({ error: "Missing 'message'" }, 400);
				const st = await this.getState();
				const intent = await this.interpretMessageAI(st, message.trim());
				switch (intent.intent) {
					case "score": {
						return this.json({ type: "score", topic: st.topic, questionsAsked: st.questionsAsked, correctAnswers: st.correctAnswers });
					}
					case "question": {
						if (!st.topic) return this.json({ error: "Session not initialized" }, 400);
						const q = await this.generateQuestionAI(st.topic);
						const updated: StudyState = { ...st, lastQuestion: q, questionsAsked: st.questionsAsked + 1 };
						await this.saveState(updated);
						return this.json({ type: "question", question: this.publicQuestion(q) });
					}
					case "answer": {
						if (!st.lastQuestion) return this.json({ error: "No question pending" }, 400);
						const userAnswer = intent.parsedAnswer?.trim() || message.trim();
						const evalResult = await this.evaluateAnswerAI(st.lastQuestion, userAnswer);
						const isCorrect = !!evalResult.isCorrect;
						const updated: StudyState = { ...st, correctAnswers: st.correctAnswers + (isCorrect ? 1 : 0), lastQuestion: null };
						await this.saveState(updated);
						return this.json({ type: "feedback", correct: isCorrect, explanation: evalResult.explanation });
					}
					default: {
						return this.json({ type: "other", message: "Say 'ask' to get a question, answer it, or ask for 'score'." });
					}
				}
			}

			return this.json({ error: "Not found" }, 404);
		} catch (err) {
			return this.json({ error: (err as Error).message }, 500);
		}
	}

	private json(body: unknown, status = 200): Response {
		const headers = new Headers();
		headers.set("content-type", "application/json; charset=utf-8");
		headers.set("access-control-allow-origin", "*");
		return new Response(JSON.stringify(body), { status, headers });
	}

	private publicQuestion(q: LastQuestion): unknown {
		if (q.type === "mcq") {
			return { type: q.type, question: q.question, choices: q.choices };
		}
		return { type: q.type, question: q.question };
	}

	private async generateQuestionAI(topic: string): Promise<LastQuestion> {
		const sys = [
			"You are a helpful tutor that generates ONE question to quiz the student.",
			"Produce STRICT JSON with no extra commentary.",
			"Schema:",
			"{",
			"  \"type\": \"mcq\" | \"short\",",
			"  \"question\": string,",
			"  \"choices\": [{ id: 'A'|'B'|'C'|'D', text: string }] // only if type=mcq",
			"  \"correctOptionId\": 'A'|'B'|'C'|'D' // only if type=mcq",
			"  \"expectedKeywords\": string[] // only if type=short",
			"}",
			"Rules: concise question, MCQ has exactly 4 choices, one correct answer."
		].join("\n");

		const user = `Topic: ${topic}\nConstraints: Keep question self-contained and suitable for a quick quiz.`;

		const completion = await this.env.AI.run('@cf/meta/llama-3-8b-instruct', {
			messages: [
				{ role: 'system', content: sys },
				{ role: 'user', content: user }
			]
		});

		let text = (completion as any).response ?? JSON.stringify(completion);
		let data = this.extractJson(text);
		if (!data) {
			// one-time retry with a terse reminder
			const retry = await this.env.AI.run('@cf/meta/llama-3-8b-instruct', {
				messages: [
					{ role: 'system', content: sys + "\nReturn only strict JSON per schema." },
					{ role: 'user', content: user }
				]
			});
			text = (retry as any).response ?? JSON.stringify(retry);
			data = this.extractJson(text);
		}
		if (!data || typeof data !== 'object') throw new Error('AI returned invalid question');
		if (data.type === 'mcq') {
			return {
				type: 'mcq',
				question: String(data.question),
				choices: (data.choices as any[]).map((c) => ({ id: c.id, text: c.text })),
				correctOptionId: data.correctOptionId
			};
		}
		return { type: 'short', question: String((data as any).question), expectedKeywords: Array.from((data as any).expectedKeywords || []) };
	}

	private async evaluateAnswerAI(q: LastQuestion, answer: string): Promise<{ isCorrect: boolean; explanation: string }> {
		const sys = [
			"You are an expert tutor evaluating a student's answer.",
			"Return STRICT JSON: { isCorrect: boolean, explanation: string }",
			"Be concise (<= 3 sentences)."
		].join("\n");

		const payload: Record<string, unknown> = { type: q.type, question: q.question, answer };
		if (q.type === 'mcq') {
			payload["choices"] = q.choices;
			payload["correctOptionId"] = q.correctOptionId;
		} else {
			payload["expectedKeywords"] = q.expectedKeywords;
		}

		const user = JSON.stringify(payload);

		const completion = await this.env.AI.run('@cf/meta/llama-3-8b-instruct', {
			messages: [
				{ role: 'system', content: sys },
				{ role: 'user', content: user }
			]
		});

		let text = (completion as any).response ?? JSON.stringify(completion);
		let data = this.extractJson(text) as any;
		if (!data) {
			const retry = await this.env.AI.run('@cf/meta/llama-3-8b-instruct', {
				messages: [
					{ role: 'system', content: sys + "\nReturn only strict JSON: { isCorrect: boolean, explanation: string }" },
					{ role: 'user', content: user }
				]
			});
			text = (retry as any).response ?? JSON.stringify(retry);
			data = this.extractJson(text) as any;
		}
		if (!data || typeof data.isCorrect !== 'boolean') throw new Error('AI returned invalid evaluation');
		return { isCorrect: !!data.isCorrect, explanation: String(data.explanation || '') };
	}

	private async interpretMessageAI(st: StudyState, message: string): Promise<{ intent: 'score'|'question'|'answer'|'other'; parsedAnswer?: string }> {
		const sys = [
			"Classify user's message for a study buddy app.",
			"Return STRICT JSON: { intent: 'score'|'question'|'answer'|'other', parsedAnswer?: string }",
			"'score' if asking about performance. 'question' if asking for a new question. 'answer' if attempting to answer current question."
		].join("\n");

		const context = {
			topic: st.topic,
			lastQuestionPresent: !!st.lastQuestion,
			lastQuestionType: st.lastQuestion?.type ?? null
		};

		const user = `context: ${JSON.stringify(context)}\nmessage: ${message}`;

		const completion = await this.env.AI.run('@cf/meta/llama-3-8b-instruct', {
			messages: [
				{ role: 'system', content: sys },
				{ role: 'user', content: user }
			]
		});

		let text = (completion as any).response ?? JSON.stringify(completion);
		let data = this.extractJson(text) as any;
		if (!data) {
			const retry = await this.env.AI.run('@cf/meta/llama-3-8b-instruct', {
				messages: [
					{ role: 'system', content: sys + "\nReturn only strict JSON for the intent result." },
					{ role: 'user', content: user }
				]
			});
			text = (retry as any).response ?? JSON.stringify(retry);
			data = this.extractJson(text) as any;
		}
		const intent = (data && typeof data.intent === 'string') ? data.intent : 'other';
		return { intent, parsedAnswer: typeof data?.parsedAnswer === 'string' ? data.parsedAnswer : undefined } as any;
	}

	private extractJson(text: string): any {
		try {
			return JSON.parse(text);
		} catch {}
		const match = text.match(/\{[\s\S]*\}/);
		if (match) {
			try { return JSON.parse(match[0]); } catch {}
		}
		return null;
	}
}

export default StudySession;


