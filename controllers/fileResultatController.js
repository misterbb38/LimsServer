
const asyncHandler = require('express-async-handler');
const FileResultat = require('../models/fileResultatModel');
const Analyse = require('../models/analyseModel');
const cloudinary = require('../config/cloudinaryConfig');
const fs = require('fs');
const path = require('path');

// Fonction pour ajouter un nouveau fichier résultat
exports.uploadFile = asyncHandler(async (req, res) => {
    const { analyseId, patientId, updatedBy } = req.body;
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'Aucun fichier reçu (PDF attendu).' });
    }
    if (!analyseId || !(await Analyse.exists({ _id: analyseId }))) {
        return res.status(404).json({ success: false, message: 'Analyse non trouvée' });
    }
    const result = await cloudinary.uploader.upload(req.file.path, {
        folder: 'resultatExterne',
        use_filename: true,
        unique_filename: false,
        type: 'upload'
    });

    const file = new FileResultat({
        filename: result.public_id,
        originalname: req.file.originalname,
        path: result.secure_url, // Utiliser l'URL Cloudinary
        analyseId,
        patientId,
        updatedBy,
    });

    await file.save();

    // Ajouter le fileResultat à l'analyse correspondante
    await Analyse.findByIdAndUpdate(
        analyseId,
        { $push: { fileResultat: file._id } },
        { new: true, useFindAndModify: false }
    );

    res.status(201).json({ success: true, data: file });
});

// Fonction pour obtenir un fichier résultat par ID
exports.getFileById = asyncHandler(async (req, res) => {
    const file = await FileResultat.findById(req.params.id);
    if (!file) {
        res.status(404).json({ success: false, message: 'File not found' });
        return;
    }
    res.status(200).json({ success: true, data: file });
});

// Fonction pour mettre à jour un fichier résultat
exports.updateFile = asyncHandler(async (req, res) => {
    const { updatedBy } = req.body;
    const file = await FileResultat.findById(req.params.id);
    if (!file) {
        res.status(404).json({ success: false, message: 'File not found' });
        return;
    }

    // Sans nouveau fichier, on ne touche a rien (l'ancien etait supprime
    // de Cloudinary avant meme de verifier qu'un fichier etait envoye).
    if (!req.file) {
        res.status(400).json({ success: false, message: 'Aucun fichier envoyé' });
        return;
    }

    // Envoi du nouveau fichier d'abord, suppression de l'ancien ensuite.
    const ancienFichier = file.filename;
    const result = await cloudinary.uploader.upload(req.file.path, {
        folder: 'resultatExterne',
    });
    if (ancienFichier) {
        try { await cloudinary.uploader.destroy(ancienFichier); } catch (e) { console.error(e); }
    }

    // Update file details
    file.filename = result.public_id;
    file.originalname = req.file.originalname;
    file.path = result.secure_url;
    file.updatedBy = updatedBy;

    await file.save();
    res.status(200).json({ success: true, data: file });
});

// Fonction pour supprimer un fichier résultat
exports.deleteFile = asyncHandler(async (req, res) => {
    const file = await FileResultat.findByIdAndDelete(req.params.id);
    if (!file) {
        return res.status(404).json({ success: false, message: 'File not found' });
    }

    // D'abord detacher le fichier du dossier : si Cloudinary echoue, le
    // dossier ne doit pas garder une reference vers un fichier supprime.
    await Analyse.findByIdAndUpdate(
        file.analyseId,
        { $pull: { fileResultat: file._id } },
        { new: true, useFindAndModify: false }
    );

    if (file.filename) {
        try {
            await cloudinary.uploader.destroy(file.filename);
        } catch (e) {
            console.error('Suppression Cloudinary impossible :', e.message);
        }
    }

    res.status(200).json({ success: true, message: 'File deleted successfully' });
});
