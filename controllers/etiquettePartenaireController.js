const asyncHandler = require('express-async-handler');
const EtiquettePartenaire = require('../models/etiquettePartenaireModel');
const FactureReference = require('../models/factureReferenceModel');
const Analyse = require('../models/analyseModel');
const mongoose = require('mongoose');

// GET /api/eti/facture-reference?partenaireId=...&mois=...&annee=...
// Renvoie la reference de facture enregistree pour ce partenaire et
// cette periode (null si aucune : le front demandera une saisie).
exports.getFactureReference = asyncHandler(async (req, res) => {
    const { partenaireId, mois = '', annee = '' } = req.query;
    if (!partenaireId) {
        return res
            .status(400)
            .json({ success: false, message: 'partenaireId requis' });
    }
    const ref = await FactureReference.findOne({
        partenaireId,
        mois: String(mois),
        annee: String(annee),
    });
    res.json({ success: true, data: ref });
});

// POST /api/eti/facture-reference
// Enregistre (upsert) la reference saisie : une seule par
// partenaire + periode, reutilisee a chaque reimpression.
exports.saveFactureReference = asyncHandler(async (req, res) => {
    const { partenaireId, mois = '', annee = '', reference } = req.body;
    if (!partenaireId || !reference) {
        return res.status(400).json({
            success: false,
            message: 'partenaireId et reference requis',
        });
    }
    const ref = await FactureReference.findOneAndUpdate(
        { partenaireId, mois: String(mois), annee: String(annee) },
        {
            $setOnInsert: {
                reference,
                createdBy: req.user?._id,
            },
        },
        { new: true, upsert: true }
    );
    res.json({ success: true, data: ref });
});

// Créer une nouvelle étiquette partenaire
exports.createEtiquettePartenaire = asyncHandler(async (req, res) => {
    const { partenaireId, analyseId, sommeAPayer } = req.body;
    // createdAt = date de l'ANALYSE, pas la date du jour : la facture
    // partenaire est groupee par mois sur ce champ.
    const analyse = await Analyse.findById(analyseId).select('createdAt');
    const etiquettePartenaire = await EtiquettePartenaire.create({
        partenaireId,
        analyseId,
        sommeAPayer,
        ...(analyse?.createdAt ? { createdAt: analyse.createdAt } : {})
    });
    res.status(201).json({
        success: true,
        data: etiquettePartenaire
    });
});

// Obtenir toutes les étiquettes partenaires
exports.getEtiquettePartenaires = asyncHandler(async (req, res) => {
    const etiquettes = await EtiquettePartenaire.find()
        .populate('partenaireId', 'nom typePartenaire')
        .populate('analyseId', 'identifiant ');
    res.status(200).json({
        success: true,
        count: etiquettes.length,
        data: etiquettes
    });
});

// Obtenir une étiquette partenaire par ID
exports.getEtiquettePartenaireById = asyncHandler(async (req, res) => {
    const etiquette = await EtiquettePartenaire.findById(req.params.id)
        .populate('partenaireId', 'nom typePartenaire')
        .populate('analyseId', 'identifiant ');
    if (!etiquette) {
        res.status(404);
        throw new Error('Etiquette partenaire non trouvée');
    }
    res.status(200).json({
        success: true,
        data: etiquette
    });
});

// Mettre à jour une étiquette partenaire.
// On passe par un document + save() (et non findByIdAndUpdate) car
// Mongoose RETIRE createdAt de tout update de requete : la date de
// facturation serait ignoree en silence.
exports.updateEtiquettePartenaire = asyncHandler(async (req, res) => {
    const etiquette = await EtiquettePartenaire.findById(req.params.id);
    if (!etiquette) {
        res.status(404);
        throw new Error('Etiquette partenaire non trouvée');
    }

    const { statusPayement, datePayement, sommeAPayer, createdAt } = req.body;

    if (statusPayement !== undefined) etiquette.statusPayement = statusPayement;
    if (datePayement !== undefined) etiquette.datePayement = datePayement;
    if (sommeAPayer !== undefined) etiquette.sommeAPayer = sommeAPayer;

    // Date de facturation : c'est ELLE qui determine dans quel mois le
    // dossier apparait dans Facture(Partenaire). Modifiable a la main
    // pour rattacher un dossier au bon mois (saisie tardive, correction
    // de partenaire faite le mois suivant...).
    if (createdAt !== undefined) {
        const date = new Date(createdAt);
        if (isNaN(date.getTime())) {
            res.status(400);
            throw new Error('Date de facturation invalide');
        }
        etiquette.createdAt = date;
    }

    await etiquette.save();
    res.status(200).json({
        success: true,
        data: etiquette
    });
});

