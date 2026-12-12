// routes/calculer-nfsRoutes.js
const express = require('express')
const router = express.Router()

// Reserve au personnel du laboratoire (patients et partenaires exclus).
router.use(require('../middleware/authMiddleware').protect, require('../middleware/authMiddleware').staffOnly);
const { calculerNFS } = require('../controllers/calculer-nfsController')

// POST /api/calculer-nfs
router.post('/', require('../middleware/authMiddleware').protect, calculerNFS)

module.exports = router
