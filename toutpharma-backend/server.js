require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { createToken, requireAuth } = require('./lib/auth');
const { generateOrderPdf } = require('./lib/orderPdf');
const { generateQuotePdf, computeQuoteTotals } = require('./lib/quotePdf');
const crypto = require('crypto');
const { saveUploadedImage, ACCEPTED_MIMES, FORMATS_LABEL, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } = require('./lib/images');
const { verifyTotp } = require('./lib/totp');
const { notifyNewOrder } = require('./lib/whatsappNotify');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3001;
// URL publique utilisée pour construire les liens vers les images uploadées.
// En prod, définir PUBLIC_URL sur le domaine réel de l'API.
const PUBLIC_URL = process.env.PUBLIC_URL || `http://localhost:${PORT}`;
// Mot de passe admin : à définir en prod via ADMIN_PASSWORD.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
if (process.env.NODE_ENV === 'production' && (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12)) {
    throw new Error('ADMIN_PASSWORD doit contenir au moins 12 caractères en production.');
}
if (!process.env.ADMIN_PASSWORD && process.env.NODE_ENV !== 'test') {
    console.warn('⚠️  ADMIN_PASSWORD non défini — mot de passe de développement utilisé.');
}
// Numéro WhatsApp par défaut (modifiable dans l'admin, table pharmacy_info).
const DEFAULT_WHATSAPP = '221781669777';

// Middleware
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map((v) => v.trim()).filter(Boolean);
app.use(cors({
    origin: allowedOrigins.length ? allowedOrigins : process.env.NODE_ENV !== 'production',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
}));
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
});

// Ensure uploads directories exist
const uploadDir = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(__dirname, 'uploads');
const ordersDir = path.join(uploadDir, 'orders');
const quotesDir = path.join(uploadDir, 'quotes');
const productsDir = path.join(uploadDir, 'products');
const prescriptionsDir = path.join(uploadDir, 'prescriptions');
const datasheetsDir = path.join(uploadDir, 'datasheets');
const tmpDir = path.join(uploadDir, 'tmp');
[uploadDir, ordersDir, quotesDir, productsDir, prescriptionsDir, datasheetsDir, tmpDir].forEach((d) => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});
// Purge des fichiers temporaires laissés par un arrêt brutal.
fs.readdir(tmpDir, (err, files) => {
    if (!err) files.forEach((f) => fs.unlink(path.join(tmpDir, f), () => { }));
});
app.use('/uploads/orders', express.static(ordersDir));
// Devis : noms de fichiers à jeton aléatoire, aucun listing.
app.use('/uploads/quotes', express.static(quotesDir));
app.use('/uploads/products', express.static(productsDir));
// Fiches techniques PDF des produits (publiques, comme le catalogue).
app.use('/uploads/datasheets', express.static(datasheetsDir));
// Compatibilité avec les anciennes images produits placées à la racine de
// uploads, sans réexposer les ordonnances historiques.
app.get('/uploads/:filename', (req, res) => {
    const filename = path.basename(req.params.filename);
    db.get('SELECT id FROM products WHERE image_url LIKE ?', [`%/${filename}`], (err, row) => {
        if (err) return res.status(500).end();
        if (!row) return res.status(404).end();
        const legacyPath = path.join(uploadDir, filename);
        if (!fs.existsSync(legacyPath)) return res.status(404).end();
        res.sendFile(legacyPath);
    });
});

// Database Setup — DB_PATH permet de placer la base sur un volume Docker.
const DB_PATH = process.env.DB_PATH || './database.sqlite';
const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('Error opening database', err);
    } else {
        console.log('Connected to SQLite database.');
        createTables();
    }
});
// Si la base est verrouillée un instant (ex. sauvegarde quotidienne à chaud),
// une écriture attend jusqu'à 5 s au lieu d'échouer avec SQLITE_BUSY.
db.configure('busyTimeout', 5000);

