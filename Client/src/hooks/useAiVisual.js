'use client';
import { useState, useCallback } from 'react';
import { saveVisualResult, getVisualResult } from '@/services/aiVisualService';

export function useAiVisual(aiid) {
  const [lastVisual, setLastVisual] = useState(null);
  const [saving,     setSaving]     = useState(false);

  const persistVisualResult = useCallback(async (visualData) => {
    if (!aiid) return;
    setSaving(true);
    try {
      const result = await saveVisualResult(aiid, visualData);
      if (result?.data) setLastVisual(result.data);
    } catch (err) {
      console.error('[useAiVisual] persist failed:', err.message);
    } finally {
      setSaving(false);
    }
  }, [aiid]);

  const loadLastVisual = useCallback(async () => {
    if (!aiid) return;
    try {
      const result = await getVisualResult(aiid);
      if (result?.data) setLastVisual(result.data);
    } catch (err) {
      console.error('[useAiVisual] load failed:', err.message);
    }
  }, [aiid]);

  return { lastVisual, saving, persistVisualResult, loadLastVisual };
}
