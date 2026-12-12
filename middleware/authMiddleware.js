const jwt = require('jsonwebtoken');
const asyncHandler = require('express-async-handler');
const User = require('../models/userModel');

exports.protect = asyncHandler(async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Obtenir le token du header
      token = req.headers.authorization.split(' ')[1];

      // Vérifier le token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Obtenir les informations de l'utilisateur à partir du token
      req.user = await User.findById(decoded.id).select('-password');
    } catch (error) {
      console.error(error);
      res.status(401);
      throw new Error('Non autorisé, token invalide');
    }
    // Compte supprime alors que le token est encore valide : acces refuse
    // (sinon req.user vaut null et les controleurs plantent en 500).
    if (!req.user) {
      res.status(401);
      throw new Error('Non autorisé, utilisateur introuvable');
    }
    return next();
  }

  if (!token) {
    res.status(401);
    throw new Error('Non autorisé, pas de token');
  }
});

// Personnel du laboratoire (tout sauf patient et partenaire).
const STAFF = [
  'superadmin',
  'medecin',
  'docteur',
  'biologiste',
  'technicien',
  'preleveur',
  'accueil',
  'acceuil',
];
// Pages financieres : memes roles que le menu du frontend (Sidebar.jsx).
const FINANCE = ['superadmin', 'medecin', 'docteur', 'preleveur', 'accueil', 'acceuil'];
exports.STAFF = STAFF;
exports.FINANCE = FINANCE;

// A placer apres protect : n'autorise que les roles listes.
exports.authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.userType)) {
    res.status(403);
    return next(new Error('Accès refusé : votre profil ne permet pas cette action.'));
  }
  next();
};
exports.staffOnly = exports.authorize(...STAFF);
exports.financeOnly = exports.authorize(...FINANCE);

// Authentification facultative : renseigne req.user si un token valide est
// fourni, laisse passer sinon (inscription publique d'un patient).
exports.optionalAuth = asyncHandler(async (req, res, next) => {
  const h = req.headers.authorization;
  if (h && h.startsWith('Bearer')) {
    try {
      const decoded = jwt.verify(h.split(' ')[1], process.env.JWT_SECRET);
      req.user = await User.findById(decoded.id).select('-password');
    } catch (error) {
      req.user = null;
    }
  }
  next();
});