function createTables() {
    // db.serialize : garantit que les CREATE TABLE s'exécutent avant les
    // migrations qui suivent (le driver sqlite3 est parallèle par défaut).
    db.serialize(() => {
    // Products Table
    db.run(`CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        category TEXT NOT NULL,
        image_url TEXT,
        price REAL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Appointments Table
    db.run(`CREATE TABLE IF NOT EXISTS appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        service_type TEXT NOT NULL,
        date_time DATETIME NOT NULL,
        status TEXT DEFAULT 'pending', -- pending, confirmed, cancelled
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Prescriptions Table
    db.run(`CREATE TABLE IF NOT EXISTS prescriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_name TEXT, -- Can be null if anonymous upload
        phone TEXT NOT NULL,
        image_url TEXT NOT NULL,
        status TEXT DEFAULT 'pending', -- pending, ready, picked_up
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Orders Table — chaque commande est persistée AVANT l'envoi WhatsApp :
    // aucune commande n'est perdue même si le client n'envoie pas le message.
    db.run(`CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_number TEXT UNIQUE NOT NULL,
        client_name TEXT,
        phone TEXT NOT NULL,
        items_json TEXT NOT NULL,
        total REAL DEFAULT 0,
        status TEXT DEFAULT 'received', -- received, contacted, quoted, confirmed, delivered, cancelled
        admin_notes TEXT,
        pdf_file TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Devis chiffré (« devis retour ») : un par commande, modifiable ; chaque
    // génération remplace le PDF (nouveau jeton, l'ancien lien ne marche plus).
    db.run(`CREATE TABLE IF NOT EXISTS quotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER UNIQUE NOT NULL REFERENCES orders(id),
        quote_number TEXT UNIQUE NOT NULL, -- DEV-AAAA-NNNN, même suffixe que la commande
        items_json TEXT NOT NULL,          -- [{ name, category, quantity, unit_price }]
        delivery_fee INTEGER DEFAULT 0,
        vat_rate REAL DEFAULT 0,           -- taux appliqué à la génération (0 = sans TVA)
        total_ht INTEGER DEFAULT 0,
        total_vat INTEGER DEFAULT 0,
        total_ttc INTEGER DEFAULT 0,
        valid_days INTEGER DEFAULT 15,
        pdf_file TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS order_sequences (
        year INTEGER PRIMARY KEY,
        last_value INTEGER NOT NULL
    )`);

    // Pharmacy Info Table (Single Row)
    db.run(`CREATE TABLE IF NOT EXISTS pharmacy_info (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        hours_json TEXT, -- JSON string of opening hours
        is_open_override BOOLEAN DEFAULT NULL -- NULL = Auto, 0 = Force Close, 1 = Force Open
    )`, (err) => {
        if (!err) {
            // Insert default hours if not exists
            const defaultHours = JSON.stringify({
                monday: { open: "08:00", close: "20:00" },
                tuesday: { open: "08:00", close: "20:00" },
                wednesday: { open: "08:00", close: "20:00" },
                thursday: { open: "08:00", close: "20:00" },
                friday: { open: "08:00", close: "20:00" },
                saturday: { open: "09:00", close: "18:00" },
                sunday: { open: null, close: null } // Closed
            });
            db.run(`INSERT OR IGNORE INTO pharmacy_info (id, hours_json) VALUES (1, ?)`, [defaultHours]);
            // Migration légère : colonne du numéro WhatsApp (ignore si déjà présente).
            db.run(`ALTER TABLE pharmacy_info ADD COLUMN whatsapp_number TEXT`, () => { });
            // Devis : adresse de la boutique et TVA (désactivée par défaut, taux 18 %).
            db.run(`ALTER TABLE pharmacy_info ADD COLUMN shop_address TEXT`, () => { });
            db.run(`ALTER TABLE pharmacy_info ADD COLUMN vat_enabled INTEGER DEFAULT 0`, () => { });
            db.run(`ALTER TABLE pharmacy_info ADD COLUMN vat_rate REAL DEFAULT 18`, () => { });
            // Fiches produit enrichies : référence fabricant, unité de vente,
            // fiche technique PDF.
            db.run(`ALTER TABLE products ADD COLUMN reference TEXT`, () => { });
            db.run(`ALTER TABLE products ADD COLUMN sale_unit TEXT`, () => { });
            db.run(`ALTER TABLE products ADD COLUMN datasheet_url TEXT`, () => { });
        }
    });

    // Migration : les URLs d'uploads étaient stockées en absolu
    // (http://localhost:3001/uploads/x.png) — elles cassaient au changement de
    // domaine. On ne stocke plus que le chemin relatif (/uploads/x.png).
    // Ancrée sur NOS origines uniquement : une image hébergée ailleurs
    // (https://cdn.exemple.com/uploads/x.jpg) ne doit pas être réécrite.
    // Cas réel vu en production : PUBLIC_URL configuré par erreur avec une
    // liste de domaines ("dom1,dom2,localhost/uploads/x.jpg") — toute valeur
    // SANS schéma http(s) qui contient /uploads/ est du préfixe cassé, on la
    // relativise aussi (les URLs externes légitimes commencent par http).
    const relativize = (table) => db.run(
        `UPDATE ${table}
            SET image_url = substr(image_url, instr(image_url, '/uploads/'))
          WHERE instr(image_url, '/uploads/') > 0
            AND (image_url LIKE 'http://localhost%'
              OR image_url LIKE 'https://localhost%'
              OR image_url LIKE 'http://127.0.0.1%'
              OR image_url LIKE ? || '%'
              OR (image_url NOT LIKE 'http%'
                  AND image_url NOT LIKE '/uploads/%'
                  AND image_url NOT LIKE '//%'))`,
        [PUBLIC_URL],
        (err) => { if (err) console.error(`Migration image_url ${table}:`, err.message); }
    );
    relativize('products');
    relativize('prescriptions');

    // Migration : fusionne les catégories en double créées par des espaces
    // parasites (« Dispositif  » vs « Dispositif ») et nettoie les noms.
    db.run(
        `UPDATE products SET name = TRIM(name), category = TRIM(category)
          WHERE name <> TRIM(name) OR category <> TRIM(category)`,
        (err) => { if (err) console.error('Migration TRIM products:', err.message); }
    );

    // Migration : les anciens bons de commande avaient un nom prévisible
    // (BonCommande_CMD-2025-0001.pdf) dans un dossier public. On leur ajoute
    // une partie aléatoire, en base d'abord puis sur le disque. Les anciens
    // liens déjà envoyés cessent de fonctionner ; l'admin a les nouveaux.
    const legacyOrderPdf = /^BonCommande_CMD-\d{4}-\d+\.pdf$/;
    let legacyFiles = [];
    try {
        legacyFiles = fs.readdirSync(ordersDir).filter((f) => legacyOrderPdf.test(f));
    } catch (e) {
        console.error('Migration bons de commande :', e.message);
    }
    legacyFiles.forEach((oldName) => {
        const newName = oldName.replace(/\.pdf$/, `_${crypto.randomBytes(12).toString('hex')}.pdf`);
        db.run('UPDATE orders SET pdf_file = ? WHERE pdf_file = ?', [newName, oldName], (err) => {
            if (err) return console.error(`Migration ${oldName} :`, err.message);
            try {
                fs.renameSync(path.join(ordersDir, oldName), path.join(ordersDir, newName));
            } catch (e) {
                console.error(`Migration ${oldName} :`, e.message);
            }
        });
    });
    if (legacyFiles.length) console.log(`Bons de commande renommés : ${legacyFiles.length}`);
    }); // fin db.serialize
}

// Multer Config for Image Uploads — écrit dans un dossier temporaire (pas en
// RAM : l'endpoint ordonnances est public), puis sharp normalise l'image
// (rotation EXIF, resize 1600px, conversion WebP) vers son dossier final
// (products/ ou prescriptions/) et supprime le temporaire. Décoder l'image
// avec sharp vaut validation du contenu : un faux fichier image est rejeté.
const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, tmpDir),
        filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    }),
    limits: { fileSize: MAX_UPLOAD_BYTES },
    fileFilter: (req, file, cb) => {
        if (ACCEPTED_MIMES.includes(file.mimetype)) cb(null, true);
        else cb(new Error(`Format non supporté — utilisez une image ${FORMATS_LABEL}.`));
    }
});

