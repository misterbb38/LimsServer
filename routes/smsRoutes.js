const express = require('express');
const { sendSMS } = require('../controllers/smsController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

// Reserve au personnel du laboratoire (patients et partenaires exclus).
router.use(require('../middleware/authMiddleware').protect, require('../middleware/authMiddleware').staffOnly);

router.post('/send', protect, sendSMS);

module.exports = router;
