// Correction : "prixTotal" gonfle par l'ancien hook findOneAndUpdate, qui
// rajoutait pc1 + pc2 + deplacement a chaque ajout de resultat, de fichier
// ou envoi de SMS.
//
// Principe : a l'enregistrement d'une analyse,
//   prixTotal = prixPartenaire + prixPatient + reduction accordee.
// Une analyse est corrigee seulement si l'ecart constate est un multiple
// exact (>= 1) de ses frais (pc1 + pc2 + deplacement). Les autres cas sont
// listes "a verifier" et ne sont jamais modifies.
//
// Usage :
//   node scripts/corrigerPrixTotalGonfle.js          # dry-run (aucune ecriture)
//   node scripts/corrigerPrixTotalGonfle.js --apply  # applique la correction
//
// Reversible : --apply ecrit d'abord les anciennes valeurs dans
//   scripts/sauvegarde-prixTotal-<date>.json
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const APPLY = process.argv.includes('--apply');
const n = (v) => Number(v) || 0;
const proche = (a, b) => Math.abs(a - b) < 0.51;

(async () => {
  await mongoose.connect(process.env.MONGO_URI, { dbName: 'lims' });
  const Analyse = mongoose.connection.collection('analyses');

  const curseur = Analyse.find({
    $expr: { $gt: [{ $add: [{ $ifNull: ['$pc1', 0] }, { $ifNull: ['$pc2', 0] }, { $ifNull: ['$deplacement', 0] }] }, 0] },
  }).project({
    identifiant: 1, prixTotal: 1, prixPartenaire: 1, prixPatient: 1,
    pc1: 1, pc2: 1, deplacement: 1, reduction: 1, typeReduction: 1,
  });

  const aCorriger = [];
  const aVerifier = [];
  let examinees = 0;

  for await (const a of curseur) {
    examinees++;
    const frais = n(a.pc1) + n(a.pc2) + n(a.deplacement);
    const base = n(a.prixPartenaire) + n(a.prixPatient);
    const reduction = n(a.reduction);

    // Montants de reduction possibles (le type n'etait pas enregistre a la
    // creation : on essaie les deux lectures).
    const reductions = [0];
    if (reduction > 0) {
      if (a.typeReduction !== 'pourcentage') reductions.push(reduction);
      if (a.typeReduction !== 'montant' && reduction < 100) {
        reductions.push((n(a.prixPatient) * reduction) / (100 - reduction));
      }
    }

    const ecart = n(a.prixTotal) - base;
    if (reductions.some((r) => proche(ecart, r))) continue; // coherent

    const corrections = reductions
      .map((r) => ({ r, k: (ecart - r) / frais }))
      .filter(({ k }) => k >= 1 && proche(k, Math.round(k)));

    if (corrections.length === 1) {
      const { r, k } = corrections[0];
      aCorriger.push({
        _id: a._id, identifiant: a.identifiant, ancien: n(a.prixTotal),
        nouveau: Math.round(base + r), fois: Math.round(k), frais,
      });
    } else {
      aVerifier.push({ identifiant: a.identifiant, prixTotal: n(a.prixTotal), base, frais, reduction, type: a.typeReduction || '-' });
    }
  }

  console.log(`Analyses avec frais (PC1/PC2/deplacement) examinees : ${examinees}`);
  console.log(`Prix total gonfle, corrigeable                     : ${aCorriger.length}`);
  console.log(`Incoherentes, a verifier a la main (non modifiees)  : ${aVerifier.length}`);
  const surplus = aCorriger.reduce((s, c) => s + (c.ancien - c.nouveau), 0);
  console.log(`Surplus total a retirer                             : ${surplus} CFA`);
  console.log('Echantillon a corriger :');
  aCorriger.slice(0, 10).forEach((c) =>
    console.log(`  - ${c.identifiant} | ${c.ancien} -> ${c.nouveau} (frais ${c.frais} comptes ${c.fois} fois en trop)`)
  );
  if (aVerifier.length) {
    console.log('Echantillon a verifier :');
    aVerifier.slice(0, 10).forEach((v) =>
      console.log(`  - ${v.identifiant} | prixTotal=${v.prixTotal} | partenaire+patient=${v.base} | frais=${v.frais} | reduction=${v.reduction} (${v.type})`)
    );
  }

  if (APPLY && aCorriger.length) {
    const fichier = path.join(__dirname, `sauvegarde-prixTotal-${new Date().toISOString().slice(0, 10)}.json`);
    fs.writeFileSync(fichier, JSON.stringify(aCorriger.map((c) => ({ _id: String(c._id), identifiant: c.identifiant, prixTotal: c.ancien })), null, 2));
    console.log(`Sauvegarde des anciennes valeurs : ${fichier}`);
    const res = await Analyse.bulkWrite(
      aCorriger.map((c) => ({ updateOne: { filter: { _id: c._id, prixTotal: c.ancien }, update: { $set: { prixTotal: c.nouveau } } } }))
    );
    console.log(`Analyses corrigees : ${res.modifiedCount}`);
  } else if (!APPLY) {
    console.log('Dry-run : aucune ecriture. Relancer avec --apply pour corriger.');
  }

  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
