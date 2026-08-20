'use strict';

const express      = require('express');
const router       = express.Router();
const AiController = require('./Ai.controller');

// NOTE: /uid/:uid must be before /:aiid/result so Express doesn't
// match "uid" as the :aiid param.
router.get('/uid/:uid',       AiController.getVisualsByUid);
router.post('/:aiid/result',  AiController.saveVisualResult);
router.get('/:aiid/result',   AiController.getVisualResult);

module.exports = router;
