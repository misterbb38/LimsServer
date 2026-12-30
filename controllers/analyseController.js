const asyncHandler = require('../middleware/async');
const mongoose = require('mongoose');
const Analyse = require('../models/analyseModel'); // Assurez-vous que le chemin est correct
const Historique = require('../models/historiqueModel'); // Assurez-vous que le chemin est correct
const Test = require('../models/testModel'); // Chemin à ajuster selon votre structure
const Partenaire = require('../models/PartenaireModel'); // Chemin à ajuster selon votre structure
const EtiquettePartenaire = require('../models/etiquettePartenaireModel'); // Chemin à ajuster selon votre structure
const { getNextId } = require('../middleware/idGenerator');
const { attacherAnteriorites } = require('../utils/anteriorites');
const { lireDateDossier, memeJour, jourFr } = require('../utils/dateDossier');
const { regleGarde, gardeEnCours, lireBooleen, prixDuTest } = require('../utils/garde');
const cloudinary = require('cloudinary').v2;


cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});


  



exports.createAnalyse = asyncHandler(async (req, res) => {
    const { userId, userOwn, tests, typeAnalyse, partenaireId, cliniquePartenaireId, statusPayement, avance = 0, pourcentageCouverture = 0, reduction = 0, typeReduction, pc1 = 0, pc2 = 0, deplacement = 0, dateDeRecuperation, paiements, modeTest, identifiantManuel, prescripteur = '' } = req.body;

    // Parsing du tableau paiements (peut arriver en string JSON via FormData).
    // Si paiements est fourni et non vide, on recalcule l'avance comme la
    // somme des montants des lignes (les modes detaillent juste COMMENT
    // l'avance a ete reglee).
    let paiementsArr = paiements;
    if (typeof paiementsArr === 'string') {
        try { paiementsArr = JSON.parse(paiementsArr); } catch (_) { paiementsArr = []; }
    }

    // Date du dossier choisie dans le formulaire (ancien resultat saisi
    // apres coup). Vide = date du jour. Verifiee avant tout envoi de
    // fichier et avant de consommer un numero de dossier.
    const dateDossier = lireDateDossier(req.body.dateDossier);
    if (dateDossier.erreur) {
        res.status(400);
        throw new Error(dateDossier.erreur);
    }
    let avanceCalcule = Number(avance) || 0;
    if (Array.isArray(paiementsArr) && paiementsArr.length > 0) {
        avanceCalcule = paiementsArr.reduce(
            (s, p) => s + (Number(p?.montant) || 0), 0
        );
    }

    let ordonnancePdfPath = null;
    if (req.file) {
        const result = await cloudinary.uploader.upload(req.file.path, {
            folder: 'ordonnances',
            use_filename: true,
            unique_filename: false,
            type: 'upload'
        });
        ordonnancePdfPath = result.secure_url;
    }

    let prixTotal = 0;
    let prixPartenaire = 0;
    let prixPatient = 0;

    // Numero d'analyse (dossier) : en MODE TEST, l'utilisateur le saisit
    // manuellement ; sinon generation automatique. On verifie l'unicite
    // du numero manuel pour eviter les doublons (le champ est unique).
    const isModeTest = modeTest === 'true' || modeTest === true;
    let identifiant;
    if (isModeTest && identifiantManuel && String(identifiantManuel).trim() !== '') {
      identifiant = String(identifiantManuel).trim();
      const identifiantExiste = await Analyse.findOne({ identifiant });
      if (identifiantExiste) {
        res.status(400);
        throw new Error(`Le numéro d'analyse "${identifiant}" existe déjà.`);
      }
    } else {
      identifiant = await getNextId('analyseId'); // Génération automatique
    }

    // Deduplication : un meme test ne doit jamais apparaitre 2 fois
    // dans une analyse (filet de securite cote serveur).
    const testsArr = Array.isArray(tests)
        ? Array.from(new Set(tests.map(String)))
        : tests;

    // Récupérer les détails des tests
    const testsDetails = await Test.find({ '_id': { $in: testsArr } });

    // Déterminer le type de partenaire qui pilote la TARIFICATION.
    // Priorité au partenaire assurance/IPM/sococim (partenaireId). Sinon,
    // si une clinique partenaire est choisie (cliniquePartenaireId de type
    // 'clinique'), on facture au prixClinique. Auparavant la clinique
    // n'affectait jamais le prix (l'analyse tombait au tarif PAF).
    let typePartenaire = null;
    if (partenaireId) {
      const partenaire = await Partenaire.findById(partenaireId);
      typePartenaire = partenaire?.typePartenaire || null;
    }
    if (!typePartenaire && cliniquePartenaireId) {
      const clinique = await Partenaire.findById(cliniquePartenaireId);
      if (clinique?.typePartenaire === 'clinique') typePartenaire = 'clinique';
    }

    // Tarif de garde : un dossier cree pendant une garde est un dossier de
    // garde, sauf si le formulaire dit explicitement le contraire (case
    // decochee, par exemple pour un ancien dossier saisi apres coup). La
    // valeur du B de garde ne s'applique que si une regle existe pour le
    // tarif du dossier (voir utils/garde.js).
    const gardeDemandee = lireBooleen(req.body.garde);
    const dossierDeGarde = gardeDemandee !== undefined
      ? gardeDemandee
      : Boolean(await gardeEnCours());
    const regleDeGarde = dossierDeGarde ? regleGarde(typePartenaire) : null;
    const valeurBGarde = regleDeGarde ? regleDeGarde.valeurB : null;

    // Calcul du prix total en fonction du type de partenaire
    testsDetails.forEach(test => {
      prixTotal += prixDuTest(test, typePartenaire, valeurBGarde);
    });

    // Ajouter pc1, pc2 et deplacement au prix total
    prixTotal += Number(pc1) + Number(pc2) + Number(deplacement);

    // Calcul du prix partenaire et du prix patient
    if (typePartenaire) {
        if (typePartenaire === 'clinique') {
          // Clinique : tout est facture a la clinique, le patient ne paie
          // rien au guichet.
          prixPartenaire = prixTotal;
          prixPatient = 0;
        } else {
          prixPartenaire = (prixTotal * pourcentageCouverture) / 100;
          prixPatient = prixTotal - prixPartenaire;
        }
      } else {
        prixPatient = prixTotal;
      }

    // Appliquer la réduction sur le prixPatient si applicable
    if (reduction && typeReduction) {
      if (typeReduction === 'montant') {
        prixPatient = Math.max(0, prixPatient - reduction);
      } else if (typeReduction === 'pourcentage') {
        prixPatient = Math.max(0, prixPatient - (prixPatient * reduction / 100));
      }
    }

    // Calcul du reliquat (utilise avanceCalcule qui prend en compte
    // les paiements multi-modes si fournis).
    const reliquat = prixPatient - avanceCalcule;

    // Statut paiement AUTOMATIQUE en fonction de la part patient.
    // Le client ne peut plus le forcer manuellement : la verite vient
    // de la comparaison entre paiements recus et prixPatient.
    // Cas particulier : quand un PARTENAIRE couvre 100% (clinique, ou
    // assurance/IPM a 100%), le patient ne paie rien -> le statut est
    // "Prise en charge" (pas "Payée" : rien n'a ete encaisse du patient).
    // Une part patient a 0 SANS partenaire (reduction 100%, prix nul)
    // reste "Payée".
    const estPriseEnCharge =
      prixPatient <= 0 &&
      (typePartenaire === 'clinique' || Number(pourcentageCouverture) >= 100) &&
      (partenaireId || cliniquePartenaireId);
    let statusPayementCalcule;
    if (prixPatient <= 0)
      statusPayementCalcule = estPriseEnCharge ? 'Prise en charge' : 'Payée';
    else if (avanceCalcule <= 0) statusPayementCalcule = 'Impayée';
    else if (avanceCalcule >= prixPatient) statusPayementCalcule = 'Payée';
    else statusPayementCalcule = 'Reliquat';

    // Création de l'analyse
    const nouvelleAnalyse = await Analyse.create({
      userId,
      // Liste dedoublonnee (celle qui a servi au prix) : un test envoye deux
      // fois etait facture une fois mais enregistre en double.
      tests: testsArr,
      typeAnalyse,
      prescripteur,
      identifiant,
      partenaireId: partenaireId || undefined,
      cliniquePartenaireId: cliniquePartenaireId || undefined,
      statusPayement: statusPayementCalcule,
      avance: avanceCalcule,
      prixTotal,
      prixPartenaire,
      prixPatient,
      reduction,
      typeReduction: typeReduction || undefined,
      pc1,
      pc2,
      deplacement,
      pourcentageCouverture,
      dateDeRecuperation,
      ordonnancePdf: ordonnancePdfPath,
      reliquat,
      paiements: Array.isArray(paiementsArr) ? paiementsArr : [],
      garde: dossierDeGarde,
      ...(regleDeGarde ? { gardeTarif: regleDeGarde.tarif, gardeValeurB: valeurBGarde } : {}),
      ...(dateDossier.date ? { createdAt: dateDossier.date } : {}),
    });

    // Étiquette partenaire (facturation) : assurance/ipm/sococim
    // (partenaireId) OU clinique (cliniquePartenaireId, facturee au
    // prixClinique). Sans ca, les cliniques n'apparaissaient pas dans la
    // page Facture(Partenaire).
    const partenaireFacture = partenaireId || cliniquePartenaireId || null;
    if (partenaireFacture && prixPartenaire > 0) {
      await EtiquettePartenaire.create({
        analyseId: nouvelleAnalyse._id,
        partenaireId: partenaireFacture,
        sommeAPayer: prixPartenaire,
        // Meme date que le dossier : la facture partenaire est groupee par
        // mois sur le createdAt de l'etiquette.
        createdAt: nouvelleAnalyse.createdAt,
      });
    }

    // Créer un nouvel historique avec le statut initial et l'associer à l'analyse créée
    const historique = await Historique.create({
      analyseId: nouvelleAnalyse._id,
      status: "Création",
      description: regleDeGarde
        ? `Création du processus. Tarif de garde : B à ${valeurBGarde} F.`
        : "Création du processus",
      updatedBy: userOwn, // Supposant que l'utilisateur créant l'analyse est celui qui met à jour l'historique
    });

    // Assurez-vous d'ajouter l'historique créé à l'analyse
    nouvelleAnalyse.historiques.push(historique._id);
    await nouvelleAnalyse.save(); // Sauvegardez l'analyse avec la référence à l'historique

    res.status(201).json({
      success: true,
      message: "Analyse créée avec succès",
      data: nouvelleAnalyse,
    });
});
// Obtenir toutes les analyses