// Fiches techniques : PDF uniquement, 10 Mo max, contenu vérifié (%PDF-).
const MAX_DATASHEET_BYTES = 10 * 1024 * 1024;
const datasheetUpload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, tmpDir),
        filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    }),
    limits: { fileSize: MAX_DATASHEET_BYTES },
    fileFilter: (req, file, cb) => {
        if (file.mimetype === 'application/pdf') cb(null, true);
        else cb(new Error('Format non supporté — la fiche technique doit être un PDF.'));
    },
});

// Supprime une fiche technique locale qui n'est plus référencée.
const removeDatasheet = (url) => {
    if (typeof url !== 'string' || !url.startsWith('/uploads/datasheets/')) return;
    fs.unlink(path.join(datasheetsDir, path.basename(url)), () => { });
};

// Rate limiting minimal en mémoire (anti-spam) pour les endpoints publics.
const createRateLimit = ({ windowMs, max, message }) => {
    const hitsByIp = new Map();
    return (req, res, next) => {
        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        const now = Date.now();
        const hits = (hitsByIp.get(ip) || []).filter((time) => now - time < windowMs);
        if (hits.length >= max) return res.status(429).json({ error: message });
        hits.push(now);
        hitsByIp.set(ip, hits);
        next();
    };
};
const orderRateLimit = createRateLimit({ windowMs: 60_000, max: 10, message: 'Trop de commandes, réessayez dans une minute.' });
const appointmentRateLimit = createRateLimit({ windowMs: 60_000, max: 10, message: 'Trop de rendez-vous, réessayez dans une minute.' });
const prescriptionRateLimit = createRateLimit({ windowMs: 60_000, max: 5, message: 'Trop d’envois, réessayez dans une minute.' });
const loginRateLimit = createRateLimit({ windowMs: 15 * 60_000, max: 10, message: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' });

// Helper : numéro WhatsApp courant (paramétrable dans l'admin).
// Paramètres utiles aux documents (bon de commande, devis).
const getDocSettings = (cb) => {
    db.get("SELECT whatsapp_number, shop_address, vat_enabled, vat_rate FROM pharmacy_info WHERE id = 1", [], (err, row) => {
        const r = row || {};
        cb({
            waNumber: r.whatsapp_number || DEFAULT_WHATSAPP,
            shopAddress: r.shop_address || '',
            vatRate: r.vat_enabled ? (Number(r.vat_rate) || 0) : 0,
        });
    });
};

// Numéro client → format wa.me (international, chiffres seuls). Les numéros
// sénégalais saisis sans indicatif (77 123 45 67) reçoivent le 221.
const toWaNumber = (phone) => {
    let d = String(phone || '').replace(/[^0-9]/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (/^[37]\d{8}$/.test(d)) d = `221${d}`;
    return d;
};

// Affichage lisible d'un numéro international ("221781669777" → "+221 78 166 97 77").
const formatIntlPhone = (num) => {
    if (/^221\d{9}$/.test(num)) {
        const p = num.slice(3);
        return `+221 ${p.slice(0, 2)} ${p.slice(2, 5)} ${p.slice(5, 7)} ${p.slice(7, 9)}`;
    }
    return `+${num}`;
};

// Routes

// --- PRODUCTS ---
// GET all products (public — catalogue du site)
// image_url est renvoyée telle que stockée : chemin relatif (/uploads/...)
// résolu côté front par assetUrl(), ou URL externe conservée telle quelle.
app.get('/api/products', (req, res) => {
    db.all("SELECT * FROM products ORDER BY created_at DESC", [], (err, rows) => {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", "data": rows });
    });
});

// Assainit les champs texte d'un produit : les espaces parasites créaient des
// catégories en double (« Dispositif » ≠ « Dispositif  ») dans les filtres.
const cleanProductFields = (body) => {
    const trim = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    return {
        name: trim(body.name, 200),
        category: trim(body.category, 100),
        description: trim(body.description, 2000),
        image_url: trim(body.image_url, 500),
        reference: trim(body.reference, 100),
        sale_unit: trim(body.sale_unit, 60),
        datasheet_url: trim(body.datasheet_url, 500),
        price: body.price === null || body.price === undefined || body.price === '' ? null : parseFloat(body.price) || null,
    };
};

// Une fiche technique est soit un PDF envoyé ici, soit un lien http(s).
const validDatasheet = (url) => !url || /^\/uploads\/datasheets\/[\w.-]+\.pdf$/.test(url) || /^https?:\/\//.test(url);

// POST new product (admin)
app.post('/api/products', requireAuth, (req, res) => {
    const p = cleanProductFields(req.body || {});
    if (!p.name || !p.category) return res.status(400).json({ error: 'Nom et catégorie requis.' });
    if (!validDatasheet(p.datasheet_url)) return res.status(400).json({ error: 'Fiche technique invalide.' });
    const sql = `INSERT INTO products (name, description, category, image_url, price, reference, sale_unit, datasheet_url)
                 VALUES (?,?,?,?,?,?,?,?)`;
    db.run(sql, [p.name, p.description, p.category, p.image_url, p.price, p.reference, p.sale_unit, p.datasheet_url], function (err) {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", "data": { id: this.lastID, ...p } });
    });
});

// PUT update product (admin)
app.put('/api/products/:id', requireAuth, (req, res) => {
    const p = cleanProductFields(req.body || {});
    if (!p.name || !p.category) return res.status(400).json({ error: 'Nom et catégorie requis.' });
    if (!validDatasheet(p.datasheet_url)) return res.status(400).json({ error: 'Fiche technique invalide.' });
    db.get('SELECT datasheet_url FROM products WHERE id = ?', [req.params.id], (getErr, previous) => {
        if (getErr) return res.status(500).json({ error: getErr.message });
        const sql = `UPDATE products SET name = ?, description = ?, category = ?, image_url = ?, price = ?,
                     reference = ?, sale_unit = ?, datasheet_url = ? WHERE id = ?`;
        db.run(sql, [p.name, p.description, p.category, p.image_url, p.price, p.reference, p.sale_unit, p.datasheet_url, req.params.id], function (err) {
            if (err) return res.status(400).json({ "error": err.message });
            // Fiche remplacée ou retirée : l'ancien PDF ne sert plus.
            if (previous && previous.datasheet_url !== p.datasheet_url) removeDatasheet(previous.datasheet_url);
            res.json({ "message": "success", changes: this.changes });
        });
    });
});

// DELETE product (admin)
app.delete('/api/products/:id', requireAuth, (req, res) => {
    db.get('SELECT datasheet_url FROM products WHERE id = ?', [req.params.id], (getErr, previous) => {
        if (getErr) return res.status(500).json({ error: getErr.message });
        db.run('DELETE FROM products WHERE id = ?', req.params.id, function (err) {
            if (err) return res.status(400).json({ "error": err.message });
            if (previous) removeDatasheet(previous.datasheet_url);
            res.json({ "message": "deleted", changes: this.changes });
        });
    });
});

// --- LISTS (Dynamic Categories) ---
app.get('/api/categories', (req, res) => {
    db.all("SELECT DISTINCT category FROM products", [], (err, rows) => {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", "data": rows.map(r => r.category) });
    });
});

// --- ORDERS (Commandes) ---
// POST new order (public) : valide, persiste, génère le PDF serveur, renvoie
// le lien WhatsApp pré-rempli (récap + lien du PDF).
app.post('/api/orders', orderRateLimit, async (req, res) => {
    const { client_name, phone, items } = req.body || {};

    // Validation
    if (!phone || typeof phone !== 'string' || !phone.trim()) {
        return res.status(400).json({ error: 'Téléphone requis.' });
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
        return res.status(400).json({ error: 'Panier vide ou invalide.' });
    }
    const cleanItems = [];
    for (const it of items) {
        const quantity = parseInt(it.quantity, 10);
        if (!it.name || typeof it.name !== 'string' || !Number.isFinite(quantity) || quantity < 1 || quantity > 9999) {
            return res.status(400).json({ error: 'Article invalide dans le panier.' });
        }
        cleanItems.push({
            name: String(it.name).slice(0, 200),
            category: it.category ? String(it.category).slice(0, 100) : '',
            reference: it.reference ? String(it.reference).slice(0, 100) : '',
            sale_unit: it.sale_unit ? String(it.sale_unit).slice(0, 60) : '',
            quantity,
            // Le catalogue est « sur devis » : ne jamais faire confiance à un prix
            // fourni par le navigateur.
            price: 0,
        });
    }
    const cleanName = client_name ? String(client_name).slice(0, 120) : '';
    const cleanPhone = String(phone).slice(0, 30);
    const total = cleanItems.reduce((s, i) => s + i.price * i.quantity, 0);

    // Numéro séquentiel par année : CMD-2026-0042. On repart du plus grand
    // numéro existant (et non du COUNT) pour éviter tout doublon si des
    // lignes ont été supprimées manuellement.
    const year = new Date().getFullYear();
    db.get(
        `INSERT INTO order_sequences(year, last_value)
         VALUES (?, COALESCE((
            SELECT MAX(CAST(substr(order_number, 10) AS INTEGER))
            FROM orders WHERE order_number LIKE ?
         ), 0) + 1)
         ON CONFLICT(year) DO UPDATE SET last_value = last_value + 1
         RETURNING last_value`,
        [year, `CMD-${year}-%`],
        (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        const orderNumber = `CMD-${year}-${String(row.last_value).padStart(4, '0')}`;

        // Le numéro configuré dans l'admin sert à la fois au lien wa.me
        // et au téléphone « Fournisseur » affiché dans le PDF.
        getDocSettings(async ({ waNumber, shopAddress }) => {
            let pdfFile = null;
            try {
                pdfFile = await generateOrderPdf({
                    orderNumber,
                    clientName: cleanName,
                    phone: cleanPhone,
                    items: cleanItems,
                    total,
                    pharmacyPhone: formatIntlPhone(waNumber),
                    shopAddress,
                    outputDir: ordersDir,
                });
            } catch (e) {
                console.error('PDF generation failed:', e);
                // La commande est enregistrée même si le PDF échoue.
            }

            const sql = `INSERT INTO orders (order_number, client_name, phone, items_json, total, pdf_file)
                         VALUES (?,?,?,?,?,?)`;
            db.run(sql, [orderNumber, cleanName, cleanPhone, JSON.stringify(cleanItems), total, pdfFile], function (insertErr) {
                if (insertErr) return res.status(500).json({ error: insertErr.message });

                const pdfUrl = pdfFile ? `${PUBLIC_URL}/uploads/orders/${pdfFile}` : null;
                // Message WhatsApp : récap + lien du bon de commande PDF.
                const totalQty = cleanItems.reduce((s, i) => s + i.quantity, 0);
                let msg = `BON DE COMMANDE - ToutPharma\n`;
                msg += `N° : ${orderNumber}\n`;
                msg += `Date : ${new Date().toLocaleDateString('fr-FR')}\n\n`;
                msg += `CLIENT\nNom : ${cleanName || 'Non renseigné'}\nTél : ${cleanPhone}\n\n`;
                msg += `PRODUITS (${totalQty} article${totalQty > 1 ? 's' : ''})\n`;
                cleanItems.forEach((it, i) => {
                    msg += `${i + 1}. ${it.name}${it.reference ? ` (Réf. ${it.reference})` : ''} — Qté : ${it.quantity}${it.sale_unit ? ` × ${it.sale_unit}` : ''}`;
                    msg += it.price ? ` | ${(it.price * it.quantity).toLocaleString('fr-FR')} FCFA\n` : ` | Sur devis\n`;
                });
                msg += total > 0
                    ? `\nTotal estimé : ${total.toLocaleString('fr-FR')} FCFA\n`
                    : `\nTotal : à confirmer\n`;
                if (pdfUrl) msg += `\nBon de commande PDF :\n${pdfUrl}\n`;
                msg += `\nMerci de confirmer la disponibilité et les délais.`;

                // Notification WhatsApp automatique à la pharmacie (optionnelle,
                // API officielle Meta) — fire-and-forget, ne bloque jamais la
                // réponse au client.
                notifyNewOrder({
                    orderNumber,
                    clientName: cleanName,
                    phone: cleanPhone,
                    totalQty,
                    pdfUrl,
                });

                res.json({
                    message: 'success',
                    orderNumber,
                    pdfUrl,
                    total,
                    whatsappUrl: `https://wa.me/${waNumber}?text=${encodeURIComponent(msg)}`,
                });
            });
        });
    });
});

// GET all orders (admin)
app.get('/api/orders', requireAuth, (req, res) => {
    db.all(`SELECT o.*, q.quote_number, q.total_ttc AS quote_total, q.pdf_file AS quote_pdf_file,
                   q.updated_at AS quote_updated_at
              FROM orders o LEFT JOIN quotes q ON q.order_id = o.id
             ORDER BY o.created_at DESC`, [], (err, rows) => {
        if (err) return res.status(400).json({ "error": err.message });
        const data = rows.map(({ quote_pdf_file, ...r }) => ({
            ...r,
            items: JSON.parse(r.items_json || '[]'),
            pdf_url: r.pdf_file ? `${PUBLIC_URL}/uploads/orders/${r.pdf_file}` : null,
            quote_pdf_url: quote_pdf_file ? `${PUBLIC_URL}/uploads/quotes/${quote_pdf_file}` : null,
        }));
        res.json({ "message": "success", "data": data });
    });
});

// PATCH order status / notes (admin)
const ORDER_STATUSES = ['received', 'contacted', 'quoted', 'confirmed', 'delivered', 'cancelled'];
app.patch('/api/orders/:id', requireAuth, (req, res) => {
    const { status, admin_notes } = req.body || {};
    if (status !== undefined && !ORDER_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Statut invalide.' });
    }
    const sets = [];
    const params = [];
    if (status !== undefined) { sets.push('status = ?'); params.push(status); }
    if (admin_notes !== undefined) { sets.push('admin_notes = ?'); params.push(String(admin_notes).slice(0, 2000)); }
    if (sets.length === 0) return res.status(400).json({ error: 'Rien à mettre à jour.' });
    sets.push(`updated_at = CURRENT_TIMESTAMP`);
    params.push(req.params.id);

    db.run(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, params, function (err) {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", changes: this.changes });
    });
});

// --- DEVIS RETOUR (admin) ---
const quoteNumberFor = (orderNumber) => String(orderNumber).replace(/^CMD-/, 'DEV-');
const quotePdfUrl = (file) => (file ? `${PUBLIC_URL}/uploads/quotes/${file}` : null);

// Message WhatsApp prêt à envoyer au client avec le lien du devis.
const quoteWhatsappUrl = ({ order, quote }) => {
    const validUntil = new Date(new Date(`${quote.updated_at}Z`).getTime() + quote.valid_days * 86_400_000)
        .toLocaleDateString('fr-FR');
    const amount = `${Number(quote.total_ttc).toLocaleString('fr-FR')} FCFA${quote.vat_rate > 0 ? ' TTC' : ''}`;
    let msg = `Bonjour${order.client_name ? ` ${order.client_name}` : ''},\n\n`;
    msg += `Voici votre devis ToutPharma N° ${quote.quote_number} pour votre demande ${order.order_number}.\n`;
    msg += `Montant : ${amount}\nValable jusqu'au ${validUntil}.\n\n`;
    if (quote.pdf_file) msg += `Devis PDF :\n${quotePdfUrl(quote.pdf_file)}\n\n`;
    msg += `Pour valider, répondez simplement « OK » à ce message. Merci de votre confiance !`;
    return `https://wa.me/${toWaNumber(order.phone)}?text=${encodeURIComponent(msg)}`;
};

const quoteResponse = (order, quote, extra = {}) => ({
    message: 'success',
    data: {
        ...quote,
        items: JSON.parse(quote.items_json),
        items_json: undefined,
        pdf_url: quotePdfUrl(quote.pdf_file),
        whatsapp_url: quote.pdf_file ? quoteWhatsappUrl({ order, quote }) : null,
        ...extra,
    },
});

// GET devis d'une commande : le devis enregistré, sinon un brouillon
// pré-rempli (prix interne du produit retrouvé par son nom, sinon 0).
app.get('/api/orders/:id/quote', requireAuth, (req, res) => {
    db.get('SELECT * FROM orders WHERE id = ?', [req.params.id], (err, order) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
        getDocSettings(({ vatRate }) => {
            db.get('SELECT * FROM quotes WHERE order_id = ?', [order.id], (qErr, quote) => {
                if (qErr) return res.status(500).json({ error: qErr.message });
                if (quote) return res.json(quoteResponse(order, quote, { draft: false, current_vat_rate: vatRate }));

                const items = JSON.parse(order.items_json || '[]');
                db.all('SELECT name, price FROM products', [], (pErr, products) => {
                    const priceByName = new Map((products || []).map((p) => [String(p.name).trim().toLowerCase(), Number(p.price) || 0]));
                    res.json({
                        message: 'success',
                        data: {
                            draft: true,
                            quote_number: quoteNumberFor(order.order_number),
                            items: items.map((it) => ({
                                name: it.name,
                                category: it.category || '',
                                quantity: it.quantity,
                                unit_price: priceByName.get(String(it.name).trim().toLowerCase()) || 0,
                            })),
                            delivery_fee: 0,
                            valid_days: 15,
                            vat_rate: vatRate,
                            current_vat_rate: vatRate,
                        },
                    });
                });
            });
        });
    });
});

// PUT devis : valide, calcule les totaux côté serveur, génère le PDF,
// enregistre et reporte le total sur la commande.
app.put('/api/orders/:id/quote', requireAuth, (req, res) => {
    const { items, delivery_fee, valid_days } = req.body || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
        return res.status(400).json({ error: 'Le devis doit contenir entre 1 et 200 lignes.' });
    }
    const cleanItems = [];
    for (const it of items) {
        const name = typeof it.name === 'string' ? it.name.trim() : '';
        const quantity = Number(it.quantity);
        const unitPrice = Number(it.unit_price);
        if (!name || name.length > 200) return res.status(400).json({ error: 'Chaque ligne doit avoir une désignation (200 caractères max).' });
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) return res.status(400).json({ error: `Quantité invalide pour « ${name.slice(0, 40)} ».` });
        if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1e9) return res.status(400).json({ error: `Prix unitaire invalide pour « ${name.slice(0, 40)} ».` });
        cleanItems.push({
            name,
            category: it.category ? String(it.category).trim().slice(0, 100) : '',
            quantity,
            unit_price: Math.round(unitPrice),
        });
    }
    const deliveryFee = delivery_fee === undefined || delivery_fee === '' ? 0 : Number(delivery_fee);
    if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 1e8) return res.status(400).json({ error: 'Frais de livraison invalides.' });
    const validDays = valid_days === undefined ? 15 : Number(valid_days);
    if (!Number.isInteger(validDays) || validDays < 1 || validDays > 365) return res.status(400).json({ error: 'Durée de validité invalide (1 à 365 jours).' });

    db.get('SELECT * FROM orders WHERE id = ?', [req.params.id], (err, order) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!order) return res.status(404).json({ error: 'Commande introuvable.' });

        getDocSettings(({ waNumber, shopAddress, vatRate }) => {
            db.get('SELECT pdf_file FROM quotes WHERE order_id = ?', [order.id], async (qErr, previous) => {
                if (qErr) return res.status(500).json({ error: qErr.message });
                const quoteNumber = quoteNumberFor(order.order_number);
                const totals = computeQuoteTotals({ items: cleanItems, deliveryFee, vatRate });
                const fileName = `Devis_${quoteNumber}_${crypto.randomBytes(12).toString('hex')}.pdf`;
                try {
                    await generateQuotePdf({
                        filePath: path.join(quotesDir, fileName),
                        quoteNumber,
                        orderNumber: order.order_number,
                        issuedAt: new Date(),
                        validDays,
                        clientName: order.client_name,
                        phone: order.phone,
                        shopAddress,
                        pharmacyPhone: formatIntlPhone(waNumber),
                        items: cleanItems,
                        deliveryFee: totals.delivery,
                        vatRate,
                    });
                } catch (e) {
                    console.error('Quote PDF generation failed:', e);
                    return res.status(500).json({ error: 'Génération du PDF impossible.' });
                }

                db.run(
                    `INSERT INTO quotes (order_id, quote_number, items_json, delivery_fee, vat_rate,
                                         total_ht, total_vat, total_ttc, valid_days, pdf_file)
                     VALUES (?,?,?,?,?,?,?,?,?,?)
                     ON CONFLICT(order_id) DO UPDATE SET
                        items_json = excluded.items_json, delivery_fee = excluded.delivery_fee,
                        vat_rate = excluded.vat_rate, total_ht = excluded.total_ht,
                        total_vat = excluded.total_vat, total_ttc = excluded.total_ttc,
                        valid_days = excluded.valid_days, pdf_file = excluded.pdf_file,
                        updated_at = CURRENT_TIMESTAMP`,
                    [order.id, quoteNumber, JSON.stringify(cleanItems), totals.delivery, vatRate,
                        totals.totalHt, totals.totalVat, totals.totalTtc, validDays, fileName],
                    (insErr) => {
                        if (insErr) {
                            fs.unlink(path.join(quotesDir, fileName), () => { });
                            return res.status(500).json({ error: insErr.message });
                        }
                        // L'ancien PDF n'est plus valable : on le supprime.
                        if (previous && previous.pdf_file && previous.pdf_file !== fileName) {
                            fs.unlink(path.join(quotesDir, path.basename(previous.pdf_file)), () => { });
                        }
                        db.run('UPDATE orders SET total = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [totals.totalTtc, order.id]);
                        db.get('SELECT * FROM quotes WHERE order_id = ?', [order.id], (gErr, quote) => {
                            if (gErr || !quote) return res.status(500).json({ error: 'Devis enregistré mais illisible.' });
                            res.json(quoteResponse(order, quote, { draft: false, current_vat_rate: vatRate }));
                        });
                    },
                );
            });
        });
    });
});

