const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const asyncHandler = require('../middleware/async.js');
const User = require('../models/userModel'); // Ajustez le chemin selon votre structure
const Notification = require('../models/notificationModel.js')
const cloudinary = require('../config/cloudinaryConfig');
const { getNextNip } = require('../middleware/idGenerator');
const { STAFF } = require('../middleware/authMiddleware');
const Analyse = require('../models/analyseModel');
const { accorderAge } = require('../utils/agePatient');

// const Counter = require('../models/Counter');


// Fonction pour obtenir le prochain identifiant séquentiel(logique 1)
// async function getNextId(typeId) {
//   const counter = await Counter.findByIdAndUpdate(typeId, { $inc: { seq: 1 } }, { new: true, upsert: true });
//   return counter.seq.toString(36).padStart(5, '0').toUpperCase();
// }



// Middleware pour générer un token JWT

// Fonction pour générer un token JWT
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: '7d', // Expiration dans 7 jours
  });
};

// Inscription d'un nouvel utilisateur


exports.signup = asyncHandler(async (req, res) => {
  const { nom, prenom, email, dateNaissance, password, adresse, telephone, userType, partenaireId, age, sexe, forcePhone } = req.body;

  // Qui peut creer quel type de compte :
  //  - sans connexion : uniquement un compte patient ;
  //  - personnel connecte : tout sauf superadmin ;
  //  - superadmin : tout.
  const typeDemande = String(userType || 'patient').toLowerCase().trim();
  const typeAppelant = req.user?.userType;
  const estPersonnel = STAFF.includes(typeAppelant);
  if (typeDemande !== 'patient' && !estPersonnel) {
    res.status(403);
    throw new Error('Seul le personnel connecté peut créer ce type de compte.');
  }
  if (typeDemande === 'superadmin' && typeAppelant !== 'superadmin') {
    res.status(403);
    throw new Error('Seul un superadmin peut créer un compte superadmin.');
  }
  if (typeof password !== 'string' || !password) {
    res.status(400);
    throw new Error('Le mot de passe est requis');
  }

  // Numéro déjà enregistré : plusieurs patients PEUVENT partager le même
  // téléphone, mais on demande une confirmation. Si un téléphone est
  // fourni et déjà présent et que l'utilisateur n'a pas encore confirmé
  // (forcePhone), on renvoie 409 avec les infos du patient existant pour
  // afficher un popup côté front. Si forcePhone est vrai, on crée le
  // doublon sans blocage.
  if (telephone && !forcePhone) {
    const existingPhone = await User.findOne({ telephone });
    if (existingPhone) {
      const nomComplet = `${existingPhone.prenom || ''} ${existingPhone.nom || ''}`.trim();
      return res.status(409).json({
        success: false,
        phoneExists: true,
        existingPatient: {
          nom: existingPhone.nom,
          prenom: existingPhone.prenom,
          nip: existingPhone.nip,
        },
        message: `Le numéro ${telephone} est déjà enregistré pour ${nomComplet} (NIP ${existingPhone.nip}). Voulez-vous quand même créer ce nouveau patient avec ce numéro ?`,
      });
    }
  }

  const nip = await getNextNip(); // Générer le NIP

  // Age et date de naissance toujours accordes (voir utils/agePatient.js)
  const naissance = accorderAge({ dateNaissance, age }, {});

  // Créer un nouvel utilisateur
  const user = await User.create({
    nom,
    prenom,
    email,
    dateNaissance: naissance.dateNaissance ?? dateNaissance,
    password, // Sera hashé automatiquement par le hook pre 'save'
    adresse,
    telephone,
    age: naissance.age ?? age,
    sexe,
    nip,
    userType: typeDemande,
    partenaireId: estPersonnel ? partenaireId : undefined,
  });

  if (user) {
    res.status(201).json({
      _id: user._id,
      nom: user.nom,
      prenom: user.prenom,
      email: user.email,
      adresse: user.adresse,
      telephone: user.telephone,
      sexe: user.sexe,
      userType: user.userType,
      partenaireId: user.partenaireId, // Inclure le partenaireId dans la réponse
      token: generateToken(user._id), // Envoi du token JWT pour authentification immédiate
    });
  } else {
    res.status(400);
    throw new Error('Données d\'utilisateur invalides');
  }
});