exports.getAnalyses = asyncHandler(async (req, res) => {
    // ?leger=1 : pour les ecrans de liste (Analyses, accueil, compta). Sans
    // cela chaque ouverture de page telechargeait TOUS les dossiers avec
    // leurs resultats et les textes d'interpretation de chaque test
    // (plusieurs dizaines de Mo). Le detail complet d'un dossier reste
    // fourni par GET /api/analyse/:id.
    const leger = req.query.leger === '1';
    const analyses = await Analyse.find()
        .populate('userId', 'nom prenom email adresse  smsCount telephone dateNaissance age nip createdAt updatedAt sexe') // Inclure createdAt et updatedAt
        .populate('tests', leger
            ? 'nom categories categorie prixAssurance prixPaf prixSococim prixClinique prixIpm coeficiantB montantRecus'
            : 'nom description categories machineA machineB valeurMachineA valeurMachineB interpretationA interpretationB prixAssurance prixPaf prixSococim  prixClinique prixIpm coeficiantB  montantRecus')
        .populate('partenaireId', 'nom typePartenaire email')
        .populate('cliniquePartenaireId', 'nom typePartenaire telephone email')
        // Noms des parametres dans le detail de prelevement (tooltip de
        // la colonne Prelevement de la page Analyse).
        .populate('prelevement.parametres.testId', 'nom')
        .populate({
            path: 'historiques',
            select: 'status description date createdAt updatedAt', // Inclure createdAt et updatedAt pour historiques
            populate: {
                path: 'updatedBy',
                select: 'nom prenom logo profil createdAt updatedAt' // Inclure createdAt et updatedAt pour updatedBy
            },

        })

        .populate({
            path: 'resultat', // Modifier ici pour correspondre au champ de votre schéma Analyse qui contient les ID des résultats
            select: leger ? '_id' : 'valeur exceptions remarque controle qualitatif  interpretationA interpretationB methode dernierResultatAnterieur testId statutInterpretation typePrelevement lieuPrelevement statutMachine datePrelevement updatedBy createdAt updatedAt observations culture gram conclusion remarque',
            populate: leger ? undefined : [
                {
                    path: 'testId',
                    select: 'nom categories machineA machineB valeurMachineA valeurMachineB  valeur interpretationA interpretationB conclusions' // Assurez-vous que 'nom' est le champ du schéma Test contenant le nom du test
                },
                {
                    path: 'updatedBy',
                    select: 'nom prenom' // Sélection des champs 'nom' et 'prenom' de l'utilisateur qui a mis à jour
                }
            ]
        })
        .populate({
            path: 'fileResultat', // Ajouter le chemin vers fileResultat
            select: 'createdAt path updatedBy', // Sélectionner les champs nécessaires
            populate: {
                path: 'updatedBy',
                select: 'nom prenom' // Sélectionner les champs de l'utilisateur qui a mis à jour
            }
        });


    res.status(200).json({
        success: true,
        count: analyses.length,
        data: analyses
    });
});

