// Tarif de garde.
//
// Pendant une garde, la valeur du B (le prix d'un point de coefficient B)
// est remplacee par celle de la regle qui correspond au tarif du dossier.
// Le prix d'un test reste : coefficient B x valeur du B.
//
// Pour ajouter une regle, ajouter une ligne ci-dessous. Cles possibles :
// 'paf' (patient sans assurance ni clinique), 'assurance', 'ipm', 'sococim'.
// Les dossiers de clinique sont factures a un prix fixe par test (sans
// coefficient B) : aucune regle de garde ne s'y applique.
const Garde = require('../models/gardeModel');

const REGLES_GARDE = [
    { tarif: 'paf', libelle: 'PAF (patient sans prise en charge)', valeurB: 260 },
];

// Champ du test qui porte la valeur du B de chaque tarif.
const CHAMP_PRIX = {
    paf: 'prixPaf',
    assurance: 'prixAssurance',
    ipm: 'prixIpm',
    sococim: 'prixSococim',
};

/** Cle de tarif d'un dossier a partir du type de partenaire qui le tarife. */
const cleTarif = (typePartenaire) => typePartenaire || 'paf';

/** Regle de garde du tarif, ou null. */
const regleGarde = (typePartenaire) =>
    REGLES_GARDE.find((r) => r.tarif === cleTarif(typePartenaire)) || null;

/** Garde en cours (la plus recente sans date de fin), ou null. */
const gardeEnCours = () => Garde.findOne({ fin: null }).sort({ debut: -1 });

/** Lit un booleen envoye par un formulaire ('true' / 'false' / absent). */
const lireBooleen = (v) => {
    if (v === true || v === 'true' || v === '1' || v === 1) return true;
    if (v === false || v === 'false' || v === '0' || v === 0) return false;
    return undefined;
};

/**
 * Prix d'un test pour un dossier.
 *
 * @param {Object} test test du catalogue
 * @param {string|null} typePartenaire assurance / ipm / sococim / clinique,
 *   ou null pour un patient PAF
 * @param {number|null} valeurBGarde valeur du B de garde a appliquer, ou
 *   null hors garde. Une garde ne fait jamais baisser un prix : si le test
 *   a deja une valeur du B superieure, elle est conservee.
 */
const prixDuTest = (test, typePartenaire, valeurBGarde = null) => {
    if (typePartenaire === 'clinique') return test.prixClinique;
    const valeurNormale = test[CHAMP_PRIX[cleTarif(typePartenaire)]];
    const valeurB = valeurBGarde
        ? Math.max(Number(valeurNormale) || 0, Number(valeurBGarde))
        : valeurNormale;
    return test.coeficiantB * valeurB;
};

module.exports = {
    REGLES_GARDE,
    cleTarif,
    regleGarde,
    gardeEnCours,
    lireBooleen,
    prixDuTest,
};
