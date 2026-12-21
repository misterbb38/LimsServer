// Anteriorites des resultats.
//
// L'anteriorite d'un resultat est le dernier resultat du MEME patient pour le
// MEME parametre, dans un dossier PLUS ANCIEN. Elle est calculee a la lecture
// du dossier, et non plus recopiee a la saisie : la copie faite a la saisie
// ne gardait que la valeur simple (donc rien pour la NFS, le LDL calcule,
// l'ionogramme... dont les valeurs sont dans `exceptions`), reprenait parfois
// l'ancienne saisie du meme dossier, et ne suivait pas les corrections.
//
// Lecture seule : rien n'est ecrit en base.
const Analyse = require('../models/analyseModel');
const Resultat = require('../models/resultatModel');

const idDe = (x) => String(x && x._id ? x._id : x || '');

const vide = (v) =>
    v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

// Retire les branches vides (blocs d'exceptions non renseignes) pour ne pas
// alourdir la reponse.
const elaguer = (v) => {
    if (vide(v)) return undefined;
    if (Array.isArray(v)) {
        const l = v.map(elaguer).filter((x) => x !== undefined);
        return l.length ? l : undefined;
    }
    if (v instanceof Date) return v;
    if (typeof v === 'object') {
        if (v._bsontype) return v;
        const o = {};
        for (const k of Object.keys(v)) {
            const e = elaguer(v[k]);
            if (e !== undefined) o[k] = e;
        }
        return Object.keys(o).length ? o : undefined;
    }
    return v;
};

// Un bloc d'exception n'a de sens que s'il porte au moins une donnee saisie :
// une unite ou une valeur de reference seules (presentes par defaut dans les
// blocs non renseignes) ne sont pas un resultat.
const CLES_ACCESSOIRES = [
    '_id', 'unite', 'reference', 'referenceValeur', 'referencePourcentage', 'flag',
];
const porteUneMesure = (v) => {
    // Un zero seul est une valeur par defaut (nombre de croix du QBC...) :
    // un bloc reellement saisi porte toujours autre chose.
    if (vide(v) || v === false || v === 0) return false;
    if (Array.isArray(v)) return v.some(porteUneMesure);
    if (v instanceof Date || typeof v !== 'object' || v._bsontype) return true;
    return Object.keys(v).some(
        (k) => !CLES_ACCESSOIRES.includes(k) && porteUneMesure(v[k])
    );
};

const exceptionsUtiles = (exceptions) => {
    const propre = elaguer(exceptions);
    if (!propre) return undefined;
    const o = {};
    for (const k of Object.keys(propre)) {
        if (porteUneMesure(propre[k])) o[k] = propre[k];
    }
    return Object.keys(o).length ? o : undefined;
};

/**
 * Renseigne `dernierResultatAnterieur` de chaque resultat des dossiers donnes.
 *
 * @param {Object[]} analyses dossiers en objets simples (toObject), avec
 *   `userId`, `createdAt` et `resultat[].testId`.
 * @param {Object} [options]
 * @param {boolean} [options.seulementValides] ne retenir que les dossiers
 *   anterieurs valides biologiquement (espaces patient et clinique : on ne
 *   montre pas par l'anteriorite un resultat qui n'a pas ete valide).
 * @returns {Promise<Object[]>} les memes dossiers, completes.
 */
async function attacherAnteriorites(analyses, options = {}) {
    const avecResultats = (analyses || []).filter(
        (a) => a && Array.isArray(a.resultat) && a.resultat.length && a.userId
    );
    if (!avecResultats.length) return analyses;

    const patients = [...new Set(avecResultats.map((a) => idDe(a.userId)))];
    const tests = [
        ...new Set(
            avecResultats.flatMap((a) =>
                a.resultat.map((r) => idDe(r && r.testId)).filter(Boolean)
            )
        ),
    ];
    if (!tests.length) return analyses;

    // Tous les dossiers de ces patients, avec leur statut.
    const dossiers = await Analyse.find({ userId: { $in: patients } })
        .select('_id userId createdAt identifiant historiques')
        .populate({ path: 'historiques', select: 'status' })
        .lean();

    const retenus = new Map();
    for (const d of dossiers) {
        const hist = (d.historiques || []).filter(Boolean);
        const annule = hist.length > 0 && hist[hist.length - 1].status === 'Annulé';
        const valide = hist.some((h) => h.status === 'Validé');
        if (annule) continue;
        if (options.seulementValides && !valide) continue;
        retenus.set(String(d._id), d);
    }
    if (!retenus.size) {
        for (const a of avecResultats)
            for (const r of a.resultat) if (r) r.dernierResultatAnterieur = null;
        return analyses;
    }

    const anciens = await Resultat.find({
        analyseId: { $in: [...retenus.values()].map((d) => d._id) },
        testId: { $in: tests },
    })
        .select('analyseId testId valeur qualitatif exceptions createdAt')
        .lean();

    // Par patient et par parametre, du plus recent au plus ancien.
    const parCle = new Map();
    for (const r of anciens) {
        const d = retenus.get(String(r.analyseId));
        if (!d) continue;
        const cle = `${String(d.userId)}|${String(r.testId)}`;
        if (!parCle.has(cle)) parCle.set(cle, []);
        parCle.get(cle).push({ r, d });
    }
    const temps = (x) => new Date(x || 0).getTime();
    for (const liste of parCle.values()) {
        liste.sort(
            (a, b) =>
                temps(b.d.createdAt) - temps(a.d.createdAt) ||
                temps(b.r.createdAt) - temps(a.r.createdAt)
        );
    }

    for (const a of avecResultats) {
        const dateDossier = temps(a.createdAt);
        for (const r of a.resultat) {
            if (!r) continue;
            const liste = parCle.get(`${idDe(a.userId)}|${idDe(r.testId)}`) || [];
            let trouve = null;
            for (const c of liste) {
                if (String(c.d._id) === String(a._id)) continue;
                if (temps(c.d.createdAt) >= dateDossier) continue;
                const exceptions = exceptionsUtiles(c.r.exceptions);
                // Un resultat anterieur vide n'est pas une anteriorite.
                if (vide(c.r.valeur) && vide(c.r.qualitatif) && !exceptions) continue;
                trouve = {
                    valeur: vide(c.r.valeur) ? undefined : c.r.valeur,
                    qualitatif: vide(c.r.qualitatif) ? undefined : c.r.qualitatif,
                    date: c.d.createdAt,
                    identifiant: c.d.identifiant,
                    exceptions,
                };
                break;
            }
            r.dernierResultatAnterieur = trouve;
        }
    }
    return analyses;
}

module.exports = { attacherAnteriorites, exceptionsUtiles };
