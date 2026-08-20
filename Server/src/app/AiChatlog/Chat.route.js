'use strict';

const express        = require('express');
const router         = express.Router();
const ChatController = require('./Chat.controller');

// NOTE: /getbyid/uid/:uid must be registered before /getbyid/:aiid
// so Express doesn't swallow "uid" as the :aiid param value.

router.post('/session',              ChatController.createSession);
router.get('/getbyid/uid/:uid',      ChatController.getAllByUid);
router.get('/getbyid/:aiid',         ChatController.getByAiid);
router.patch('/:aiid/message',       ChatController.appendMessage);
router.put('/:aiid/conversation',    ChatController.updateConversation);
router.patch('/:aiid/meta',          ChatController.updateMeta);
router.delete('/:aiid',              ChatController.deleteSession);

module.exports = router;
