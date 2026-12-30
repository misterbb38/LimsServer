const mongoose = require('mongoose');

// Une garde du laboratoire (nuit, dimanche, jour ferie). Elle est ouverte
// et fermee a la main par le personnel depuis la page Analyses. Tant
// qu'aucune date de fin n'est enregistree, la garde est en cours et les
// nouveaux dossiers sont factures au tarif de garde (voir utils/garde.js).
const GardeSchema = new mongoose.Schema({
    debut: { type: Date, required: true, default: Date.now },
    fin: { type: Date, default: null },
    ouvertePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    fermeePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

GardeSchema.index({ fin: 1, debut: -1 });

module.exports = mongoose.model('Garde', GardeSchema);
