'use strict';

const ChatLog = require('../../db/modules/chatLog.module');

const saveVisualResult = async (aiid, visualData) => {
  return ChatLog.findOneAndUpdate(
    { aiid },
    {
      $set: {
        lastVisual: { ...visualData, scannedAt: new Date() },
        updatedAt:  new Date(),
      },
    },
    { returnDocument: 'after' },
  );
};

const getVisualResult = async (aiid) => {
  return ChatLog.findOne({ aiid }, { lastVisual: 1, aiid: 1, uid: 1 });
};

const getVisualsByUid = async (uid) => {
  return ChatLog.find(
    { uid, lastVisual: { $exists: true } },
    { aiid: 1, uid: 1, title: 1, lastVisual: 1, updatedAt: 1 },
  ).sort({ updatedAt: -1 });
};

module.exports = {
  saveVisualResult,
  getVisualResult,
  getVisualsByUid,
};
