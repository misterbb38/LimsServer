

const mongoose = require('mongoose');

const AnalyseSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    tests: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Test',
        required: true
    }],
    resultat: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Resultat',
        required: false
    }],
    fileResultat: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'FileResultat',
        required: false
    }],
    identifiant: {
        type: String,
        unique: true,
        required: true
    },
    historiques: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Historique'
    }],
    statusPayement: {
        type: String,
        required: [true, 'Le statut du payement est obligatoire'],
        default: 'Impayée'
    },
    typeAnalyse: {
        type: String,
        required: true,
        default: 'Interne'
    },
    // Medecin/structure qui a prescrit l'analyse (texte libre, affiche
    // dans l'en-tete du resultat).
    prescripteur: {
        type: String,
        default: ''
    },
    ordonnancePdf: {
        type: String,
        required: false
    },
    pourcentageCouverture: {
        type: Number,
        required: false,
    },
    prixTotal: {
        type: Number,
        required: true,
        default: 0
    },

    prixPatient: {
        type: Number,
        required: true,
        default: 0
    },
    prixPartenaire: {
        type: Number,
        required: true,
        default: 0
    },
    reduction: {
        type: Number,
        required: false,
        default: 0
    },
    typeReduction: {
        type: String,
        required: false,
        enum: ['pourcentage', 'montant']
    },
    partenaireId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Partenaire',
        required: false
        // Reservee a assurance / ipm / sococim (entites facturees,
        // avec pourcentage de couverture). Les cliniques partenaires
        // utilisent cliniquePartenaireId.
    },
    cliniquePartenaireId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Partenaire',
        required: false
        // Reservee aux cliniques partenaires (entites qui referencent
        // le patient pour reception directe des resultats, pas de
        // facturation specifique). Peut coexister avec partenaireId.
    },
    pc1: {
        type: Number,
        required: false,
        default: 0
    },
    pc2: {
        type: Number,
        required: false,
        default: 0
    },
    deplacement: {
        type: Number,
        required: false,
        default: 0
    },
    montantRecus: {
        type: Number,
        required: true,
        default: 0
    },
    avance: {
        type: Number,
        required: false,
        default: 0
    },
    reliquat: {
        type: Number,
        required: false,
        default: function() {
            return this.prixPatient - this.avance;
        }
    },
    dateDeRecuperation: {
        type: Date,
        required: false,
        default: null
    },
    smsCount: {
        type: Number,
        default: 0,
      },
    // Detail des paiements effectues par le patient. Un meme patient
    // peut splitter son paiement entre plusieurs modes (ex: 30000 en
    // especes + 20000 en wave). La somme des paiements.montant est
    // egale au champ 'avance' (calcul automatique cote controller
    // quand le tableau paiements est fourni).
    paiements: [{
        mode: {
            type: String,
            enum: ['Espèces', 'Wave', 'Orange money', 'Carte bancaire'],
            required: true,
        },
        montant: { type: Number, required: true, min: 0 },
        date: { type: Date, default: Date.now },
    }],
    // Prelevement du dossier, pose par le preleveur depuis la page
    // Prelevement. CHAQUE parametre (test) du dossier a son propre
    // statut dans `parametres`. Le champ `statut` du dossier est DERIVE
    // automatiquement cote controller :
    //  - aucun parametre preleve            -> 'Non prélevé'
    //  - une partie prelevee                -> 'En attente'
    //  - tout preleve                       -> 'Effectué'
    //  - au moins un 'À reprélever'         -> 'À reprélever'
    //  - sinon au moins un 'À contrôler'    -> 'À contrôler'
    prelevement: {
        statut: {
            type: String,
            enum: ['Non prélevé', 'En attente', 'Effectué', 'À reprélever', 'À contrôler'],
        },
        parametres: [{
            testId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Test',
            },
            statut: {
                type: String,
                enum: ['Prélevé', 'Non prélevé', 'À reprélever', 'À contrôler'],
                default: 'Non prélevé',
            },
        }],
        // Origine : preleve sur place ou echantillon APPORTE au labo
        // (dans ce cas preleveurId est la personne qui l'a receptionne).
        origine: {
            type: String,
            enum: ['Prélevé au laboratoire', 'Apporté au laboratoire'],
            default: 'Prélevé au laboratoire',
        },
        commentaire: { type: String, default: '' },
        // Personne qui a fait le prelevement OU l'a receptionne :
        // TOUJOURS l'utilisateur connecte (req.user), jamais le body.
        preleveurId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        datePrelevement: { type: Date },
    },
    // Dossier de garde (cree pendant une garde, ou coche a la main dans le
    // formulaire). `gardeValeurB` est la valeur du B de garde appliquee au
    // prix, `gardeTarif` le tarif auquel elle s'applique ('paf'...) ; les deux
    // sont vides si aucune regle de garde ne concerne le tarif du dossier
    // (voir utils/garde.js).
    garde: {
        type: Boolean,
        default: false,
    },
    gardeTarif: {
        type: String,
    },
    gardeValeurB: {
        type: Number,
    },
    // Date du dossier. Declaree explicitement pour NE PAS etre immutable
    // (Mongoose rend createdAt immutable quand il le cree lui-meme via
    // timestamps) : le formulaire permet de dater un ancien resultat a son
    // vrai jour (voir utils/dateDossier.js). Reste remplie automatiquement
    // par timestamps si aucune valeur n'est fournie.
    createdAt: {
        type: Date,
    },
}, { timestamps: true });