// --- APPOINTMENTS ---
// GET all appointments (Admin)
app.get('/api/appointments', requireAuth, (req, res) => {
    db.all("SELECT * FROM appointments ORDER BY date_time DESC", [], (err, rows) => {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", "data": rows });
    });
});

// POST new appointment (public)
app.post('/api/appointments', appointmentRateLimit, (req, res) => {
    const { client_name, phone, service_type, date_time } = req.body || {};
    const cleanName = typeof client_name === 'string' ? client_name.trim().slice(0, 120) : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 30) : '';
    const cleanService = typeof service_type === 'string' ? service_type.trim().slice(0, 120) : '';
    const appointmentDate = new Date(date_time);
    if (!cleanName || !cleanPhone || !cleanService || !date_time || Number.isNaN(appointmentDate.getTime())) {
        return res.status(400).json({ error: 'Nom, téléphone, service et date valides sont requis.' });
    }
    if (appointmentDate.getTime() < Date.now() - 60_000) {
        return res.status(400).json({ error: 'La date du rendez-vous doit être dans le futur.' });
    }
    const sql = 'INSERT INTO appointments (client_name, phone, service_type, date_time) VALUES (?,?,?,?)';
    const params = [cleanName, cleanPhone, cleanService, appointmentDate.toISOString()];

    db.run(sql, params, function (err) {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", "id": this.lastID });
    });
});

