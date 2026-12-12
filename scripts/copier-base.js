// Copie de la base « lims » d'un serveur MongoDB vers un autre (migration
// d'hebergement). La base SOURCE n'est que LUE.
//
// Usage (dans le conteneur de l'API) :
//   SOURCE_MONGO_URI=<ancienne base> node scripts/copier-base.js
//
// - destination : MONGO_URI (celle de l'application) ;
// - refuse d'ecrire dans une destination non vide, sauf COPIE_ECRASER=1
//   (les collections de la destination sont alors remplacees) ;
// - copie les documents tels quels (memes _id) et recree les index ;
// - verifie a la fin que chaque collection a le meme nombre de documents.
const mongoose = require('mongoose');

const BASE = 'lims';
const LOT = 500;

(async () => {
    const source = process.env.SOURCE_MONGO_URI;
    const destination = process.env.MONGO_URI;
    if (!source) {
        console.log('[copie] SOURCE_MONGO_URI absent : rien a copier.');
        return;
    }
    if (!destination) throw new Error('MONGO_URI (destination) manquant');
    if (source === destination) throw new Error('Source et destination identiques');

    const src = await mongoose.createConnection(source, { dbName: BASE }).asPromise();
    const dst = await mongoose.createConnection(destination, { dbName: BASE }).asPromise();
    try {
        const collections = (await src.db.listCollections().toArray())
            .filter((c) => c.type !== 'view' && !c.name.startsWith('system.'))
            .map((c) => c.name)
            .sort();

        const dejaLa = [];
        for (const nom of await dst.db.listCollections().toArray()) {
            if (await dst.db.collection(nom.name).estimatedDocumentCount()) dejaLa.push(nom.name);
        }
        if (dejaLa.length && process.env.COPIE_ECRASER !== '1') {
            console.log('[copie] destination deja remplie (' + dejaLa.length + ' collections) : rien n\'est copie. COPIE_ECRASER=1 pour remplacer.');
            return;
        }

        let ecarts = 0;
        for (const nom of collections) {
            const a = src.db.collection(nom);
            const b = dst.db.collection(nom);
            await b.drop().catch(() => {});
            let n = 0;
            let lot = [];
            for await (const doc of a.find({})) {
                lot.push(doc);
                if (lot.length >= LOT) {
                    await b.insertMany(lot, { ordered: false });
                    n += lot.length;
                    lot = [];
                }
            }
            if (lot.length) {
                await b.insertMany(lot, { ordered: false });
                n += lot.length;
            }
            // Index (hors _id) recrees a l'identique.
            for (const ix of await a.indexes()) {
                if (ix.name === '_id_') continue;
                const { key, v, ns, ...options } = ix;
                await b.createIndex(key, options).catch((e) =>
                    console.log('[copie]   index ' + ix.name + ' non recree : ' + e.message));
            }
            const attendu = await a.countDocuments();
            const obtenu = await b.countDocuments();
            if (attendu !== obtenu) ecarts++;
            console.log('[copie] ' + nom + ' : ' + obtenu + ' / ' + attendu + (attendu === obtenu ? '' : '  <-- ECART'));
        }
        console.log(ecarts ? '[copie] TERMINE AVEC ' + ecarts + ' ECART(S)' : '[copie] TERMINE : ' + collections.length + ' collections identiques en nombre.');
        if (ecarts) process.exitCode = 1;
    } finally {
        await src.close();
        await dst.close();
    }
})().catch((e) => {
    console.error('[copie] ECHEC : ' + e.message);
    process.exit(1);
});