// // Connexion d'un utilisateur
exports.login = asyncHandler(async (req, res) => {
  const { password, nip } = req.body;

  // Des chaines uniquement : un objet ({"$gt": ""}) servirait d'operateur
  // de requete, et un mot de passe absent faisait planter la comparaison.
  if (typeof nip !== 'string' || typeof password !== 'string' || !nip || !password) {
    res.status(401);
    throw new Error('Email ou mot de passe invalide');
  }

  // Trouver l'utilisateur par email
  const user = await User.findOne({ nip });

  // Vérifier le mot de passe et l'existence de l'utilisateur
  if (user && (await user.isCorrectPassword(password))) {
    // Vérifier si la clé d'accès est expirée

    res.json({
      _id: user._id,
      nom: user.nom,
      prenom: user.prenom,
      email: user.email,
      adresse: user.adresse,
      telephone: user.telephone,
      adresse: user.adresse,
      devise: user.devise,
      userType: user.userType, // Envoyer le type d'utilisateur pour utilisation côté front
      partenaireId: user.partenaireId, // Inclure le partenaireId dans la réponse
      logo: user.logo,
      token: generateToken(user._id), // Générer un nouveau token pour la session
    });

  } else {
    res.status(401);
    throw new Error('Email ou mot de passe invalide');
  }
});







// Obtenir le profil de l'utilisateur
exports.getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);

  if (user) {
    res.json({
      _id: user._id,
      nom: user.nom,
      prenom: user.prenom,
      email: user.email,
      adresse: user.adresse,
      telephone: user.telephone,
      userType: user.userType,
      logo: user.logo,
      nomEntreprise: user.nomEntreprise,
      couleur: user.couleur,
      devise: user.devise,
      site: user.site,
      // Titres affiches sous le nom du validateur dans le PDF
      profil: user.profil,
    });
  } else {
    res.status(404);
    throw new Error('Utilisateur non trouvé.');
  }
});




exports.updateProfile = asyncHandler(async (req, res) => {
  const userId = req.params.id;
  let { email, telephone, password, forcePhone, ...updateData } = req.body;

  // Récupérer l'utilisateur de la base de données
  const user = await User.findById(userId);

  // Si aucun utilisateur n'est trouvé, retourner une erreur
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur non trouvé.' });
  }

  // Seul un superadmin modifie un compte superadmin ou en cree un par
  // changement de type. L'identifiant technique n'est jamais modifiable.
  delete updateData._id;
  const appelantSuperadmin = req.user?.userType === 'superadmin';
  const typeVise = updateData.userType ? String(updateData.userType).toLowerCase().trim() : null;
  if (!appelantSuperadmin && (user.userType === 'superadmin' || typeVise === 'superadmin')) {
    return res.status(403).json({
      success: false,
      message: 'Seul un superadmin peut modifier un compte superadmin.',
    });
  }

  // Age et date de naissance toujours accordes : corriger l'age seul met
  // aussi a jour la date de naissance (sinon l'ancien age resterait affiche
  // sur les comptes rendus), et inversement.
  Object.assign(
    updateData,
    accorderAge(
      { dateNaissance: updateData.dateNaissance, age: updateData.age },
      user
    )
  );

  // Si un nouveau mot de passe est fourni, le hacher
  if (password) {
    const salt = await bcrypt.genSalt(10);
    password = await bcrypt.hash(password, salt);
    updateData.password = password;
  }

  // Vérifier l'unicité de l'email et du téléphone s'ils sont modifiés
  if (email) {
    const emailExists = await User.findOne({ email, _id: { $ne: userId } });
    if (emailExists) {
      return res.status(400).json({ message: "L'email est déjà utilisé par un autre compte." });
    } else {
      updateData.email = email;
    }
  }

  if (telephone) {
    // Plusieurs patients peuvent partager un numero : si le telephone est
    // deja utilise par un autre compte et que l'utilisateur n'a pas encore
    // confirme (forcePhone), on renvoie 409 pour afficher un popup. Avec
    // forcePhone=true, on accepte le doublon.
    const telephoneExists = await User.findOne({ telephone, _id: { $ne: userId } });
    if (telephoneExists && !forcePhone) {
      const nomComplet = `${telephoneExists.prenom || ''} ${telephoneExists.nom || ''}`.trim();
      return res.status(409).json({
        success: false,
        phoneExists: true,
        existingPatient: {
          nom: telephoneExists.nom,
          prenom: telephoneExists.prenom,
          nip: telephoneExists.nip,
        },
        message: `Le numéro ${telephone} est déjà enregistré pour ${nomComplet} (NIP ${telephoneExists.nip}). Voulez-vous quand même enregistrer ce patient avec ce numéro ?`,
      });
    }
    updateData.telephone = telephone;
  }

  // Générer un NIP uniquement si l'utilisateur n'en a pas déjà un
  if (!user.nip) {
    const nip = await getNextNip();
    updateData.nip = nip;
  }

  const updatedUser = await User.findByIdAndUpdate(userId, updateData, {
    new: true,
    runValidators: true,
    context: 'query' // Nécessaire pour les validations Mongoose sur update
  }).select('-password');

  if (updatedUser) {
    res.json({ success: true, data: updatedUser, message: 'deja a jour' });
  } else {
    res.status(404).json({ message: 'Utilisateur non trouvé.' });
  }
});