// PATCH appointment status (admin)
app.patch('/api/appointments/:id', requireAuth, (req, res) => {
    const { status } = req.body || {};
    if (!['pending', 'confirmed', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Statut invalide.' });
    }
    db.run('UPDATE appointments SET status = ? WHERE id = ?', [status, req.params.id], function (err) {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", changes: this.changes });
    });
});

// --- PRESCRIPTIONS ---
// POST upload prescription (public, rate-limité)
app.post('/api/prescriptions', prescriptionRateLimit, upload.single('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const { phone, client_name } = req.body;
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 30) : '';
    const cleanName = typeof client_name === 'string' ? client_name.trim().slice(0, 120) : '';
    if (!cleanPhone) {
        fs.unlink(req.file.path, () => { });
        return res.status(400).json({ error: 'Téléphone requis.' });
    }

    let fileName;
    try {
        // Normalisée par sharp puis stockée dans prescriptions/ — dossier
        // jamais servi publiquement : accès via /api/prescriptions/:id/image.
        fileName = await saveUploadedImage(req.file, prescriptionsDir);
    } catch (e) {
        console.error('Image processing failed:', e.message);
        return res.status(400).json({ error: `Image illisible — utilisez une photo ${FORMATS_LABEL}.` });
    }

    const sql = 'INSERT INTO prescriptions (client_name, phone, image_url) VALUES (?,?,?)';
    db.run(sql, [cleanName || 'Anonyme', cleanPhone, fileName], function (err) {
        if (err) return res.status(400).json({ "error": err.message });
        res.json({ "message": "success", "id": this.lastID });
    });
});

