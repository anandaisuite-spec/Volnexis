'use strict';

const ChatLog = require('../../db/modules/chatLog.module');

const createSession = async ({ sessionId, uid, aiid, title, access }) => {
  const existing = await ChatLog.findOne({ aiid });
  if (existing) return existing;

  const session = new ChatLog({
    sessionId,
    uid,
    aiid,
    title:        title || `Chat · ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`,
    access:       access || 'beginner',
    conversation: [],
  });
  await session.save();
  return session;
};

const getByAiid = async (aiid) => {
  return ChatLog.findOne({ aiid });
};

const getBySessionId = async (sessionId) => {
  return ChatLog.findOne({ sessionId });
};

const getAllByUid = async (uid) => {
  return ChatLog.find(
    { uid },
    { sessionId: 1, uid: 1, aiid: 1, title: 1, access: 1, createdAt: 1, updatedAt: 1 },
  ).sort({ updatedAt: -1 });
};

const appendMessage = async (aiid, { role, content, uid, access }) => {
  return ChatLog.findOneAndUpdate(
    { aiid },
    {
      $push: { conversation: { role, content, timestamp: new Date() } },
      $set:  { updatedAt: new Date() },
      $setOnInsert: {
        aiid,
        sessionId: aiid,
        uid:    uid    || 'unknown',
        access: access || 'beginner',
        title:  content ? content.slice(0, 40) : 'New Chat',
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    },
    { returnDocument: 'after', upsert: true },
  );
};

const updateConversation = async (aiid, messages) => {
  return ChatLog.findOneAndUpdate(
    { aiid },
    { conversation: messages, updatedAt: new Date() },
    { returnDocument: 'after' },
  );
};

const updateMeta = async (aiid, { title, access }) => {
  const update = { updatedAt: new Date() };
  if (title  !== undefined) update.title  = title;
  if (access !== undefined) update.access = access;
  return ChatLog.findOneAndUpdate({ aiid }, update, { returnDocument: 'after' });
};

const deleteSession = async (aiid) => {
  return ChatLog.findOneAndDelete({ aiid });
};

module.exports = {
  createSession,
  getByAiid,
  getBySessionId,
  getAllByUid,
  appendMessage,
  updateConversation,
  updateMeta,
  deleteSession,
};
