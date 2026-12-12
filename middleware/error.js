const ErrorResponse = require('../utils/errorResponse');

const errorHandler = (err, req, res, next) => {
    let error = { ...err };
    error.message = err.message;

    console.log(err); // Assurez-vous que cette ligne est toujours présente
// Mongo bad ObjectId
    if (err.name === 'CastError') {
        // Identifiant inconnu : 404. Autre valeur mal formee (nombre, date
        // saisis dans un formulaire) : 400 avec le nom du champ.
        const estId = err.kind === 'ObjectId';
        const message = estId
            ? `l'element n'a pas été trouvé avec l'ID ${err.value}`
            : `Valeur invalide pour le champ « ${err.path} » : ${err.value}`;
        error = new ErrorResponse(message, estId ? 404 : 400);
    }

// Mongo duplicated error
    if(err.code === 11000){
        const champ = Object.keys(err.keyValue || err.keyPattern || {})[0] || 'valeur';
        const valeur = err.keyValue ? err.keyValue[champ] : '';
        const message = `Cette valeur existe déjà (${champ}${valeur ? ' : ' + valeur : ''}).`;
        error = new ErrorResponse(message, 409);
    }

    // Fichier refuse par multer (format, taille) : erreur de saisie, pas 500.
    if (err.name === 'MulterError' || /format PDF|fichiers image|File too large/i.test(err.message || '')) {
        error = new ErrorResponse(err.message, 400);
    }

// Mongo validation error
    if(err.name === 'ValidationError'){
        const message = Object.values(err.errors).map(val => val.message)
        error = new ErrorResponse(message, 400)
    }

    if (res.headersSent) return next(err);

    // Un controleur peut avoir fixe le statut (res.status(400) puis throw).
    const statut = error.statusCode || (res.statusCode && res.statusCode !== 200 ? res.statusCode : 500);
    const texte = (Array.isArray(error.message) ? error.message.join(', ') : error.message) || 'Erreur serveur';
    res.status(statut).json({
        success: false,
        error: texte,
        message: texte
    });
};

module.exports = errorHandler;