// GET all prescriptions (Admin — données de santé, jamais publiques)
app.get('/api/prescriptions', requireAuth, (req, res) => {
    db.all("SELECT * FROM prescriptions ORDER BY created_at DESC", [], (err, rows) => {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", "data": rows.map((row) => ({
            ...row,
            image_url: `/api/prescriptions/${row.id}/image`,
        })) });
    });
});

// Une ordonnance est une donnée médicale : son fichier exige toujours un token admin.
app.get('/api/prescriptions/:id/image', requireAuth, (req, res) => {
    db.get('SELECT image_url FROM prescriptions WHERE id = ?', [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: 'Ordonnance introuvable.' });
        const filename = path.basename(row.image_url);
        const currentPath = path.join(prescriptionsDir, filename);
        const legacyPath = path.join(uploadDir, filename);
        const filePath = fs.existsSync(currentPath) ? currentPath : legacyPath;
        if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Fichier introuvable.' });
        res.sendFile(filePath);
    });
});

// PATCH prescription status / notes (admin)
app.patch('/api/prescriptions/:id', requireAuth, (req, res) => {
    const { status, notes } = req.body || {};
    if (status !== undefined && !['pending', 'ready', 'picked_up'].includes(status)) {
        return res.status(400).json({ error: 'Statut invalide.' });
    }
    const sets = [];
    const params = [];
    if (status !== undefined) { sets.push('status = ?'); params.push(status); }
    if (notes !== undefined) { sets.push('notes = ?'); params.push(String(notes).slice(0, 2000)); }
    if (sets.length === 0) return res.status(400).json({ error: 'Rien à mettre à jour.' });
    params.push(req.params.id);

    db.run(`UPDATE prescriptions SET ${sets.join(', ')} WHERE id = ?`, params, function (err) {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success", changes: this.changes });
    });
});

