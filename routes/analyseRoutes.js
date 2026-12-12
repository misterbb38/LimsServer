const express = require('express');
const upload = require('../middleware/multer');

// Importation des fonctions du contrôleur d'analyse
const {
    createAnalyse,
    getAnalyses,
    getAnalysesPatient,
    getAnalysesClinique,
    getAnalyse,
    updateAnalyse,
    deleteAnalyse,
    getTestIdsByAnalyse,
    getTopTests,
    getAnalysesCountByMonth,
    getTestUsageByMonth,
    

} = require('../controllers/analyseController');

const { protect, staffOnly } = require('../middleware/authMiddleware');

const router = express.Router();

// Toutes les routes d'analyses demandent une connexion.
router.use(protect);

// Espaces patient et clinique partenaire : chacun ne lit que ses dossiers.
router.get('/patient', getAnalysesPatient);
router.get('/partenaire', getAnalysesClinique);

// Tout le reste est reserve au personnel du laboratoire.
router.use(staffOnly);

router.get('/:analyseId/tests', getTestIdsByAnalyse);
// Définir la route pour obtenir l'utilisation des tests par mois
router.get('/testusageparmois', getTestUsageByMonth);
router.get('/analyses-per-month', getAnalysesCountByMonth);
router.get('/analyseparmois', getAnalysesCountByMonth);
router.get('/toptests', getTopTests);



// Route pour créer une nouvelle analyse et obtenir toutes les analyses
router.route('/')
    .post(upload.single('ordonnancePdf'), createAnalyse) // Prend en charge le téléchargement de l'ordonnance PDF
    .get(getAnalyses)


// Routes pour obtenir, mettre à jour, et supprimer une analyse spécifique par son ID
router.route('/:id')
    .get(getAnalyse)
    .put(upload.single('ordonnancePdf'), updateAnalyse) // Prend en charge la mise à jour de l'ordonnance PDF
    .delete(deleteAnalyse);

module.exports = router;
