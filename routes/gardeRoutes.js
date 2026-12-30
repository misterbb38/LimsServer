const express = require('express');
const { getGarde, demarrerGarde, terminerGarde } = require('../controllers/gardeController');
const { protect, staffOnly } = require('../middleware/authMiddleware');

const router = express.Router();

// Le mode garde change la facturation : reserve au personnel du laboratoire.
router.use(protect, staffOnly);

router.get('/', getGarde);
router.post('/demarrer', demarrerGarde);
router.post('/terminer', terminerGarde);

module.exports = router;