// Index pour la page Prelevement (liste par date + filtre statut).
AnalyseSchema.index({ createdAt: -1, 'prelevement.statut': 1 });

// Middleware pour recalculer montantRecus, avance, et reliquat avant de sauvegarder un document
// Middleware pour recalculer montantRecus, avance, et reliquat avant de sauvegarder un document
AnalyseSchema.pre('save', function (next) {
    this.montantRecus = this.prixPatient + this.prixPartenaire + this.pc1 + this.pc2 + this.deplacement;
    this.reliquat = this.prixPatient - this.avance;
    next();
  });
  
  // Middleware pour recalculer prixTotal, montantRecus, avance et reliquat avant de mettre à jour un document via findOneAndUpdate
  AnalyseSchema.pre('findOneAndUpdate', async function (next) {
    const update = this.getUpdate();

    // Sans champ de prix dans la mise a jour (ajout d'un resultat, d'un
    // fichier, compteur SMS...), rien a recalculer : sinon pc1 + pc2 +
    // deplacement etaient rajoutes au prixTotal a chaque appel.
    const champsPrix = ['prixTotal', 'prixPartenaire', 'prixPatient', 'pc1', 'pc2', 'deplacement', 'avance'];
    const set = (update && update.$set) || {};
    if (!champsPrix.some((c) => set[c] !== undefined)) return next();
  
    // Obtenir le document actuel pour accéder à ses valeurs
    const document = await mongoose.model('Analyse').findById(this.getQuery()._id);
  
    let updatedPrixTotal = document.prixTotal;
    let updatedMontantRecus = document.montantRecus;
    let updatedAvance = document.avance;
  
    const newPc1 = update.$set.pc1 !== undefined ? update.$set.pc1 : document.pc1;
    const newPc2 = update.$set.pc2 !== undefined ? update.$set.pc2 : document.pc2;
    const newDeplacement = update.$set.deplacement !== undefined ? update.$set.deplacement : document.deplacement;
  
    // Recalculer le prixTotal en additionnant les nouveaux pc1, pc2, et deplacement
    updatedPrixTotal = update.$set.prixTotal !== undefined ? update.$set.prixTotal : document.prixTotal;
    updatedPrixTotal += newPc1 + newPc2 + newDeplacement;
  
    // Recalculer montantRecus si nécessaire
    if (update.$set.prixPartenaire !== undefined || update.$set.prixPatient !== undefined) {
      const newPrixPartenaire = update.$set.prixPartenaire !== undefined ? update.$set.prixPartenaire : document.prixPartenaire;
      const newPrixPatient = update.$set.prixPatient !== undefined ? update.$set.prixPatient : document.prixPatient;
      updatedMontantRecus = newPrixPartenaire + newPrixPatient;
    }
  
    // Recalculer l'avance
    if (update.$set.avance !== undefined) {
      updatedAvance += update.$set.avance;
    }
  
    // Recalculer le reliquat
    const updatedReliquat = document.prixPatient - updatedAvance;
  
    // Mettre à jour les champs prixTotal, montantRecus, avance et reliquat
    this.set({ prixTotal: updatedPrixTotal, montantRecus: updatedMontantRecus, avance: updatedAvance, reliquat: updatedReliquat });
  
    next();
  });
  

module.exports = mongoose.model('Analyse', AnalyseSchema);