// Supprimer une étiquette partenaire
exports.deleteEtiquettePartenaire = asyncHandler(async (req, res) => {
    const etiquette = await EtiquettePartenaire.findByIdAndDelete(req.params.id);
    if (!etiquette) {
        res.status(404);
        throw new Error('Etiquette partenaire non trouvée');
    }
    res.status(200).json({
        success: true,
        data: {}
    });
});


// Fichier : controllers/etiquettePartenaireController.js

// Fichier : controllers/etiquettePartenaireController.js



exports.getEtiquettesStats = asyncHandler(async (req, res) => {
    const { year, partenaireId } = req.query;

    let matchQuery = {};
    if (year) {
        const startDate = new Date(`${year}-01-01`);
        const endDate = new Date(`${year}-12-31T23:59:59.999Z`);
        matchQuery.createdAt = { $gte: startDate, $lte: endDate };
    }
    if (partenaireId) {
        // Utilisez le mot-clé `new` pour créer un ObjectId
        matchQuery.partenaireId = new mongoose.Types.ObjectId(partenaireId);
    }

    const stats = await EtiquettePartenaire.aggregate([
        { $match: matchQuery },
        {
            $group: {
                _id: {
                    month: { $month: "$createdAt" },
                    partenaire: "$partenaireId"
                },
                totalSomme: { $sum: "$sommeAPayer" },
                count: { $sum: 1 }
            }
        },
        {
            $lookup: {
                from: "partenaires", // Assurez-vous que ce nom de collection est correct selon votre base de données MongoDB
                localField: "_id.partenaire",
                foreignField: "_id",
                as: "partenaireDetails"
            }
        },
        {
            $unwind: {
                path: "$partenaireDetails",
                preserveNullAndEmptyArrays: false
            }
        },
        {
            $sort: { "_id.month": 1 }
        },
        {
            $project: {
                month: "$_id.month",
                partenaire: "$partenaireDetails.nom",
                totalSomme: 1,
                count: 1,
                telephone: "$partenaireDetails.telephone",
                typePartenaire: "$partenaireDetails.typePartenaire"
            }
        }
    ]);

    res.status(200).json({
        success: true,
        data: stats
    });
});


// Contrôleur pour obtenir les étiquettes de chaque partenaire filtrables par mois et par année



// exports.getEtiquettesByPartenaire = asyncHandler(async (req, res) => {
//     const { mois, annee } = req.query;

//     let matchQuery = {};

//     if (annee) {
//         const startDate = new Date(`${annee}-01-01`);
//         const endDate = new Date(`${annee}-12-31T23:59:59.999Z`);
//         matchQuery.createdAt = { $gte: startDate, $lte: endDate };
//     }

//     if (mois) {
//         matchQuery['$expr'] = {
//             $eq: [{ $month: "$createdAt" }, parseInt(mois, 10)]
//         };
//     }

//     const stats = await EtiquettePartenaire.aggregate([
//         { $match: matchQuery },
//         {
//             $lookup: {
//                 from: "partenaires",
//                 localField: "partenaireId",
//                 foreignField: "_id",
//                 as: "partenaireDetails"
//             }
//         },
//         {
//             $unwind: {
//                 path: "$partenaireDetails",
//                 preserveNullAndEmptyArrays: false
//             }
//         },
//         {
//             $lookup: {
//                 from: "analyses",
//                 localField: "analyseId",
//                 foreignField: "_id",
//                 as: "analyseDetails"
//             }
//         },
//         {
//             $unwind: {
//                 path: "$analyseDetails",
//                 preserveNullAndEmptyArrays: true
//             }
//         },
//         {
//             $lookup: {
//                 from: "users",
//                 localField: "analyseDetails.userId",
//                 foreignField: "_id",
//                 as: "userDetails"
//             }
//         },
//         {
//             $unwind: {
//                 path: "$userDetails",
//                 preserveNullAndEmptyArrays: true
//             }
//         },
//         {
//             $group: {
//                 _id: "$partenaireId",
//                 totalSomme: { $sum: "$sommeAPayer" },
//                 count: { $sum: 1 },
//                 etiquettes: {
//                     $push: {
//                         _id: "$_id",
//                         sommeAPayer: "$sommeAPayer",
//                         createdAt: "$createdAt",
//                         analyse: {
//                             _id: "$analyseDetails._id",
//                             identifiant: "$analyseDetails.identifiant",
//                             user: {
//                                 _id: "$userDetails._id",
//                                 nom: "$userDetails.nom",
//                                 prenom: "$userDetails.prenom",
//                                 identifiant: "$userDetails.identifiant"
//                             }
//                         },
//                         partenaireId: "$partenaireId"
//                     }
//                 },
//                 partenaireDetails: { $first: "$partenaireDetails" }
//             }
//         },
//         {
//             $project: {
//                 partenaireId: "$_id",
//                 partenaire: "$partenaireDetails.nom",
//                 totalSomme: 1,
//                 count: 1,
//                 etiquettes: 1,
//                 telephone: "$partenaireDetails.telephone",
//                 typePartenaire: "$partenaireDetails.typePartenaire"
//             }
//         }
//     ]);

