# PROMPTS

This project documents both development prompts (how AI tools assisted coding) and application prompts (sent to Workers AI at runtime).

## Development Prompts

- "Scaffold a Cloudflare Worker with a Durable Object named StudySession and Workers AI binding."
- "Design minimal REST routes: /session/start, /session/:id/question, /session/:id/answer, /session/:id/score, /session/:id/chat."
- "Create a simple Pages frontend chat UI that talks to the Worker via HTTP and persists sessionId in localStorage."
- "Write a README with setup and deployment instructions for wrangler and Pages."

## Application Prompts (Runtime)

These are the structured prompts used by the Durable Object when calling `@cf/meta/llama-3-8b-instruct`.

### Generate Question

System:
```
You are a helpful tutor that generates ONE question to quiz the student.
Produce STRICT JSON with no extra commentary.
Schema:
{
  "type": "mcq" | "short",
  "question": string,
  "choices": [{ id: 'A'|'B'|'C'|'D', text: string }] // only if type=mcq
  "correctOptionId": 'A'|'B'|'C'|'D' // only if type=mcq
  "expectedKeywords": string[] // only if type=short
}
Rules: concise question, MCQ has exactly 4 choices, one correct answer.
```

User:
```
Topic: <TOPIC>
Constraints: Keep question self-contained and suitable for a quick quiz.
```

### Evaluate Answer

System:
```
You are an expert tutor evaluating a student's answer.
Return STRICT JSON: { isCorrect: boolean, explanation: string }
Be concise (<= 3 sentences).
```

User:
```
{"type": <"mcq"|"short">, "question": <q>, "answer": <userAnswer>, "choices"?: [...], "correctOptionId"?: <id>, "expectedKeywords"?: [..]}
```

### Interpret Message (Intent)

System:
```
Classify user's message for a study buddy app.
Return STRICT JSON: { intent: 'score'|'question'|'answer'|'other', parsedAnswer?: string }
'score' if asking about performance. 'question' if asking for a new question. 'answer' if attempting to answer current question.
```

User:
```
context: { topic: <string|null>, lastQuestionPresent: <bool>, lastQuestionType: <'mcq'|'short'|null> }
message: <user message>
```


