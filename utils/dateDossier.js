// Date du dossier choisie dans le formulaire d'analyse.
//
// Par defaut un dossier porte la date du jour ou il est saisi
// (createdAt). Quand on enregistre un ANCIEN resultat (dossier papier,
// reprise d'historique), cette date est fausse : le compte rendu, les
// anteriorites, la facture partenaire et la compta suivent tous
// analyse.createdAt. Le formulaire envoie donc `dateDossier`
// (AAAA-MM-JJ) pour dater le dossier au vrai jour.
//
// On ne change que le JOUR : l'heure vient de `heureDe` (createdAt
// existant en modification, maintenant en creation), pour garder l'ordre
// de saisie dans la journee.

const jour = (d) => new Date(d).toISOString().slice(0, 10);

const memeJour = (a, b) => jour(a) === jour(b);

/**
 * @param {*} valeur   valeur recue du formulaire ('AAAA-MM-JJ', ou vide)
 * @param {Date} [heureDe] date dont on reprend l'heure (defaut : maintenant)
 * @returns {{ date: Date|null, erreur: string|null }}
 *   date = null quand rien n'est fourni (on garde la date actuelle).
 */
function lireDateDossier(valeur, heureDe) {
  if (valeur === undefined || valeur === null || String(valeur).trim() === '') {
    return { date: null, erreur: null };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(String(valeur).trim());
  if (!m) {
    return { date: null, erreur: 'Date du dossier invalide (format attendu : AAAA-MM-JJ).' };
  }
  const [, a, mo, j] = m.map(Number);
  const src = heureDe && !isNaN(new Date(heureDe)) ? new Date(heureDe) : new Date();
  const d = new Date(
    Date.UTC(a, mo - 1, j, src.getUTCHours(), src.getUTCMinutes(), src.getUTCSeconds(), src.getUTCMilliseconds())
  );
  // 2026-02-31 « deborde » sur mars : on refuse au lieu de corriger en silence.
  if (isNaN(d) || d.getUTCFullYear() !== a || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== j) {
    return { date: null, erreur: 'Date du dossier invalide.' };
  }
  if (a < 2000) {
    return { date: null, erreur: 'Date du dossier invalide (année trop ancienne).' };
  }
  // Pas de dossier dans le futur. Un jour de marge : le navigateur peut
  // etre dans un fuseau en avance sur le serveur (UTC).
  const demain = new Date(Date.now() + 24 * 60 * 60 * 1000);
  if (jour(d) > jour(demain)) {
    return { date: null, erreur: 'La date du dossier ne peut pas être dans le futur.' };
  }
  return { date: d, erreur: null };
}

const jourFr = (d) => {
  const [a, m, j] = jour(d).split('-');
  return `${j}/${m}/${a}`;
};

module.exports = { lireDateDossier, memeJour, jourFr };