//     res.status(200).json({
//         success: true,
//         data: stats
//     });
// });

exports.getEtiquettesByPartenaire = asyncHandler(async (req, res) => {
    const { mois, dateDebut, dateFin } = req.query;
    // Un mois choisi sans annee ni intervalle additionnait ce mois sur toutes
    // les annees : on retient alors l'annee en cours.
    const annee =
        req.query.annee ||
        (mois && !dateDebut && !dateFin ? String(new Date().getFullYear()) : '');

    let matchQuery = {};

    if (annee) {
        const startDate = new Date(`${annee}-01-01`);
        const endDate = new Date(`${annee}-12-31T23:59:59.999Z`);
        matchQuery.createdAt = { $gte: startDate, $lte: endDate };
    }

    if (mois) {
        matchQuery['$expr'] = {
            $eq: [{ $month: "$createdAt" }, parseInt(mois, 10)]
        };
    }

    // Filtre par intervalle de dates (prioritaire / complementaire au
    // filtre mois-annee). dateFin est inclusive jusqu'a la fin de journee.
    if (dateDebut || dateFin) {
        matchQuery.createdAt = matchQuery.createdAt || {};
        if (dateDebut) matchQuery.createdAt.$gte = new Date(dateDebut);
        if (dateFin) {
            const fin = new Date(dateFin);
            fin.setHours(23, 59, 59, 999);
            matchQuery.createdAt.$lte = fin;
        }
    }

    const stats = await EtiquettePartenaire.aggregate([
        { $match: matchQuery },
        {
            $lookup: {
                from: "partenaires",
                localField: "partenaireId",
                foreignField: "_id",
                as: "partenaireDetails"
            }
        },
        {
            $unwind: {
                path: "$partenaireDetails",
                preserveNullAndEmptyArrays: false
            }
        },
        {
            $lookup: {
                from: "analyses",
                localField: "analyseId",
                foreignField: "_id",
                as: "analyseDetails"
            }
        },
        {
            $unwind: {
                path: "$analyseDetails",
                preserveNullAndEmptyArrays: true
            }
        },
        {
            $lookup: {
                from: "users",
                localField: "analyseDetails.userId",
                foreignField: "_id",
                as: "userDetails"
            }
        },
        {
            $unwind: {
                path: "$userDetails",
                preserveNullAndEmptyArrays: true
            }
        },
        {
            $group: {
                _id: "$partenaireId",
                totalSomme: { $sum: "$sommeAPayer" },
                count: { $sum: 1 },
                // Bornes de periode : premiere et derniere etiquette du
                // partenaire dans l'intervalle filtre.
                premiereDate: { $min: "$createdAt" },
                derniereDate: { $max: "$createdAt" },
                etiquettes: {
                    $push: {
                        _id: "$_id",
                        sommeAPayer: "$sommeAPayer",
                        statusPayement: "$statusPayement",
                        datePayement: "$datePayement",
                        createdAt: "$createdAt",
                        pourcentageCouverture: "$analyseDetails.pourcentageCouverture", // Ajouter ce champ
                        analyse: {
                            _id: "$analyseDetails._id",
                            identifiant: "$analyseDetails.identifiant",
                            user: {
                                _id: "$userDetails._id",
                                nom: "$userDetails.nom",
                                prenom: "$userDetails.prenom",
                                identifiant: "$userDetails.identifiant"
                            }
                        },
                        partenaireId: "$partenaireId"
                    }
                },
                partenaireDetails: { $first: "$partenaireDetails" }
            }
        },
        {
            $project: {
                partenaireId: "$_id",
                partenaire: "$partenaireDetails.nom",
                totalSomme: 1,
                count: 1,
                premiereDate: 1,
                derniereDate: 1,
                etiquettes: 1,
                telephone: "$partenaireDetails.telephone",
                typePartenaire: "$partenaireDetails.typePartenaire"
            }
        }
    ]);

    res.status(200).json({
        success: true,
        data: stats
    });
});