// Un patient ou une clinique ne recoit les resultats saisis que si le
// dossier a ete valide biologiquement (et n'est pas annule). Le masquage
// n'etait fait qu'a l'ecran : les valeurs partaient quand meme au navigateur.
const masquerResultatsNonValides = (analyses) =>
    analyses.map((a) => {
        const o = a.toObject ? a.toObject() : a;
        const hist = o.historiques || [];
        const valide = hist.some((h) => h && h.status === 'Validé');
        const annule = hist.length > 0 && hist[hist.length - 1]?.status === 'Annulé';
        if (!valide || annule) o.resultat = [];
        return o;
    });

// obtenir les analyse d un patient

exports.getAnalysesPatient = asyncHandler(async (req, res) => {
    if (!req.user) {
        // Si aucun utilisateur n'est connecté, renvoyer une erreur ou une réponse indiquant que l'authentification est nécessaire
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    const userId = req.user._id; // Utilisez l'ID de l'utilisateur connecté

    const analyses = await Analyse.find({ userId: userId }) // Assurez-vous que ce champ correspond à votre modèle de base de données
        .populate('userId', 'nom prenom email adresse  smsCount telephone dateNaissance age nip createdAt updatedAt')
        .populate('userId', 'nom prenom email adresse  telephone dateNaissance age nip createdAt updatedAt sexe') // Inclure createdAt et updatedAt
        .populate('tests', 'nom description categories machineA machineB valeurMachineA valeurMachineB interpretationA interpretationB prixAssurance prixPaf prixIpm prixSococim  prixClinique coeficiantB  montantRecus') // Inclure createdAt et updatedAt
        .populate('partenaireId', 'nom typePartenaire email')
        .populate('cliniquePartenaireId', 'nom typePartenaire telephone email')
        // Noms des parametres dans le detail de prelevement (tooltip de
        // la colonne Prelevement de la page Analyse).
        .populate('prelevement.parametres.testId', 'nom')
        .populate({
            path: 'historiques',
            select: 'status description date createdAt updatedAt', // Inclure createdAt et updatedAt pour historiques
            populate: {
                path: 'updatedBy',
                select: 'nom prenom logo profil createdAt updatedAt' // Inclure createdAt et updatedAt pour updatedBy
            },

        })

        .populate({
            path: 'resultat', // Modifier ici pour correspondre au champ de votre schéma Analyse qui contient les ID des résultats
            select: 'valeur exceptions remarque controle qualitatif interpretationA interpretationB methode dernierResultatAnterieur testId statutInterpretation typePrelevement lieuPrelevement statutMachine datePrelevement updatedBy createdAt updatedAt observations culture gram conclusion',
            populate: [
                {
                    path: 'testId',
                    select: 'nom categories machineA machineB valeurMachineA valeurMachineB  valeur interpretationA interpretationB conclusions' // Assurez-vous que 'nom' est le champ du schéma Test contenant le nom du test
                },
                {
                    path: 'updatedBy',
                    select: 'nom prenom' // Sélection des champs 'nom' et 'prenom' de l'utilisateur qui a mis à jour
                }
            ]
        })
        .populate({
            path: 'fileResultat', // Ajouter le chemin vers fileResultat
            select: 'createdAt path updatedBy', // Sélectionner les champs nécessaires
            populate: {
                path: 'updatedBy',
                select: 'nom prenom' // Sélectionner les champs de l'utilisateur qui a mis à jour
            }
        });

    res.status(200).json({
        success: true,
        count: analyses.length,
        // Anteriorites calculees a la lecture, depuis les seuls dossiers
        // deja valides (voir utils/anteriorites.js).
        data: await attacherAnteriorites(masquerResultatsNonValides(analyses), { seulementValides: true })
    });
});


// analyse  par clinique

exports.getAnalysesClinique = asyncHandler(async (req, res) => {
    if (!req.user) {
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    if (req.user.userType !== 'partenaire') {
        return res.status(403).json({
            success: false,
            message: "Access forbidden: Clinique user type required"
        });
    }

    const partenaireId = req.user.partenaireId; // Récupérer le partenaire ID de l'utilisateur connecté

    if (!partenaireId) {
        return res.status(400).json({
            success: false,
            message: "Partenaire ID is required for clinique users"
        });
    }

    const analyses = await Analyse.find({ $or: [{ partenaireId: partenaireId }, { cliniquePartenaireId: partenaireId }] })
        .populate('userId', 'nom prenom email adresse  smsCount telephone dateNaissance age nip createdAt updatedAt sexe')
        .populate('tests', 'nom description categories machineA machineB valeurMachineA valeurMachineB interpretationA interpretationB prixAssurance prixPaf prixIpm prixSococim  prixClinique coeficiantB montantRecus')
        .populate('partenaireId', 'nom typePartenaire email')
        .populate('cliniquePartenaireId', 'nom typePartenaire telephone email')
        .populate({
            path: 'historiques',
            select: 'status description date createdAt updatedAt',
            populate: {
                path: 'updatedBy',
                select: 'nom prenom logo profil createdAt updatedAt'
            }
        })
        .populate({
            path: 'resultat',
            select: 'valeur exceptions remarque controle qualitatif interpretationA interpretationB methode dernierResultatAnterieur testId statutInterpretation typePrelevement lieuPrelevement statutMachine datePrelevement updatedBy createdAt updatedAt observations culture gram conclusion',
            populate: [
                {
                    path: 'testId',
                    select: 'nom categories machineA machineB valeurMachineA valeurMachineB valeur interpretationA interpretationB conclusions'
                },
                {
                    path: 'updatedBy',
                    select: 'nom prenom'
                }
            ]
        })
        .populate({
            path: 'fileResultat', // Ajouter le chemin vers fileResultat
            select: 'createdAt path updatedBy', // Sélectionner les champs nécessaires
            populate: {
                path: 'updatedBy',
                select: 'nom prenom' // Sélectionner les champs de l'utilisateur qui a mis à jour
            }
        });

    res.status(200).json({
        success: true,
        count: analyses.length,
        // Anteriorites calculees a la lecture, depuis les seuls dossiers
        // deja valides (voir utils/anteriorites.js).
        data: await attacherAnteriorites(masquerResultatsNonValides(analyses), { seulementValides: true })
    });
});

// Obtenir une analyse spécifique par ID

exports.getAnalyse = asyncHandler(async (req, res) => {
    const analyse = await Analyse.findById(req.params.id)
        .populate('userId', 'nom prenom email  smsCount adresse dateNaissance age nip telephone createdAt updatedAt sexe ')
        .populate('tests', 'nom description categories conclusions machineA machineB machineA machineB valeurMachineA valeurMachineB interpretationA interpretationB prixSococim prixAssurance prixPaf prixIpm prixClinique coeficiantB  montantRecus categorie')
        .populate('partenaireId', 'nom typePartenaire email')
        .populate('cliniquePartenaireId', 'nom typePartenaire telephone email')
        // Noms des parametres dans le detail de prelevement (tooltip de
        // la colonne Prelevement de la page Analyse).
        .populate('prelevement.parametres.testId', 'nom')
        .populate({
            path: 'historiques',
            select: 'status description date createdAt updatedAt', // Inclure createdAt et updatedAt pour historiques
            populate: {
                path: 'updatedBy',
                select: 'nom prenom logo profil createdAt updatedAt' // Inclure createdAt et updatedAt pour updatedBy
            },

        })

        .populate({
            path: 'resultat', // Modifier ici pour correspondre au champ de votre schéma Analyse qui contient les ID des résultats
            select: 'valeur exceptions remarque controle qualitatif interpretation dernierResultatAnterieur methode testId statutInterpretation interpretationA interpretationB typePrelevement lieuPrelevement statutMachine datePrelevement updatedBy createdAt updatedAt observations culture gram conclusion',
            populate: [
                {
                    path: 'testId',
                    select: 'nom categories machineA machineB valeurMachineA valeurMachineB valeur interpretationA interpretationB conclusions' // Assurez-vous que 'nom' est le champ du schéma Test contenant le nom du test
                },
                {
                    path: 'updatedBy',
                    select: 'nom prenom' // Sélection des champs 'nom' et 'prenom' de l'utilisateur qui a mis à jour
                }
            ]
        })
        .populate({
            path: 'fileResultat', // Ajouter le chemin vers fileResultat
            select: 'createdAt path updatedBy', // Sélectionner les champs nécessaires
            populate: {
                path: 'updatedBy',
                select: 'nom prenom' // Sélectionner les champs de l'utilisateur qui a mis à jour
            }
        });


    if (!analyse) {
        res.status(404);
        throw new Error('Analyse non trouvée');
    }

    // Anteriorites calculees a la lecture (NFS, LDL... compris). Un patient
    // ou une clinique ne voit que celles des dossiers deja valides.
    const externe = ['patient', 'partenaire'].includes(req.user && req.user.userType);
    const [complet] = await attacherAnteriorites([analyse.toObject()], { seulementValides: externe });

    res.status(200).json({
        success: true,
        data: complet
    });
});



  
// exports.updateAnalyse = asyncHandler(async (req, res) => {
//     const { userOwn, tests, typeAnalyse, partenaireId, statusPayement, avance = 0, pourcentageCouverture = 0, reduction = 0, typeReduction, pc1 = 0, pc2 = 0, deplacement = 0, dateDeRecuperation } = req.body;
//     let ordonnancePdfPath = req.file ? req.file.path : null;

//     let analyse = await Analyse.findById(req.params.id);
//     if (!analyse) {
//         return res.status(404).send('Analyse non trouvée');
//     }

//     let prixTotal = 0;
//     let prixPartenaire = 0;
//     let prixPatient = 0;
//     let typePartenaire = analyse.partenaireId ? (await Partenaire.findById(analyse.partenaireId)).typePartenaire : null;

//     if (partenaireId && mongoose.Types.ObjectId.isValid(partenaireId) && (!analyse.partenaireId || analyse.partenaireId.toString() !== partenaireId)) {
//         const partenaire = await Partenaire.findById(partenaireId);
//         if (!partenaire) {
//             return res.status(404).send('Partenaire non trouvé');
//         }
//         analyse.partenaireId = partenaire._id;
//         typePartenaire = partenaire.typePartenaire;
//     }

//     if (pourcentageCouverture !== undefined && analyse.pourcentageCouverture !== pourcentageCouverture) {
//         analyse.pourcentageCouverture = pourcentageCouverture;
//         if (analyse.pourcentageCouverture === 0) {
//             analyse.partenaireId = undefined;
//         }
//     }

//     const testsDetails = tests ? await Test.find({ '_id': { $in: tests } }) : analyse.tests;
//     testsDetails.forEach(test => {
//         if (typePartenaire === 'assurance') {
//             prixTotal += test.coeficiantB * test.prixAssurance;
//         } else if (typePartenaire === 'ipm') {
//             prixTotal += test.coeficiantB * test.prixIpm;
//         } else if (typePartenaire === 'sococim') {
//             prixTotal += test.coeficiantB * test.prixSococim;
//         } else if (typePartenaire === 'clinique') {
//             prixTotal += test.prixClinique;
//         } else {
//             prixTotal += test.coeficiantB * test.prixPaf;
//         }
//     });

//     // Ajouter pc1, pc2 et deplacement au prix total
//     prixTotal += Number(pc1) + Number(pc2) + Number(deplacement);

//     // Calcul du prix partenaire et du prix patient
//     if (typePartenaire) {
//         if (typePartenaire === 'clinique') {
//             prixPartenaire = prixTotal;
//             prixPatient = prixTotal;
//         } else {
//             prixPartenaire = (prixTotal * pourcentageCouverture) / 100;
//             prixPatient = prixTotal - prixPartenaire;
//         }
//     } else {
//         prixPatient = prixTotal;
//     }

//     if (reduction && typeReduction) {
//         if (typeReduction === 'montant') {
//             prixPatient = Math.max(0, prixPatient - reduction);
//         } else if (typeReduction === 'pourcentage') {
//             prixPatient = Math.max(0, prixPatient - (prixPatient * reduction / 100));
//         }
//     }

//     if (ordonnancePdfPath) {
//         analyse.ordonnancePdf = ordonnancePdfPath;
//     }
//     if (statusPayement) {
//         analyse.statusPayement = statusPayement;
//     }
//     if(typeAnalyse){
//         analyse.typeAnalyse = typeAnalyse;
//     }

//     // Ajout de la logique pour mettre à jour pc1, pc2, et deplacement
//     analyse.pc1 = Number(pc1);
//     analyse.pc2 = Number(pc2);
//     analyse.deplacement = Number(deplacement);
//     // Convertir la chaîne de caractères en Date, si dateDeRecuperation est fournie
//     if (dateDeRecuperation) {
//         analyse.dateDeRecuperation = new Date(dateDeRecuperation);
//     }

//     // Calcul du reliquat
//     const reliquat = prixPatient - avance;

//     analyse.tests = testsDetails.map(test => test._id); // Mise à jour des tests
//     analyse.prixTotal = prixTotal;
//     analyse.prixPartenaire = prixPartenaire;
//     analyse.prixPatient = prixPatient;
//     analyse.reduction = reduction;
//     analyse.typeReduction = typeReduction;
//     analyse.avance = avance;
//     analyse.reliquat = reliquat;

//     await analyse.save();

//     let etiquettePartenaire = await EtiquettePartenaire.findOne({ analyseId: analyse._id });
//     if (etiquettePartenaire) {
//         if (partenaireId && prixPartenaire > 0) {
//             // Mise à jour de l'étiquette existante même si le partenaire change
//             etiquettePartenaire.partenaireId = partenaireId;
//             etiquettePartenaire.sommeAPayer = prixPartenaire;
//             await etiquettePartenaire.save();
//         } else {
//             // Suppression de l'étiquette si l'analyse n'a plus de partenaire
//             await EtiquettePartenaire.findByIdAndDelete(etiquettePartenaire._id);
//         }
//     } else if (partenaireId) {
//         // Création d'une nouvelle étiquette si elle n'existe pas et qu'un partenaire est défini
//         await EtiquettePartenaire.create({
//             analyseId: analyse._id,
//             partenaireId,
//             sommeAPayer: prixPartenaire,
//         });
//     }

//     const historique = await Historique.create({
//         analyseId: analyse._id,
//         status: "Modification",
//         description: "Les informations de l'analyse ont été modifiées.",
//         updatedBy: userOwn,
//     });

//     analyse.historiques.push(historique._id);
//     await analyse.save();

//     res.status(200).json({
//         success: true,
//         data: analyse,
//     });
// });


exports.updateAnalyse = asyncHandler(async (req, res) => {
    const { userOwn, tests, typeAnalyse, partenaireId, cliniquePartenaireId, statusPayement, avance = 0, pourcentageCouverture = 0, reduction = 0, typeReduction, pc1 = 0, pc2 = 0, deplacement = 0, dateDeRecuperation, paiements, modeTest, identifiantManuel, prescripteur } = req.body;

    // Parsing identique a create : si paiements fournis, ils sont la
    // source de verite pour le calcul de l'avance.
    let paiementsArr = paiements;
    if (typeof paiementsArr === 'string') {
        try { paiementsArr = JSON.parse(paiementsArr); } catch (_) { paiementsArr = undefined; }
    }

    // Date du dossier : verifiee avant tout envoi de fichier.
    const dateDossierRecue = lireDateDossier(req.body.dateDossier);
    if (dateDossierRecue.erreur) {
        res.status(400);
        throw new Error(dateDossierRecue.erreur);
    }
    let avanceCalcule = Number(avance) || 0;
    if (Array.isArray(paiementsArr) && paiementsArr.length > 0) {
        avanceCalcule = paiementsArr.reduce(
            (s, p) => s + (Number(p?.montant) || 0), 0
        );
    }

    let ordonnancePdfPath = null;
    if (req.file) {
        const result = await cloudinary.uploader.upload(req.file.path, {
            folder: 'ordonnances',
            use_filename: true,
            unique_filename: false,
            type: 'upload'
        });
        ordonnancePdfPath = result.secure_url;
    }

    let analyse = await Analyse.findById(req.params.id);
    if (!analyse) {
        return res.status(404).json({ success: false, error: 'Analyse non trouvée', message: 'Analyse non trouvée' });
    }

    // Date du dossier modifiee dans le formulaire : on change le JOUR de
    // createdAt en gardant l'heure d'origine. Compte rendu, anteriorites,
    // facture partenaire et compta suivent cette date.
    let changementDate = null;
    if (dateDossierRecue.date) {
        const nouvelleDate = lireDateDossier(req.body.dateDossier, analyse.createdAt).date;
        if (nouvelleDate && !memeJour(nouvelleDate, analyse.createdAt)) {
            changementDate = `${jourFr(analyse.createdAt)} → ${jourFr(nouvelleDate)}`;
            analyse.createdAt = nouvelleDate;
        }
    }

    // Ancienne analyse sans detail de paiements : si le formulaire n'envoie
    // ni lignes de paiement ni avance, on garde l'avance deja enregistree
    // (sinon une analyse payee repassait en "Impayée" a la moindre modification).
    const aDesLignes = Array.isArray(paiementsArr) && paiementsArr.length > 0;
    const ancienSansDetail = !Array.isArray(analyse.paiements) || analyse.paiements.length === 0;
    if (!aDesLignes && req.body.avance === undefined && ancienSansDetail) {
        avanceCalcule = Number(analyse.avance) || 0;
    }

    // Mode test : mise a jour manuelle du numero d'analyse (identifiant),
    // avec verification d'unicite (en excluant l'analyse courante).
    const isModeTest = modeTest === 'true' || modeTest === true;
    if (isModeTest && identifiantManuel && String(identifiantManuel).trim() !== '') {
        const nouvelId = String(identifiantManuel).trim();
        if (nouvelId !== analyse.identifiant) {
            const existe = await Analyse.findOne({ identifiant: nouvelId, _id: { $ne: analyse._id } });
            if (existe) {
                res.status(400);
                throw new Error(`Le numéro d'analyse "${nouvelId}" existe déjà.`);
            }
            analyse.identifiant = nouvelId;
        }
    }

    // Clinique partenaire : mise a jour si fourni, ou retire si une chaine
    // vide est explicitement envoyee. (Affecte aussi la tarification plus
    // bas : facturation au prixClinique.)
    if (cliniquePartenaireId !== undefined) {
        analyse.cliniquePartenaireId = cliniquePartenaireId || undefined;
    }

    let prixTotal = 0;
    let prixPartenaire = 0;
    let prixPatient = 0;
    let typePartenaire = analyse.partenaireId ? ((await Partenaire.findById(analyse.partenaireId))?.typePartenaire || null) : null;

    if (partenaireId && mongoose.Types.ObjectId.isValid(partenaireId) && (!analyse.partenaireId || analyse.partenaireId.toString() !== partenaireId)) {
        const partenaire = await Partenaire.findById(partenaireId);
        if (!partenaire) {
            return res.status(404).json({ success: false, error: 'Partenaire non trouvé', message: 'Partenaire non trouvé' });
        }
        analyse.partenaireId = partenaire._id;
        typePartenaire = partenaire.typePartenaire;
    }

    if (pourcentageCouverture !== undefined && analyse.pourcentageCouverture !== pourcentageCouverture) {
        analyse.pourcentageCouverture = pourcentageCouverture;
        if (analyse.pourcentageCouverture === 0) {
            analyse.partenaireId = undefined;
            // Le partenaire est retire : on ne tarife plus a sa grille.
            typePartenaire = null;
        }
    }

    // Clinique : si aucune assurance/IPM/sococim active mais que l'analyse
    // est rattachee a une clinique partenaire, facturation au prixClinique
    // (coherent avec createAnalyse).
    if (!typePartenaire && analyse.cliniquePartenaireId) {
        const clinique = await Partenaire.findById(analyse.cliniquePartenaireId);
        if (clinique?.typePartenaire === 'clinique') typePartenaire = 'clinique';
    }

    // Deduplication des tests envoyes (filet de securite serveur :
    // un meme test ne doit jamais apparaitre 2 fois dans une analyse).
    const testsArr = Array.isArray(tests)
        ? Array.from(new Set(tests.map(String)))
        : tests;
    const testsDetails = testsArr ? await Test.find({ '_id': { $in: testsArr } }) : analyse.tests;

    // Tarif de garde : le dossier garde son statut (un dossier de garde
    // modifie le lendemain reste au tarif de garde, un dossier ordinaire
    // modifie pendant une garde n'y passe pas), sauf si le formulaire coche
    // ou decoche explicitement la case. La valeur du B deja appliquee au
    // dossier est conservee tant que son tarif ne change pas.
    const etaitDeGarde = Boolean(analyse.garde);
    const gardeDemandee = lireBooleen(req.body.garde);
    if (gardeDemandee !== undefined) analyse.garde = gardeDemandee;
    const regleDeGarde = analyse.garde ? regleGarde(typePartenaire) : null;
    const valeurBGarde = regleDeGarde
        ? ((analyse.gardeTarif === regleDeGarde.tarif && analyse.gardeValeurB) || regleDeGarde.valeurB)
        : null;
    analyse.gardeTarif = regleDeGarde ? regleDeGarde.tarif : undefined;
    analyse.gardeValeurB = valeurBGarde || undefined;
    let changementGarde = null;
    if (Boolean(analyse.garde) !== etaitDeGarde) {
        changementGarde = analyse.garde
            ? (valeurBGarde ? `Tarif de garde appliqué (B à ${valeurBGarde} F).` : 'Dossier marqué « garde ».')
            : 'Tarif de garde retiré.';
    }

    testsDetails.forEach(test => {
        prixTotal += prixDuTest(test, typePartenaire, valeurBGarde);
    });

    // Ajouter pc1, pc2 et deplacement au prix total
    prixTotal += Number(pc1) + Number(pc2) + Number(deplacement);

    // Calcul du prix partenaire et du prix patient
    if (typePartenaire) {
        if (typePartenaire === 'clinique') {
            // Clinique : tout facture a la clinique, patient a 0.
            prixPartenaire = prixTotal;
            prixPatient = 0;
        } else {
            prixPartenaire = (prixTotal * pourcentageCouverture) / 100;
            prixPatient = prixTotal - prixPartenaire;
        }
    } else {
        prixPatient = prixTotal;
    }

    if (reduction && typeReduction) {
        if (typeReduction === 'montant') {
            prixPatient = Math.max(0, prixPatient - reduction);
        } else if (typeReduction === 'pourcentage') {
            prixPatient = Math.max(0, prixPatient - (prixPatient * reduction / 100));
        }
    }

    if (ordonnancePdfPath) {
        analyse.ordonnancePdf = ordonnancePdfPath;
    }
    // Statut paiement : ignore la valeur du body, recalcule a partir
    // de avanceCalcule vs prixPatient (cf. plus bas, apres les
    // updates de prix).
    if(typeAnalyse){
        analyse.typeAnalyse = typeAnalyse;
    }

    // Prescripteur : mis a jour uniquement s'il est fourni dans le body
    // (chaine vide autorisee pour l'effacer).
    if (prescripteur !== undefined) {
        analyse.prescripteur = prescripteur;
    }

    // Ajout de la logique pour mettre à jour pc1, pc2, et deplacement
    analyse.pc1 = Number(pc1);
    analyse.pc2 = Number(pc2);
    analyse.deplacement = Number(deplacement);
    // Convertir la chaîne de caractères en Date, si dateDeRecuperation est fournie
    // Champ vide envoye par le formulaire = date effacee.
    if (dateDeRecuperation !== undefined) {
        analyse.dateDeRecuperation = dateDeRecuperation ? new Date(dateDeRecuperation) : null;
    }

    // Calcul du reliquat (avanceCalcule prend en compte les paiements
    // multi-modes s'ils sont fournis ; sinon retombe sur req.body.avance).
    const reliquat = prixPatient - avanceCalcule;

    // Statut paiement AUTOMATIQUE (comme dans createAnalyse).
    // Partenaire a 100% (clinique, assurance/IPM 100%) : le patient ne
    // paie rien -> "Prise en charge". Base sur les valeurs EFFECTIVES du
    // document (le body peut etre partiel).
    const estPriseEnCharge =
      prixPatient <= 0 &&
      (typePartenaire === 'clinique' ||
        Number(analyse.pourcentageCouverture) >= 100) &&
      (analyse.partenaireId || analyse.cliniquePartenaireId);
    let statusPayementCalcule;
    if (prixPatient <= 0)
      statusPayementCalcule = estPriseEnCharge ? 'Prise en charge' : 'Payée';
    else if (avanceCalcule <= 0) statusPayementCalcule = 'Impayée';
    else if (avanceCalcule >= prixPatient) statusPayementCalcule = 'Payée';
    else statusPayementCalcule = 'Reliquat';

    analyse.tests = testsDetails.map(test => test._id); // Mise à jour des tests
    analyse.prixTotal = prixTotal;
    analyse.prixPartenaire = prixPartenaire;
    analyse.prixPatient = prixPatient;
    analyse.reduction = reduction;
    analyse.typeReduction = typeReduction;
    analyse.avance = avanceCalcule;
    analyse.reliquat = reliquat;
    analyse.statusPayement = statusPayementCalcule;
    // Mise a jour du detail paiements seulement si le client envoie
    // explicitement le tableau (undefined = pas de modification).
    if (paiementsArr !== undefined) {
        analyse.paiements = Array.isArray(paiementsArr) ? paiementsArr : [];
    }

    await analyse.save();

    // Partenaire a facturer : assurance/ipm/sococim (partenaireId) OU
    // clinique (analyse.cliniquePartenaireId). Permet a la clinique
    // d'apparaitre dans Facture(Partenaire).
    const partenaireFacture = partenaireId || analyse.cliniquePartenaireId || null;
    let etiquettePartenaire = await EtiquettePartenaire.findOne({ analyseId: analyse._id });
    if (etiquettePartenaire) {
        if (partenaireFacture && prixPartenaire > 0) {
            // Mise à jour de l'étiquette existante même si le partenaire change
            etiquettePartenaire.partenaireId = partenaireFacture;
            etiquettePartenaire.sommeAPayer = prixPartenaire;
            // IMPORTANT : on REALIGNE toujours createdAt sur la date de
            // l'analyse. La facture partenaire est groupee par mois sur le
            // createdAt de l'etiquette : sans ca, un dossier d'aout dont on
            // change le partenaire en septembre bascule dans la facture de
            // septembre. Realigner (et pas seulement preserver) repare aussi
            // les etiquettes deja mal datees.
            if (analyse.createdAt) {
                etiquettePartenaire.createdAt = analyse.createdAt;
            }
            await etiquettePartenaire.save();
        } else {
            // Suppression de l'étiquette si l'analyse n'a plus de partenaire
            await EtiquettePartenaire.findByIdAndDelete(etiquettePartenaire._id);
        }
    } else if (partenaireFacture && prixPartenaire > 0) {
        // Création d'une nouvelle étiquette si elle n'existe pas.
        // IMPORTANT : createdAt = date de l'ANALYSE (pas la date du jour).
        // La facture partenaire est groupee par mois sur le createdAt de
        // l'etiquette : sans ca, un changement de partenaire en septembre
        // sur un dossier d'aout ferait apparaitre le dossier dans la
        // facture de septembre.
        await EtiquettePartenaire.create({
            analyseId: analyse._id,
            partenaireId: partenaireFacture,
            sommeAPayer: prixPartenaire,
            createdAt: analyse.createdAt,
        });
    }

    const historique = await Historique.create({
        analyseId: analyse._id,
        status: "Modification",
        description: [
            "Les informations de l'analyse ont été modifiées.",
            changementDate ? `Date du dossier : ${changementDate}.` : '',
            changementGarde || '',
        ].filter(Boolean).join(' '),
        updatedBy: userOwn,
    });

    analyse.historiques.push(historique._id);
    await analyse.save();

    res.status(200).json({
        success: true,
        data: analyse,
    });
});






// Supprimer une analyse
// exports.deleteAnalyse = asyncHandler(async (req, res) => {
//     const analyse = await Analyse.findByIdAndDelete(req.params.id);

//     if (!analyse) {
//         res.status(404);
//         throw new Error('Analyse non trouvée');
//     }


//     res.status(200).json({
//         success: true,
//         data: {},
//         message: 'Analyse supprimée avec succès'
//     });
// });

exports.deleteAnalyse = asyncHandler(async (req, res) => {
    // Rechercher l'analyse par ID
    const analyse = await Analyse.findByIdAndDelete(req.params.id);

    if (!analyse) {
        res.status(404);
        throw new Error('Analyse non trouvée');
    }

    // Supprimer l'étiquette associée si elle existe
    await EtiquettePartenaire.deleteMany({ analyseId: analyse._id });

    // Supprimer aussi ce qui n'existe que par ce dossier : sans cela, les
    // resultats d'un dossier supprime restaient en base et ressortaient
    // comme « anteriorite » dans les dossiers suivants du patient.
    await Promise.all([
        require('../models/resultatModel').deleteMany({ analyseId: analyse._id }),
        Historique.deleteMany({ _id: { $in: analyse.historiques || [] } }),
        require('../models/fileResultatModel').deleteMany({ analyseId: analyse._id }),
    ]);

    res.status(200).json({
        success: true,
        data: {},
        message: 'Analyse et étiquette associée supprimées avec succès'
    });
});



exports.getTestIdsByAnalyse = asyncHandler(async (req, res) => {
    const { analyseId } = req.params;

    if (!mongoose.isValidObjectId(analyseId)) {
        return res.status(400).json({ success: false, message: 'Invalid Analyse ID' });
    }

    try {
        // Ajoutez les champs 'machineA' et 'machineB' dans le populate pour les récupérer
        // On inclut aussi le type des interpretations (text/table/mixed) pour que
        // le frontend puisse activer automatiquement le statut d'interpretation
        // quand le parametre est de type 'mixed' (tableau + texte).
        const analyse = await Analyse.findById(analyseId)
            .populate('tests', '_id nom machineA machineB conclusions interpretationA.type interpretationB.type');

        if (!analyse) {
            return res.status(404).json({ success: false, message: 'Analyse not found' });
        }

        res.status(200).json({ success: true, data: analyse.tests });
    } catch (error) {
        console.error("Error retrieving test IDs:", error);
        res.status(500).json({ success: false, message: "Server error" });
    }
});


exports.getTopTests = asyncHandler(async (req, res) => {
    try {
        // Aggrégation pour compter les occurrences de chaque test
        const topTests = await Analyse.aggregate([
            // Décomposer le tableau de tests pour chaque analyse
            { $unwind: '$tests' },
            // Grouper par test et compter les occurrences
            {
                $group: {
                    _id: '$tests',
                    count: { $sum: 1 }
                }
            },
            // Trier par le nombre d'occurrences décroissant
            { $sort: { count: -1 } },
            // Limiter à 5 résultats
            { $limit: 5 },
            // Optionnel: joindre avec la collection de tests pour obtenir des détails supplémentaires
            {
                $lookup: {
                    from: 'tests', // Assurez-vous que ce nom correspond à votre collection de tests
                    localField: '_id',
                    foreignField: '_id',
                    as: 'testDetails'
                }
            },
            // Déplier les détails du test (nécessaire si vous utilisez $lookup)
            {
                $unwind: {
                    path: '$testDetails',
                    preserveNullAndEmptyArrays: false
                }
            },
            // Projeter le format désiré
            {
                $project: {
                    _id: 0,
                    testId: '$_id',
                    name: '$testDetails.nom',
                    count: 1
                }
            }
        ]);

        res.status(200).json({
            success: true,
            data: topTests
        });
    } catch (error) {
        console.error('Failed to retrieve top tests:', error);
        res.status(500).json({
            success: false,
            message: 'Server error while retrieving top tests'
        });
    }
});


// Contrôleur pour obtenir le nombre d'analyses par mois
exports.getAnalysesCountByMonth = asyncHandler(async (req, res) => {
    const year = req.query.year || new Date().getFullYear(); // Prendre l'année courante si aucune année n'est spécifiée

    const analysesPerMonth = await Analyse.aggregate([
        {
            $project: {
                month: { $month: "$createdAt" },
                year: { $year: "$createdAt" }
            }
        },
        {
            $match: {
                year: parseInt(year) // Assurer que l'année est un entier
            }
        },
        {
            $group: {
                _id: "$month",
                count: { $sum: 1 }
            }
        },
        {
            $sort: { _id: 1 } // Trier par mois de façon ascendante
        }
    ]);

    res.status(200).json({
        success: true,
        data: analysesPerMonth
    });
});

// Contrôleur pour obtenir le nombre d'utilisations de chaque test par mois
exports.getTestUsageByMonth = asyncHandler(async (req, res) => {
    const year = req.query.year ? parseInt(req.query.year) : new Date().getFullYear(); // Utiliser l'année courante si non spécifiée

    const testUsagePerMonth = await Analyse.aggregate([
        {
            // Filtre par année si spécifiée
            $match: {
                createdAt: {
                    $gte: new Date(`${year}-01-01T00:00:00.000Z`),
                    $lte: new Date(`${year}-12-31T23:59:59.999Z`)
                }
            }
        },
        {
            // Décomposer le tableau 'tests' pour travailler avec chaque test individuellement
            $unwind: '$tests'
        },
        {
            // Grouper par mois et par test
            $group: {
                _id: {
                    month: { $month: '$createdAt' },
                    test: '$tests'
                },
                count: { $sum: 1 }
            }
        },
        {
            // Joindre les détails du test à partir de la collection de tests
            $lookup: {
                from: 'tests', // Assurez-vous que ce nom correspond à votre collection de tests
                localField: '_id.test',
                foreignField: '_id',
                as: 'testDetails'
            }
        },
        {
            // Déplier les détails du test pour faciliter l'accès
            $unwind: '$testDetails'
        },
        {
            // Trier par mois et par test pour une lecture ordonnée
            $sort: {
                '_id.month': 1,
                'count': -1
            }
        },
        {
            // Reformater les résultats pour inclure les noms des tests et le mois
            $project: {
                _id: 0,
                month: '$_id.month',
                testName: '$testDetails.nom',
                testCount: '$count'
            }
        }
    ]);

    res.status(200).json({
        success: true,
        data: testUsagePerMonth
    });
});