// // Modifier le profil de l'utilisateur
// exports.updateProfileUser = asyncHandler(async (req, res) => {
//   const user = await User.findById(req.user._id);

//   if (user) {
//     user.nom = req.body.nom || user.nom;
//     user.prenom = req.body.prenom || user.prenom;
//     user.email = req.body.email || user.email;
//     user.nomEntreprise = req.body.nomEntreprise || user.nomEntreprise;
//     user.adresse = req.body.adresse || user.adresse;
//     user.site = req.body.site || user.site;
//     user.telephone = req.body.telephone || user.telephone;
//     user.telephone = req.body.telephone || user.telephone;
//     user.userType = req.body.userType || user.userType;
//     user.devise = req.body.devise || user.devise;
//     user.couleur = req.body.couleur || user.couleur;

//     // Mettre à jour le logo seulement si un nouveau fichier a été uploadé
//     if (req.file) {
//       user.logo = req.file.path;
//     }
//     user.devise = req.body.devise || user.devise;

//     // Vérifiez si un nouveau mot de passe est fourni
//     if (req.body.password) {
//       // Hacher le nouveau mot de passe avant de le sauvegarder
//       const salt = await bcrypt.genSalt(10);
//       user.password = await bcrypt.hash(req.body.password, salt);
//     }

//     const updatedUser = await user.save();

//     res.json({
//       _id: updatedUser._id,
//       nom: updatedUser.nom,
//       prenom: updatedUser.prenom,
//       email: updatedUser.email,
//       adresse: updatedUser.adresse,
//       telephone: updatedUser.telephone,
//       userType: updatedUser.userType,
//       logo: updatedUser.logo, // Assurez-vous que votre client gère correctement le chemin du fichier
//       devise: updatedUser.devise,
//       token: generateToken(updatedUser._id), // Générer un nouveau token avec le profil mis à jour
//     });
//   } else {
//     res.status(404);
//     throw new Error('Utilisateur non trouvé.');
//   }
// });

exports.updateProfileUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);

  if (user) {
    user.nom = req.body.nom || user.nom;
    user.prenom = req.body.prenom || user.prenom;
    user.email = req.body.email || user.email;
    user.nomEntreprise = req.body.nomEntreprise || user.nomEntreprise;
    user.adresse = req.body.adresse || user.adresse;
    user.site = req.body.site || user.site;
    user.telephone = req.body.telephone || user.telephone;
    // Le type de compte ne se change pas depuis son propre profil (un
    // patient pouvait se declarer superadmin).
    user.devise = req.body.devise || user.devise;
    user.couleur = req.body.couleur || user.couleur;
    // Titres / qualifications affichees sous le nom dans le PDF.
    // On accepte la chaine vide pour permettre de vider le champ.
    if (req.body.profil !== undefined) user.profil = req.body.profil;

    if (req.file) {
      const result = await cloudinary.uploader.upload(req.file.path, {
        folder: 'userSignature',
        use_filename: true,
        unique_filename: false,
        type: 'upload'
      });
      user.logo = result.secure_url;
    }

    if (req.body.password) {
      // Le hook pre('save') du modele hache deja le mot de passe : le hacher
      // ici aussi le hachait deux fois et rendait la connexion impossible.
      user.password = req.body.password;
    }

    const updatedUser = await user.save();

    res.json({
      _id: updatedUser._id,
      nom: updatedUser.nom,
      prenom: updatedUser.prenom,
      email: updatedUser.email,
      adresse: updatedUser.adresse,
      telephone: updatedUser.telephone,
      userType: updatedUser.userType,
      logo: updatedUser.logo,
      devise: updatedUser.devise,
      nomEntreprise: updatedUser.nomEntreprise,
      couleur: updatedUser.couleur,
      site: updatedUser.site,
      profil: updatedUser.profil,
      token: generateToken(updatedUser._id),
    });
  } else {
    res.status(404);
    throw new Error('Utilisateur non trouvé.');
  }
});




