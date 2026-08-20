const BASE = '/api/chatlog';

function _getUid() {
  try { return JSON.parse(localStorage.getItem('volnexis_user') || '{}')?.uid || 'unknown'; }
  catch { return 'unknown'; }
}

/**
 * Idempotent: reads/creates the sessionStorage aiid, then POST /session
 * (server is find-or-create, so safe to call multiple times).
 * Returns { aiid, uid }.
 */
export const ensureSession = async ({ firstMessage = '', access = 'beginner' } = {}) => {
  let aiid = sessionStorage.getItem('volnexis_sessionId');
  if (!aiid) {
    aiid = crypto.randomUUID();
    sessionStorage.setItem('volnexis_sessionId', aiid);
  }
  const uid = _getUid();
  if (uid === 'unknown') return { aiid, uid }; // guest — skip persistence

  await fetch(`${BASE}/session`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({
      sessionId: aiid,
      aiid,
      uid,
      title:  firstMessage ? firstMessage.slice(0, 40) : 'New Chat',
      access,
    }),
  }).catch((e) => console.warn('[ensureSession] create failed', e));

  return { aiid, uid };
};

export const getSessionsByUid = async (uid) => {
  try {
    const res = await fetch(`${BASE}/getbyid/uid/${uid}`);
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('[ChatLogService] getSessionsByUid:', err);
    return null;
  }
};

export const getSessionByAiid = async (aiid) => {
  try {
    const res = await fetch(`${BASE}/getbyid/${aiid}`);
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('[ChatLogService] getSessionByAiid:', err);
    return null;
  }
};

export const createSession = async (payload) => {
  try {
    const res = await fetch(`${BASE}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('[ChatLogService] createSession:', err);
    return null;
  }
};

/**
 * Triggers AI-based title generation for a conversation.
 * The server analyses the conversation, calls Groq, and persists the result.
 * Returns the generated title string, or null on failure.
 */
export const generateTitle = async (aiid, { force = false } = {}) => {
  try {
    const res = await fetch(`${BASE}/${aiid}/generate-title`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ force }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.title ?? null;
  } catch (err) {
    console.error('[ChatLogService] generateTitle:', err);
    return null;
  }
};

export const appendMessage = async (aiid, role, content, { access = 'beginner' } = {}) => {
  try {
    const uid = _getUid();
    const res = await fetch(`${BASE}/${aiid}/message`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ role, content, uid, access }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('[ChatLogService] appendMessage:', err);
    return null;
  }
};
