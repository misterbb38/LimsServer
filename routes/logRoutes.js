const express = require('express');
const { protect, staffOnly, authorize } = require('../middleware/authMiddleware');
const { getLogs, purgeLogs } = require('../controllers/logController');

const router = express.Router();

router.get('/', protect, staffOnly, getLogs);
router.delete('/purge', protect, authorize('superadmin'), purgeLogs);

module.exports = router;
