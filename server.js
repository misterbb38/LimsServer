const express = require('express');
const dotenv = require('dotenv');
const morgan = require('morgan');
const path = require('path');
const colors = require('colors');
const cors = require('cors'); // Importer cors
const connectDB = require('./config/db');
const errorHandler = require('./middleware/error');

// Charger les variables d'environnement
dotenv.config();

// Connexion à la base de données
connectDB();

const app = express(); // Initialisation de l'app Express

app.use(cors());
// app.use(cors({
//     origin: 'https://hist-front-app.onrender.com', // Autoriser seulement cette origine à accéder à l'API
// }));


// Body parser pour lire les données du corps de la requête
app.use(express.json());

// Middleware de logging pour le développement
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

// Audit log : trace toutes les actions POST/PUT/PATCH/DELETE sur /api/*
// dans la collection 'logs' pour visualisation dans la page Logs.
const auditLog = require('./middleware/auditLog');
app.use(auditLog);

// Routes
const historique = require('./routes/historiqueRoutes');
const analyse = require('./routes/analyseRoutes');
const user = require('./routes/userRoutes');
const notification = require('./routes/notificationRoutes');
const testRoutes = require('./routes/testRoutes'); // Mettez à jour le chemin selon votre structure de fichiers
const partenaire = require('./routes/partenaireRoutes');
const etipartenaire = require('./routes/etiquettePartenaireRoutes');
const resultatRoutes = require('./routes/resultatRoutes');
const fileResultatRoutes = require('./routes/fileResultatsRoutes');
const smsRoutes = require('./routes/smsRoutes');
const calculerNfsRoutes = require('./routes/calculer-nfsRoutes')
const pdfRoutes = require('./routes/pdfRoutes');
const reportTemplateRoutes = require('./routes/reportTemplateRoutes'); // ← AJOUTEZ CETTE LIGNE
const shareResultatRoutes = require('./routes/shareResultatRoutes');
const logRoutes = require('./routes/logRoutes');
const demandePayementRoutes = require('./routes/demandePayementRoutes');
const prelevementRoutes = require('./routes/prelevementRoutes');
const gardeRoutes = require('./routes/gardeRoutes');



// Monter les routeurs
app.use('/api/resultats', resultatRoutes);
app.use('/api/hist', historique);
app.use('/api/analyse', analyse);
app.use('/api/user', user);
app.use('/api/partenaire', partenaire);
app.use('/api/eti', etipartenaire);
app.use('/api/notification', notification);
app.use('/api/test', testRoutes);
app.use('/api/fileresultats', fileResultatRoutes);
app.use('/api/sms', smsRoutes);
app.use('/ordonnances', express.static('ordonnances'));
app.use('/ordonnances', express.static(path.join(__dirname, 'ordonnances')));
app.use('/resultatExterne', express.static('resultatExterne'));
// app.use('/resultatExterne', express.static(path.join(__dirname, 'resultatExterne')));
app.use('/uploads', express.static('uploads'));
app.use('/api/calculer-nfs', calculerNfsRoutes)
app.use('/api/pdf', pdfRoutes);
app.use('/api/report-templates', reportTemplateRoutes); // ← AJOUTEZ CETTE LIGNE
app.use('/api/share-resultat', shareResultatRoutes); // Upload PDF pour partage WhatsApp/email
app.use('/api/log', logRoutes); // Journal d'audit des actions utilisateurs
app.use('/api/demande-payement', demandePayementRoutes); // Demandes de paiement partenaires
app.use('/api/prelevement', prelevementRoutes); // Statuts de prelevement (salle de prelevement)
app.use('/api/garde', gardeRoutes); // Mode garde (tarif de garde)
// 3. AJOUTEZ cette route de test (optionnel, pour vérifier que ça marche)
app.get('/api/test-pdf', (req, res) => {
  res.json({
    message: '✅ Routes PDF disponibles',
    routes: [
      'GET /api/pdf/analyse/:id - Générer PDF',
      'GET /api/pdf/analyse/:id/preview - Prévisualiser HTML'
    ],
    timestamp: new Date().toISOString()
  });
});


// Correction pour définir une route racine
app.get('/', function (req, res) {
    return res.status(200).json({ message: 'Welcome to the API' });
});


// Middleware de gestion des erreurs
app.use(errorHandler);

// Démarrage du serveur
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Le serveur écoute sur le port ${PORT} et fonctionne en mode ${process.env.NODE_ENV}`.yellow.bold.underline);
});
