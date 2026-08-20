'use strict';

const AiService = require('./Ai.service');

const saveVisualResult = async (req, res) => {
  try {
    const { aiid }   = req.params;
    const visualData = req.body;
    if (!aiid) return res.status(400).json({ success: false, message: 'aiid is required' });

    const session = await AiService.saveVisualResult(aiid, visualData);
    if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
    res.json({ success: true, data: session.lastVisual });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const getVisualResult = async (req, res) => {
  try {
    const session = await AiService.getVisualResult(req.params.aiid);
    if (!session?.lastVisual) {
      return res.status(404).json({ success: false, message: 'No visual result found' });
    }
    res.json({ success: true, data: session.lastVisual });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const getVisualsByUid = async (req, res) => {
  try {
    const sessions = await AiService.getVisualsByUid(req.params.uid);
    res.json({ success: true, count: sessions.length, data: sessions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

module.exports = {
  saveVisualResult,
  getVisualResult,
  getVisualsByUid,
};
