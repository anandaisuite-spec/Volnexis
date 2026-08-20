'use strict';

const ChatService = require('./Chat.service');

const createSession = async (req, res) => {
  try {
    const { sessionId, uid, aiid, title, access } = req.body;
    if (!uid || !aiid) {
      return res.status(400).json({ success: false, message: 'uid and aiid are required' });
    }
    const session = await ChatService.createSession({ sessionId, uid, aiid, title, access });
    res.status(201).json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const getByAiid = async (req, res) => {
  try {
    const session = await ChatService.getByAiid(req.params.aiid);
    if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
    res.json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const getAllByUid = async (req, res) => {
  try {
    const sessions = await ChatService.getAllByUid(req.params.uid);
    res.json({ success: true, count: sessions.length, data: sessions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const appendMessage = async (req, res) => {
  try {
    const { role, content, uid, access } = req.body;
    if (!role || !content) {
      return res.status(400).json({ success: false, message: 'role and content are required' });
    }
    const session = await ChatService.appendMessage(req.params.aiid, { role, content, uid, access });
    res.json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const updateConversation = async (req, res) => {
  try {
    const { messages } = req.body;
    if (!Array.isArray(messages)) {
      return res.status(400).json({ success: false, message: 'messages must be an array' });
    }
    const session = await ChatService.updateConversation(req.params.aiid, messages);
    if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
    res.json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const updateMeta = async (req, res) => {
  try {
    const session = await ChatService.updateMeta(req.params.aiid, req.body);
    if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
    res.json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

const deleteSession = async (req, res) => {
  try {
    const session = await ChatService.deleteSession(req.params.aiid);
    if (!session) return res.status(404).json({ success: false, message: 'Session not found' });
    res.json({ success: true, message: 'Session deleted' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

module.exports = {
  createSession,
  getByAiid,
  getAllByUid,
  appendMessage,
  updateConversation,
  updateMeta,
  deleteSession,
};
