const asyncHandler = require('../middleware/async');
const Garde = require('../models/gardeModel');
const Analyse = require('../models/analyseModel');
const { REGLES_GARDE, gardeEnCours } = require('../utils/garde');

const QUI = 'nom prenom';

// Etat renvoye par toutes les routes : la garde en cours (ou null), les
// regles de tarif et les dernieres gardes avec leur nombre de dossiers.
const etat = async () => {
    const enCours = await gardeEnCours().populate('ouvertePar', QUI).lean();
    const dernieres = await Garde.find({ fin: { $ne: null } })
        .sort({ debut: -1 })
        .limit(10)
        .populate('ouvertePar', QUI)
        .populate('fermeePar', QUI)
        .lean();

    // Nombre de dossiers de garde crees pendant chaque garde.
    const compter = (g) =>
        Analyse.countDocuments({
            garde: true,
            createdAt: { $gte: g.debut, ...(g.fin ? { $lte: g.fin } : {}) },
        });
    if (enCours) enCours.dossiers = await compter(enCours);
    for (const g of dernieres) g.dossiers = await compter(g);

    return { enCours: enCours || null, regles: REGLES_GARDE, dernieres };
};

// GET /api/garde
exports.getGarde = asyncHandler(async (req, res) => {
    res.status(200).json({ success: true, data: await etat() });
});

// POST /api/garde/demarrer
exports.demarrerGarde = asyncHandler(async (req, res) => {
    // Une seule garde a la fois : si une garde est deja en cours, on la
    // renvoie telle quelle (deux personnes qui cliquent en meme temps).
    if (!(await gardeEnCours())) {
        await Garde.create({ debut: new Date(), ouvertePar: req.user._id });
    }
    res.status(200).json({ success: true, data: await etat() });
});

// POST /api/garde/terminer
exports.terminerGarde = asyncHandler(async (req, res) => {
    await Garde.updateMany(
        { fin: null },
        { $set: { fin: new Date(), fermeePar: req.user._id } }
    );
    res.status(200).json({ success: true, data: await etat() });
});
