// Age et date de naissance d'un patient : une seule verite.
//
// La fiche garde deux champs (dateNaissance, age). L'age affiche partout est
// calcule depuis la date de naissance ; les deux champs doivent donc toujours
// dire la meme chose. accorderAge() est appele a chaque creation ou
// modification d'un patient :
//   - date de naissance modifiee (ou fournie)  -> age recalcule ;
//   - age modifie seul                          -> date de naissance
//     recalculee (aujourd'hui - age), sinon l'ancienne date continuerait
//     d'afficher l'ancien age sur les comptes rendus.

const ageAnnees = (dateNaissance, ref = new Date()) => {
  if (!dateNaissance) return null;
  const n = new Date(dateNaissance);
  if (isNaN(n.getTime()) || n > ref) return null;
  let a = ref.getFullYear() - n.getFullYear();
  const m = ref.getMonth() - n.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < n.getDate())) a -= 1;
  return a;
};

const jour = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10);
};

const dateDepuisAge = (age, ref = new Date()) => {
  const d = new Date(Date.UTC(ref.getFullYear() - age, ref.getMonth(), ref.getDate()));
  return d;
};

const nombre = (v) =>
  v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v);

/**
 * @param {object} recu    champs recus ({ dateNaissance, age }), absents = non modifies
 * @param {object} ancien  fiche enregistree (ou {} a la creation)
 * @returns {object} champs a enregistrer ({ dateNaissance?, age? })
 */
const accorderAge = (recu = {}, ancien = {}) => {
  const out = {};
  const aDate = Object.prototype.hasOwnProperty.call(recu, 'dateNaissance') && recu.dateNaissance !== undefined;
  const aAge = Object.prototype.hasOwnProperty.call(recu, 'age') && recu.age !== undefined;
  if (!aDate && !aAge) return out;

  const dateRecue = aDate ? recu.dateNaissance || null : ancien.dateNaissance || null;
  const ageRecu = aAge ? nombre(recu.age) : nombre(ancien.age);
  const dateChangee = aDate && jour(recu.dateNaissance) !== jour(ancien.dateNaissance);
  const ageChange = aAge && ageRecu !== nombre(ancien.age);

  // La date de naissance fait foi des qu'elle a ete modifiee, ou que l'age
  // n'a pas bouge.
  if (dateRecue && (dateChangee || !ageChange)) {
    if (aDate) out.dateNaissance = dateRecue;
    // Rien de modifie : la fiche est laissee telle quelle.
    if (!dateChangee && !ageChange) return out;
    const a = ageAnnees(dateRecue);
    if (a !== null) out.age = a;
    else if (aAge) out.age = ageRecu;
    return out;
  }
  // Age modifie seul (ou age sans date) : la date de naissance le suit.
  if (ageRecu !== null && ageRecu >= 0 && ageRecu <= 130) {
    out.age = ageRecu;
    // Un age inchange par rapport a la date deja enregistree la conserve.
    if (!dateRecue || ageAnnees(dateRecue) !== ageRecu)
      out.dateNaissance = dateDepuisAge(ageRecu);
    else if (aDate) out.dateNaissance = dateRecue;
    return out;
  }
  if (aDate) out.dateNaissance = dateRecue;
  if (aAge) out.age = ageRecu;
  return out;
};

module.exports = { ageAnnees, accorderAge };