exports.getUserById = asyncHandler(async (req, res) => {
  const userId = req.params.id; // Récupérer l'ID de l'utilisateur à partir des paramètres de la route

  const user = await User.findById(userId).select('-password'); // Exclure le mot de passe du résultat

  if (user) {
    res.json({ success: true, data: user, message: 'Utilisateur trouvé.' });
  } else {
    res.status(404).json({ message: 'Utilisateur non trouvé.' });
  }
});



exports.deleteUser = asyncHandler(async (req, res) => {
  const cible = await User.findById(req.params.id).select('userType');
  if (!cible) {
    res.status(404);
    throw new Error(`User non trouvé avec l'ID ${req.params.id}`);
  }
  if (String(cible._id) === String(req.user._id)) {
    res.status(400);
    throw new Error('Vous ne pouvez pas supprimer votre propre compte.');
  }
  if (cible.userType === 'superadmin' && req.user.userType !== 'superadmin') {
    res.status(403);
    throw new Error('Seul un superadmin peut supprimer un compte superadmin.');
  }
  // Un patient qui a des dossiers ne se supprime pas : ses analyses
  // resteraient sans patient (listes, factures et comptes rendus casses).
  const nbDossiers = await Analyse.countDocuments({ userId: cible._id });
  if (nbDossiers > 0) {
    res.status(409);
    throw new Error(
      `Suppression impossible : ce patient a ${nbDossiers} dossier(s) d'analyse. Supprimez d'abord ses dossiers.`
    );
  }

  // Recherche et suppression du test par son ID
  const test = await User.findByIdAndDelete(req.params.id);

  // Si aucun user trouvé, renvoyer une erreur 404
  if (!test) {
    res.status(404);
    throw new Error(`User non trouvé avec l'ID ${req.params.id}`);
  }

  // Réponse confirmant la suppression
  res.status(200).json({ success: true, data: {}, message: 'user supprimer' });
});



// exports.assignAccessKey = asyncHandler(async (req, res) => {



// Obtenir tous les utilisateurs de type patient
exports.getSimpleUsers = asyncHandler(async (req, res) => {
  const simpleUsers = await User.find({ userType: 'patient' }).select('-password');
  res.status(200).json({ success: true, data: simpleUsers });
});

// obtenir le partenaire/clinique

exports.getSimplePartenaireClinique = asyncHandler(async (req, res) => {
  const simpleUsers = await User.find({ userType: 'partenaire' })
    .select('-password')
    .populate('partenaireId', 'nom'); // Populer le champ partenaireId pour obtenir le nom du partenaire

  res.status(200).json({ success: true, data: simpleUsers });
});

// Obtenir tous les utilisateurs de type non patient

exports.getNonPatientUsers = asyncHandler(async (req, res) => {
  const nonPatientUsers = await User.find({ userType: { $ne: 'patient' } }).select('-password');
  res.status(200).json({ success: true, data: nonPatientUsers });
});


exports.getPatientStatistics = asyncHandler(async (req, res) => {
  const { year } = req.params;

  // Filtre de base pour les patients
  let filter = { userType: 'patient' };

  // Ajouter le filtre par année si spécifié
  if (year) {
    const startDate = new Date(`${year}-01-01`);
    const endDate = new Date(`${year}-12-31T23:59:59.999Z`);
    filter.$and = [
      { createdAt: { $gte: startDate } },
      { createdAt: { $lte: endDate } }
    ];
  }

  // Calculer l'âge basé sur la date de naissance ou l'âge directement
  const currentDate = new Date();
  const patients = await User.aggregate([
    { $match: filter },
    {
      $project: {
        ageCalculated: {
          $cond: {
            if: "$age",
            then: "$age",
            else: {
              $floor: {
                $divide: [
                  { $subtract: [currentDate, "$dateNaissance"] },
                  (365 * 24 * 60 * 60 * 1000) // Nombre de millisecondes par an
                ]
              }
            }
          }
        },
        sexe: 1
      }
    },
    {
      $facet: {
        total: [{ $count: "totalPatients" }],
        males: [
          { $match: { sexe: "homme" } },
          { $count: "maleCount" }
        ],
        females: [
          { $match: { sexe: "femme" } },
          { $count: "femaleCount" }
        ],
        minors: [
          { $match: { ageCalculated: { $lt: 15 } } },
          { $count: "minorsCount" }
        ]
      }
    }
  ]);

  // Vérifier si les données existent pour éviter les erreurs
  const stats = patients[0] || { total: [], males: [], females: [], minors: [] };

  res.status(200).json({
    totalPatients: stats.total[0]?.totalPatients || 0,
    maleCount: stats.males[0]?.maleCount || 0,
    femaleCount: stats.females[0]?.femaleCount || 0,
    minorsCount: stats.minors[0]?.minorsCount || 0,
  });
});