// --- SETTINGS (Paramètres admin) ---
// GET settings — public limité : le front a besoin du numéro WhatsApp.
app.get('/api/settings', (req, res) => {
    db.get("SELECT whatsapp_number, is_open_override, hours_json, shop_address, vat_enabled, vat_rate FROM pharmacy_info WHERE id = 1", [], (err, row) => {
        if (err || !row) return res.json({ whatsapp_number: DEFAULT_WHATSAPP });
        res.json({
            whatsapp_number: row.whatsapp_number || DEFAULT_WHATSAPP,
            is_open_override: row.is_open_override,
            hours: row.hours_json ? JSON.parse(row.hours_json) : null,
            shop_address: row.shop_address || '',
            vat_enabled: !!row.vat_enabled,
            vat_rate: row.vat_rate ?? 18,
        });
    });
});

// PUT settings (admin) : numéro WhatsApp + ouverture forcée.
app.put('/api/settings', requireAuth, (req, res) => {
    const { whatsapp_number, is_open_override, shop_address, vat_enabled, vat_rate } = req.body || {};
    const sets = [];
    const params = [];
    if (whatsapp_number !== undefined) {
        const cleaned = String(whatsapp_number).replace(/[^0-9]/g, '');
        if (cleaned.length < 9 || cleaned.length > 15) {
            return res.status(400).json({ error: 'Numéro WhatsApp invalide (format international sans +, ex. 221781669777).' });
        }
        sets.push('whatsapp_number = ?');
        params.push(cleaned);
    }
    if (is_open_override !== undefined) {
        if (![null, 0, 1].includes(is_open_override)) return res.status(400).json({ error: 'Valeur override invalide.' });
        sets.push('is_open_override = ?');
        params.push(is_open_override);
    }
    if (shop_address !== undefined) {
        sets.push('shop_address = ?');
        params.push(String(shop_address).trim().slice(0, 300));
    }
    if (vat_enabled !== undefined) {
        if (typeof vat_enabled !== 'boolean') return res.status(400).json({ error: 'Valeur TVA invalide.' });
        sets.push('vat_enabled = ?');
        params.push(vat_enabled ? 1 : 0);
    }
    if (vat_rate !== undefined) {
        const rate = Number(vat_rate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 50) return res.status(400).json({ error: 'Taux de TVA invalide (0 à 50 %).' });
        sets.push('vat_rate = ?');
        params.push(rate);
    }
    if (sets.length === 0) return res.status(400).json({ error: 'Rien à mettre à jour.' });

    db.run(`UPDATE pharmacy_info SET ${sets.join(', ')} WHERE id = 1`, params, function (err) {
        if (err) res.status(400).json({ "error": err.message });
        else res.json({ "message": "success" });
    });
});

