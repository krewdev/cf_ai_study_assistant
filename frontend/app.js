const $ = (sel) => document.querySelector(sel);
const messagesEl = $("#messages");
const topicInput = $("#topic-input");
const startBtn = $("#start-btn");
const askBtn = $("#ask-btn");
const scoreBtn = $("#score-btn");
const resetBtn = $("#reset-btn");
const msgInput = $("#message-input");
const sendBtn = $("#send-btn");
const statusEl = $("#session-status");

const API_BASE = window.CF_API_BASE || '';

let sessionId = localStorage.getItem('study_session_id') || null;
let topic = localStorage.getItem('study_session_topic') || null;

function captureDisabledState() {
  return {
    start: startBtn.disabled,
    ask: askBtn.disabled,
    score: scoreBtn.disabled,
    reset: resetBtn.disabled,
    msg: msgInput.disabled,
    send: sendBtn.disabled,
    status: statusEl.textContent,
  };
}

function applyDisabledState(state) {
  startBtn.disabled = state.start;
  askBtn.disabled = state.ask;
  scoreBtn.disabled = state.score;
  resetBtn.disabled = state.reset;
  msgInput.disabled = state.msg;
  sendBtn.disabled = state.send;
  statusEl.textContent = state.status;
}

async function withLoading(fn) {
  const prev = captureDisabledState();
  startBtn.disabled = true;
  askBtn.disabled = true;
  scoreBtn.disabled = true;
  resetBtn.disabled = true;
  msgInput.disabled = true;
  sendBtn.disabled = true;
  statusEl.textContent = 'Working...';
  try {
    return await fn();
  } finally {
    applyDisabledState(prev);
    // Re-sync enabled state based on active session
    setSessionActive(!!sessionId);
  }
}

function setSessionActive(active) {
  askBtn.disabled = !active;
  scoreBtn.disabled = !active;
  resetBtn.disabled = !active;
  msgInput.disabled = !active;
  sendBtn.disabled = !active;
  statusEl.textContent = active ? `Active session${topic ? ` on: ${topic}` : ''}` : 'No active session';
}

function addBubble(kind, text, meta) {
  const wrap = document.createElement('div');
  wrap.className = `bubble ${kind}`;
  wrap.textContent = text;
  if (meta) {
    const m = document.createElement('div');
    m.className = 'meta';
    m.textContent = meta;
    wrap.appendChild(document.createElement('br'));
    wrap.appendChild(m);
  }
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function api(path, init) {
  const url = API_BASE + path;
  const resp = await fetch(url, { headers: { 'content-type': 'application/json' }, ...init });
  const ct = resp.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await resp.json() : await resp.text();
  if (!resp.ok) throw new Error(typeof body === 'string' ? body : (body.error || 'Request failed'));
  return body;
}

async function startSession() {
  const t = topicInput.value.trim();
  if (!t) return;
  const res = await withLoading(() => api('/session/start', { method: 'POST', body: JSON.stringify({ topic: t }) }));
  sessionId = res.sessionId;
  topic = t;
  localStorage.setItem('study_session_id', sessionId);
  localStorage.setItem('study_session_topic', topic);
  setSessionActive(true);
  addBubble('bot', `Started a new session on "${topic}".`);
}

async function askQuestion() {
  if (!sessionId) return;
  const q = await withLoading(() => api(`/session/${sessionId}/question`, { method: 'POST', body: '{}' }));
  if (q.question?.type === 'mcq') {
    renderMcqQuestion(q.question.question, q.question.choices);
  } else {
    addBubble('bot', q.question.question, 'Short answer');
  }
}

async function sendMessage() {
  const text = msgInput.value.trim();
  if (!text || !sessionId) return;
  msgInput.value = '';
  addBubble('user', text);
  try {
    const res = await withLoading(() => api(`/session/${sessionId}/chat`, { method: 'POST', body: JSON.stringify({ message: text }) }));
    if (res.type === 'feedback') {
      addBubble('bot', `${res.correct ? '✅ Correct' : '❌ Incorrect'}\n${res.explanation || ''}`);
    } else if (res.type === 'question') {
      if (res.question?.type === 'mcq') {
        renderMcqQuestion(res.question.question, res.question.choices);
      } else {
        addBubble('bot', res.question.question, 'Short answer');
      }
    } else if (res.type === 'score') {
      addBubble('bot', `Score: ${res.correctAnswers}/${res.questionsAsked}${res.topic ? ` on ${res.topic}` : ''}`);
    } else if (res.error) {
      addBubble('bot', `Error: ${res.error}`);
    } else if (res.message) {
      addBubble('bot', res.message);
    } else {
      addBubble('bot', JSON.stringify(res));
    }
  } catch (e) {
    addBubble('bot', `Error: ${e.message}`);
  }
}

async function showScore() {
  if (!sessionId) return;
  const s = await withLoading(() => api(`/session/${sessionId}/score`, { method: 'GET' }));
  addBubble('bot', `Score: ${s.correctAnswers}/${s.questionsAsked}${s.topic ? ` on ${s.topic}` : ''}`);
}

async function resetSession() {
  await withLoading(async () => {
    if (sessionId) {
      try {
        await api(`/session/${sessionId}/reset`, { method: 'POST', body: '{}' });
      } catch (e) {
        // still proceed with client-side reset
      }
    }
  });
  sessionId = null;
  topic = null;
  localStorage.removeItem('study_session_id');
  localStorage.removeItem('study_session_topic');
  setSessionActive(false);
  addBubble('bot', 'Session reset. Start a new one with a topic.');
}

function renderMcqQuestion(question, choices) {
  const wrap = document.createElement('div');
  wrap.className = 'bubble bot';
  const textEl = document.createElement('div');
  textEl.textContent = question;
  wrap.appendChild(textEl);
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = 'Multiple-choice';
  wrap.appendChild(meta);
  const opts = document.createElement('div');
  opts.style.marginTop = '8px';
  opts.style.display = 'flex';
  opts.style.flexWrap = 'wrap';
  opts.style.gap = '8px';
  choices.forEach(c => {
    const btn = document.createElement('button');
    btn.textContent = `${c.id}) ${c.text}`;
    btn.addEventListener('click', async () => {
      // disable buttons to prevent double answers
      Array.from(opts.querySelectorAll('button')).forEach(b => b.disabled = true);
      addBubble('user', c.id);
      try {
        const res = await withLoading(() => api(`/session/${sessionId}/answer`, { method: 'POST', body: JSON.stringify({ answer: c.id }) }));
        addBubble('bot', `${res.correct ? '✅ Correct' : '❌ Incorrect'}\n${res.explanation || ''}`);
      } catch (e) {
        addBubble('bot', `Error: ${e.message}`);
      }
    });
    opts.appendChild(btn);
  });
  wrap.appendChild(opts);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

startBtn.addEventListener('click', () => startSession().catch(err => addBubble('bot', `Error: ${err.message}`)));
askBtn.addEventListener('click', () => askQuestion().catch(err => addBubble('bot', `Error: ${err.message}`)));
scoreBtn.addEventListener('click', () => showScore().catch(err => addBubble('bot', `Error: ${err.message}`)));
sendBtn.addEventListener('click', () => sendMessage());
msgInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMessage(); });
resetBtn.addEventListener('click', resetSession);

// On load
setSessionActive(!!sessionId);
if (sessionId && topic) {
  addBubble('bot', `Restored session on "${topic}".`);
}


