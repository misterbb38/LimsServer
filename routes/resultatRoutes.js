const express = require('express');
const { protect } = require('../middleware/authMiddleware');

// Importez vos contrôleurs de résultats
const {
    createResultat,
    getAllResultats,
    getResultatById,
    updateResultat,
    deleteResultat,
    envoyerCourbe
} = require('../controllers/resultatController');
const upload = require('../middleware/uploadMiddleware');

const router = express.Router();

// Reserve au personnel du laboratoire (patients et partenaires exclus).
router.use(require('../middleware/authMiddleware').protect, require('../middleware/authMiddleware').staffOnly);

// Route pour créer un nouveau résultat et obtenir tous les résultats
router.route('/')
    .post(protect, createResultat) // Créer un nouveau résultat
    .get(protect, getAllResultats); // Obtenir tous les résultats

// Courbe d'un resultat (image), a declarer avant les routes "/:id"
router.post('/courbe', protect, upload.single('courbe'), envoyerCourbe);

// Routes pour obtenir, mettre à jour, et supprimer un résultat spécifique par son ID
router.route('/:id')
    .get(protect, getResultatById) // Obtenir un résultat par son ID
    .put(protect, updateResultat) // Mettre à jour un résultat
    .delete(protect, deleteResultat); // Supprimer un résultat

module.exports = router;
