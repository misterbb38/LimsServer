const express = require('express');
const upload = require('../middleware/uploadMiddleware');
const {
    signup,
    login,
    getProfile,
    updateProfile,
    deleteUser,
    getSimpleUsers,
    getSimplePartenaireClinique,
    getNonPatientUsers,
    updateProfileUser,
    getPatientStatistics,
    getUserById } = require('../controllers/userController');
const { protect, staffOnly, optionalAuth } = require('../middleware/authMiddleware'); // Supposons que vous avez un middleware pour vérifier si l'utilisateur est admin



const router = express.Router();

router.post('/signup', optionalAuth, signup);
router.post('/login', login);
// Ajoutez cette route dans votre fichier de routeurs, par exemple `userRoutes.js`
router.get('/patient-stats/:year?', protect, staffOnly, getPatientStatistics);
router.put('/profile', protect, upload.single('logo'), updateProfileUser);
router.get('/profile', protect, getProfile);
router.get('/simpleusers', protect, staffOnly, getSimpleUsers);
router.get('/partenaireclinique', protect, staffOnly, getSimplePartenaireClinique);
router.get('/personnel', protect, staffOnly, getNonPatientUsers);
router.route('/:id').
    get(protect, staffOnly, getUserById)
    .put(protect, staffOnly, updateProfile)
    .delete(protect, staffOnly, deleteUser);


module.exports = router