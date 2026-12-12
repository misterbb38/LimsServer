const asyncHandler = require('../middleware/async');
const Historique = require('../models/historiqueModel'); // Assurez-vous que le chemin vers votre modèle est correct
const Analyse = require('../models/analyseModel');
const Notification = require('../models/notificationModel');
const User = require('../models/userModel');

// Qui prevenir quand une analyse change d'etape.
const DESTINATAIRES = {
    'Échantillon collecté': ['technicien'],
    'Livré au laboratoire': ['technicien'],
    'Validation technique': ['medecin', 'docteur', 'biologiste'],
    'Validé': ['acceuil', 'accueil'],
    'Annulé': ['acceuil', 'accueil', 'technicien'],
};

// Cree les notifications de la cloche. Ne bloque jamais l'enregistrement
// de l'historique : une erreur ici est seulement journalisee.
const notifierEtape = async (analyse, status, auteurId) => {
    try {
        const roles = DESTINATAIRES[status];
        if (!roles) return;
        const destinataires = await User.find({ userType: { $in: roles } }).select('_id');
        const message = `Analyse ${analyse.identifiant || ''} : ${status}`;
        const docs = destinataires
            .filter((u) => String(u._id) !== String(auteurId || ''))
            .map((u) => ({ userId: u._id, message }));
        if (docs.length) await Notification.insertMany(docs);
    } catch (e) {
        console.error('Notification non creee :', e.message);
    }
};

// Qui peut poser les deux etapes de validation. La validation biologique
// signe le compte rendu : elle est reservee aux biologistes et medecins.
const VALIDATEURS = {
    'Validation technique': ['technicien', 'biologiste', 'docteur', 'medecin', 'superadmin'],
    'Validé': ['biologiste', 'docteur', 'medecin', 'superadmin'],
};

// Refuse (403/400) une validation que l'utilisateur n'a pas le droit de
// poser ou qui n'a pas de sens pour ce dossier. Renvoie le message d'erreur
// ou null.
const refusValidation = async (req, analyse, status) => {
    const roles = VALIDATEURS[status];
    if (!roles) return null;
    if (!roles.includes(req.user?.userType)) {
        return { code: 403, message: `Votre profil ne permet pas de poser l'étape « ${status} ».` };
    }
    const sansResultat =
        (analyse.resultat || []).length === 0 && (analyse.fileResultat || []).length === 0;
    if (sansResultat) {
        return { code: 400, message: 'Aucun résultat saisi : le dossier ne peut pas encore être validé.' };
    }
    if (status === 'Validé') {
        const deja = await Historique.exists({ _id: { $in: analyse.historiques }, status: 'Validé' });
        if (deja) return { code: 400, message: 'Ce dossier est déjà validé.' };
    }
    return null;
};

// Créer un nouvel historique
exports.createHistorique = asyncHandler(async (req, res) => {
    const { analyseId, status } = req.body;
    // La description est facultative : a defaut, le nom de l'etape.
    const description = String(req.body.description || '').trim() || status;

    // Trouver l'analyse correspondante et ajouter l'ID de l'historique au tableau d'historiques
    const analyse = await Analyse.findById(analyseId);
    if (!analyse) {
        res.status(404);
        throw new Error('Analyse non trouvée');
    }

    const refus = await refusValidation(req, analyse, status);
    if (refus) {
        res.status(refus.code);
        throw new Error(refus.message);
    }

    // L'auteur est toujours l'utilisateur connecte : c'est son nom qui
    // signe le compte rendu quand il valide.
    const updatedBy = req.user?._id || req.body.updatedBy;
    const historique = await Historique.create({
        analyseId,
        status,
        description,
        updatedBy
    });

    // Ajoutez l'historique à l'analyse
    analyse.historiques.push(historique._id);
    await analyse.save(); // Sauvegardez les modifications sur l'analyse

    await notifierEtape(analyse, status, updatedBy);

    // Répondre avec le nouvel historique créé
    res.status(201).json({ success: true, data: historique });

});

// Obtenir tous les historiques
exports.getHistoriques = asyncHandler(async (req, res) => {
    const historiques = await Historique.find()
        .populate('analyseId')
        .populate('updatedBy', 'nom prenom email')
    res.status(200).json({ success: true, count: historiques.length, data: historiques });
});

// Obtenir un historique spécifique par ID
exports.getHistorique = asyncHandler(async (req, res) => {
    const historique = await Historique.findById(req.params.id).populate('analyseId  updatedBy', 'nom prenom email');

    if (!historique) {
        res.status(404);
        throw new Error('Historique non trouvé');
    }

    res.status(200).json({ success: true, data: historique });
});

// Mettre à jour un historique
exports.updateHistorique = asyncHandler(async (req, res) => {
    let historique = await Historique.findById(req.params.id);

    if (!historique) {
        res.status(404);
        throw new Error('Historique non trouvé');
    }

    // Transformer une ligne existante en validation revient a valider : memes
    // droits, memes controles, et la ligne prend le nom de celui qui valide
    // (sinon le compte rendu est signe par l'auteur de l'ancienne ligne).
    // Seuls le statut et la description se modifient (pas le dossier lie).
    const maj = {};
    if (req.body.status !== undefined) maj.status = req.body.status;
    if (req.body.description !== undefined) maj.description = req.body.description;
    // Transformer une validation en autre chose revient a la retirer : meme
    // droit que pour la supprimer.
    const rolesOrigine = VALIDATEURS[historique.status];
    if (
        maj.status &&
        maj.status !== historique.status &&
        rolesOrigine &&
        !rolesOrigine.includes(req.user?.userType)
    ) {
        res.status(403);
        throw new Error(`Votre profil ne permet pas de modifier l'étape « ${historique.status} ».`);
    }
    if (maj.status && maj.status !== historique.status && VALIDATEURS[maj.status]) {
        const analyse = await Analyse.findOne({ historiques: historique._id });
        if (analyse) {
            const refus = await refusValidation(req, analyse, maj.status);
            if (refus) {
                res.status(refus.code);
                throw new Error(refus.message);
            }
        }
        maj.updatedBy = req.user?._id;
    } else {
        delete maj.updatedBy;
    }

    historique = await Historique.findByIdAndUpdate(req.params.id, maj, {
        new: true,
        runValidators: true
    });

    res.status(200).json({ success: true, data: historique });
});

// Supprimer un historique
exports.deleteHistorique = asyncHandler(async (req, res) => {
    const existant = await Historique.findById(req.params.id);

    if (!existant) {
        res.status(404);
        throw new Error('Historique non trouvé');
    }

    // Retirer une validation est reserve a ceux qui peuvent la poser.
    const roles = VALIDATEURS[existant.status];
    if (roles && !roles.includes(req.user?.userType)) {
        res.status(403);
        throw new Error(`Votre profil ne permet pas de retirer l'étape « ${existant.status} ».`);
    }

    const historique = await Historique.findByIdAndDelete(req.params.id);
    // La ligne ne doit pas rester referencee par le dossier.
    await Analyse.updateMany({ historiques: historique._id }, { $pull: { historiques: historique._id } });


    res.status(200).json({ success: true, data: {} });
});
