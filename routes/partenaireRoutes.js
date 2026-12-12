const express = require('express');
const {
    createPartenaire,
    getPartenaires,
    getPartenaireById,
    updatePartenaire,
    deletePartenaire,
    importPartenairesFromExcel,
    
} = require('../controllers/partenaireController');

const { protect, staffOnly } = require('../middleware/authMiddleware');
const multer = require('multer');
const upload = multer({ dest: 'uploads/' });

const router = express.Router();

// Toutes les routes partenaires demandent une connexion.
router.use(protect, staffOnly);

router.post('/import', upload.single('file'), importPartenairesFromExcel);

router.route('/')
    .post(createPartenaire)
    .get(getPartenaires);

router.route('/:id')
    .get(getPartenaireById)
    .put(updatePartenaire)
    .delete(deletePartenaire);

module.exports = router;