// --- PHARMACY STATUS ---
// GET Current Status (Open/Closed)
app.get('/api/status', (req, res) => {
    db.get("SELECT * FROM pharmacy_info WHERE id = 1", [], (err, row) => {
        if (err || !row) return res.json({ isOpen: false, reason: "No Data" });

        // Override check
        if (row.is_open_override === 1) return res.json({ isOpen: true, status: "Ouvert (Force)" });
        if (row.is_open_override === 0) return res.json({ isOpen: false, status: "Fermé (Force)" });

        // Time logic
        const now = new Date();
        const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        const dayName = days[now.getDay()];
        const hours = JSON.parse(row.hours_json);
        const todayHours = hours[dayName];

        if (!todayHours || !todayHours.open || !todayHours.close) {
            return res.json({ isOpen: false, status: "Fermé (Jour de repos)" });
        }

        const currentTime = now.getHours() * 60 + now.getMinutes();
        const [openH, openM] = todayHours.open.split(':').map(Number);
        const [closeH, closeM] = todayHours.close.split(':').map(Number);
        const openTime = openH * 60 + openM;
        const closeTime = closeH * 60 + closeM;

        const isOpen = currentTime >= openTime && currentTime < closeTime;
        res.json({ isOpen, status: isOpen ? "Ouvert" : "Fermé" });
    });
});

// Upload Image Utility (admin — utilisé par le formulaire produit)
app.post('/api/upload', requireAuth, upload.single('image'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Aucun fichier reçu.' });
    }
    try {
        // Chemin relatif : le front le résout sur son origine (assetUrl).
        const fileName = await saveUploadedImage(req.file, productsDir);
        res.json({ imageUrl: `/uploads/products/${fileName}` });
    } catch (e) {
        console.error('Image processing failed:', e.message);
        res.status(400).json({ error: `Image illisible — utilisez une photo ${FORMATS_LABEL}.` });
    }
});

// Envoi d'une fiche technique PDF (admin — formulaire produit). Nom de
// fichier lisible (nom d'origine nettoyé) + partie aléatoire.
app.post('/api/upload-datasheet', requireAuth, datasheetUpload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const tmpPath = req.file.path;
    try {
        const head = Buffer.alloc(5);
        const fd = fs.openSync(tmpPath, 'r');
        fs.readSync(fd, head, 0, 5, 0);
        fs.closeSync(fd);
        if (head.toString('latin1') !== '%PDF-') {
            fs.unlink(tmpPath, () => { });
            return res.status(400).json({ error: 'Fichier illisible — la fiche technique doit être un vrai PDF.' });
        }
        // multer décode le nom en latin1 : on le relit en UTF-8 (accents).
        const original = Buffer.from(req.file.originalname || 'fiche', 'latin1').toString('utf8');
        const base = path.basename(original, path.extname(original))
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'fiche';
        const fileName = `${base}_${crypto.randomBytes(8).toString('hex')}.pdf`;
        fs.renameSync(tmpPath, path.join(datasheetsDir, fileName));
        res.json({ datasheetUrl: `/uploads/datasheets/${fileName}` });
    } catch (e) {
        fs.unlink(tmpPath, () => { });
        console.error('Datasheet upload failed:', e.message);
        res.status(500).json({ error: 'Enregistrement de la fiche impossible.' });
    }
});

// --- STATS (Dashboard, admin) ---
// Comptage via COUNT(*) plutôt que de renvoyer toutes les lignes au client.
app.get('/api/stats', requireAuth, (req, res) => {
    db.get("SELECT COUNT(*) AS c FROM products", (e1, products) => {
        db.get("SELECT COUNT(*) AS c FROM prescriptions", (e2, prescriptions) => {
            // Rendez-vous du jour (date UTC, comme l'ancien calcul côté client).
            db.get(
                "SELECT COUNT(*) AS c FROM appointments WHERE date(date_time) = date('now')",
                (e3, appointments) => {
                    db.get("SELECT COUNT(*) AS c FROM orders", (e4, orders) => {
                        db.get("SELECT COUNT(*) AS c FROM orders WHERE status = 'received'", (e5, pending) => {
                            const err = e1 || e2 || e3 || e4 || e5;
                            if (err) return res.status(400).json({ "error": err.message });
                            res.json({
                                "message": "success",
                                "data": {
                                    products: products.c,
                                    appointments: appointments.c,
                                    prescriptions: prescriptions.c,
                                    orders: orders.c,
                                    orders_pending: pending.c
                                }
                            });
                        });
                    });
                }
            );
        });
    });
});

// Admin Login — mot de passe via ADMIN_PASSWORD (comparaison à temps
// constant), token signé vérifié partout. 2FA TOTP optionnelle : définir
// ADMIN_TOTP_SECRET (npm run totp-setup) pour exiger en plus un code
// Google Authenticator à 6 chiffres.
app.post('/api/login', loginRateLimit, (req, res) => {
    const { password, otp } = req.body || {};
    const expected = Buffer.from(String(ADMIN_PASSWORD));
    const given = Buffer.from(String(password || ''));
    const passwordOk = expected.length === given.length
        && require('crypto').timingSafeEqual(expected, given);

    if (!passwordOk) {
        return res.status(401).json({ success: false, message: 'Mot de passe incorrect' });
    }

    const totpSecret = process.env.ADMIN_TOTP_SECRET;
    if (totpSecret) {
        if (!otp) {
            return res.status(401).json({ success: false, otpRequired: true, message: 'Code de vérification requis' });
        }
        if (!verifyTotp(totpSecret, otp)) {
            return res.status(401).json({ success: false, otpRequired: true, message: 'Code de vérification invalide' });
        }
    }

    res.json({ success: true, token: createToken() });
});

// Gestion d'erreur (multer : taille / type de fichier)
app.use((err, req, res, next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') {
        if (req.path === '/api/upload-datasheet') return res.status(400).json({ error: 'PDF trop lourd (10 Mo maximum).' });
        return res.status(400).json({ error: `Image trop lourde (${MAX_UPLOAD_LABEL} maximum).` });
    }
    if (err) return res.status(400).json({ error: err.message });
    next();
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
