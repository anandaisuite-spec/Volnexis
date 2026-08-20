const BASE = '/api/aivisual';

export async function saveVisualResult(aiid, visualData) {
  const res = await fetch(`${BASE}/${aiid}/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(visualData),
  });
  if (!res.ok) throw new Error(`saveVisualResult failed: ${res.status}`);
  return res.json();
}

export async function getVisualResult(aiid) {
  const res = await fetch(`${BASE}/${aiid}/result`);
  if (!res.ok) return null;
  return res.json();
}

export async function getVisualsByUid(uid) {
  const res = await fetch(`${BASE}/uid/${uid}`);
  if (!res.ok) return { data: [] };
  return res.json();
}
