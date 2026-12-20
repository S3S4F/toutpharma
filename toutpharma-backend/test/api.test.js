const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { generateSecret, currentCode } = require('../lib/totp');

// 2FA activée dans l'environnement de test : le login doit exiger le code.
const TEST_TOTP_SECRET = generateSecret();

let serverProcess;
let baseUrl;
let temporaryDirectory;
let token;
let serverOutput = '';

const getFreePort = () => new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
    });
});

const requestJson = async (pathname, options = {}) => {
    const response = await fetch(`${baseUrl}${pathname}`, options);
    const data = await response.json().catch(() => ({}));
    return { response, data };
};

before(async () => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'toutpharma-test-'));
    // Ancien bon de commande au nom prévisible : doit être renommé au démarrage.
    fs.mkdirSync(path.join(temporaryDirectory, 'uploads', 'orders'), { recursive: true });
    fs.writeFileSync(path.join(temporaryDirectory, 'uploads', 'orders', 'BonCommande_CMD-2025-0001.pdf'), '%PDF-1.4 ancien');
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProcess = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        // Démarrer volontairement hors du backend reproduit l'ancien bug où
        // Multer écrivait les images dans le mauvais dossier.
        cwd: temporaryDirectory,
        env: {
            ...process.env,
            NODE_ENV: 'test',
            PORT: String(port),
            PUBLIC_URL: baseUrl,
            DB_PATH: path.join(temporaryDirectory, 'database.sqlite'),
            UPLOAD_DIR: path.join(temporaryDirectory, 'uploads'),
            ADMIN_PASSWORD: 'correct-horse-battery-staple',
            ADMIN_TOKEN_SECRET: 'test-secret-with-at-least-thirty-two-characters',
            ADMIN_TOTP_SECRET: TEST_TOTP_SECRET,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProcess.stdout.on('data', (chunk) => { serverOutput += chunk; });
    serverProcess.stderr.on('data', (chunk) => { serverOutput += chunk; });

    for (let attempt = 0; attempt < 50; attempt += 1) {
        try {
            const response = await fetch(`${baseUrl}/api/products`);
            if (response.ok) break;
        } catch { /* attendre le démarrage */ }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const login = await requestJson('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'correct-horse-battery-staple', otp: currentCode(TEST_TOTP_SECRET) }),
    });
    assert.equal(login.response.status, 200, serverOutput);
    token = login.data.token;
});

after(() => {
    if (serverProcess) serverProcess.kill('SIGTERM');
    if (temporaryDirectory) fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test('rejette un rendez-vous invalide', async () => {
    const { response } = await requestJson('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: '', phone: '', service_type: '', date_time: 'incorrect' }),
    });
    assert.equal(response.status, 400);
});

test('upload produit : le fichier est réellement affichable', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), 'produit.png');
    const uploadResponse = await fetch(`${baseUrl}/api/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });
    assert.equal(uploadResponse.status, 200);
    const { imageUrl } = await uploadResponse.json();
    // L'API renvoie un chemin relatif (résolu par le front via assetUrl) et
    // l'image est normalisée en WebP par sharp.
    assert.match(imageUrl, /^\/uploads\/products\//);
    const imageResponse = await fetch(`${baseUrl}${imageUrl}`);
    assert.equal(imageResponse.status, 200);
    assert.equal(imageResponse.headers.get('content-type'), 'image/webp');
});

test('rejette un faux fichier image', async () => {
    const form = new FormData();
    form.append('image', new Blob(['pas une image'], { type: 'image/png' }), 'faux.png');
    const response = await fetch(`${baseUrl}/api/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });
    assert.equal(response.status, 400);
});

test('une ordonnance est privée et reste lisible par un administrateur', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), 'ordonnance.png');
    form.append('phone', '771234567');
    const uploadResponse = await fetch(`${baseUrl}/api/prescriptions`, { method: 'POST', body: form });
    assert.equal(uploadResponse.status, 200);
    const { id } = await uploadResponse.json();

    const anonymousResponse = await fetch(`${baseUrl}/api/prescriptions/${id}/image`);
    assert.equal(anonymousResponse.status, 401);
    const adminResponse = await fetch(`${baseUrl}/api/prescriptions/${id}/image`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(adminResponse.status, 200);

    const [filename] = fs.readdirSync(path.join(temporaryDirectory, 'uploads', 'prescriptions'));
    const publicResponse = await fetch(`${baseUrl}/uploads/prescriptions/${filename}`);
    assert.equal(publicResponse.status, 404);
});

test('les prix envoyés par le navigateur sont ignorés', async () => {
    const { response, data } = await requestJson('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            phone: '771234567',
            items: [{ name: 'Produit', category: 'Test', quantity: 2, price: 999999 }],
        }),
    });
    assert.equal(response.status, 200);
    assert.equal(data.total, 0);
});

test('des commandes simultanées reçoivent des numéros uniques', async () => {
    const body = JSON.stringify({ phone: '771234567', items: [{ name: 'Produit', quantity: 1 }] });
    const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
    const responses = await Promise.all([
        requestJson('/api/orders', options),
        requestJson('/api/orders', options),
    ]);
    assert.equal(responses[0].response.status, 200);
    assert.equal(responses[1].response.status, 200);
    assert.notEqual(responses[0].data.orderNumber, responses[1].data.orderNumber);
});

test('bon de commande : nom de PDF non devinable, anciens noms retirés', async () => {
    const { response, data } = await requestJson('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'Client Privé', phone: '771234567', items: [{ name: 'Produit', quantity: 1 }] }),
    });
    assert.equal(response.status, 200);
    assert.match(data.pdfUrl, /\/uploads\/orders\/BonCommande_CMD-\d{4}-\d{4}_[0-9a-f]{24}\.pdf$/);
    assert.equal((await fetch(data.pdfUrl)).status, 200);
    assert.equal((await fetch(`${baseUrl}/uploads/orders/BonCommande_${data.orderNumber}.pdf`)).status, 404);
    // L'ancien fichier présent avant le démarrage a été renommé.
    assert.equal((await fetch(`${baseUrl}/uploads/orders/BonCommande_CMD-2025-0001.pdf`)).status, 404);
    const renamed = fs.readdirSync(path.join(temporaryDirectory, 'uploads', 'orders'))
        .filter((f) => /^BonCommande_CMD-2025-0001_[0-9a-f]{24}\.pdf$/.test(f));
    assert.equal(renamed.length, 1);
});

const uploadDatasheet = (content, { name = 'Fiche Tensiomètre.pdf', type = 'application/pdf', auth: withAuth = true } = {}) => {
    const form = new FormData();
    form.append('file', new Blob([content], { type }), name);
    return fetch(`${baseUrl}/api/upload-datasheet`, {
        method: 'POST',
        headers: withAuth ? { Authorization: `Bearer ${token}` } : {},
        body: form,
    });
};

test('fiche produit : référence, unité et fiche technique PDF', async () => {
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    assert.equal((await uploadDatasheet('%PDF-1.4 x', { auth: false })).status, 401);
    assert.equal((await uploadDatasheet('pas un pdf')).status, 400);
    assert.equal((await uploadDatasheet('%PDF-1.4 x', { type: 'image/png', name: 'x.png' })).status, 400);

    const up = await uploadDatasheet('%PDF-1.4 fiche A');
    assert.equal(up.status, 200);
    const { datasheetUrl } = await up.json();
    assert.match(datasheetUrl, /^\/uploads\/datasheets\/Fiche-Tensiometre_[0-9a-f]{16}\.pdf$/);
    assert.equal((await fetch(`${baseUrl}${datasheetUrl}`)).status, 200);

    // Lien de fiche arbitraire refusé (ni PDF envoyé, ni http/https).
    const bad = await requestJson('/api/products', {
        method: 'POST', headers,
        body: JSON.stringify({ name: 'X', category: 'Y', datasheet_url: 'javascript:alert(1)' }),
    });
    assert.equal(bad.response.status, 400);

    const created = await requestJson('/api/products', {
        method: 'POST', headers,
        body: JSON.stringify({
            name: 'Tensiomètre fiche', category: 'Diagnostic',
            reference: '  OMR-M3  ', sale_unit: 'Pièce', datasheet_url: datasheetUrl,
        }),
    });
    assert.equal(created.response.status, 200);
    const id = created.data.data.id;
    const { data: list } = await requestJson('/api/products');
    const product = list.data.find((p) => p.id === id);
    assert.equal(product.reference, 'OMR-M3');
    assert.equal(product.sale_unit, 'Pièce');
    assert.equal(product.datasheet_url, datasheetUrl);

    // Remplacer la fiche supprime l'ancien PDF ; supprimer le produit aussi.
    const second = await (await uploadDatasheet('%PDF-1.4 fiche B')).json();
    const updated = await requestJson(`/api/products/${id}`, {
        method: 'PUT', headers,
        body: JSON.stringify({ ...product, datasheet_url: second.datasheetUrl }),
    });
    assert.equal(updated.response.status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await fetch(`${baseUrl}${datasheetUrl}`)).status, 404);
    assert.equal((await fetch(`${baseUrl}${second.datasheetUrl}`)).status, 200);
    await fetch(`${baseUrl}/api/products/${id}`, { method: 'DELETE', headers });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await fetch(`${baseUrl}${second.datasheetUrl}`)).status, 404);

    // La référence et l'unité suivent la commande jusqu'au message WhatsApp.
    const order = await requestJson('/api/orders', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '771234567', items: [{ name: 'Gants', reference: 'GN-100', sale_unit: 'Boîte de 100', quantity: 3 }] }),
    });
    assert.equal(order.response.status, 200);
    assert.match(decodeURIComponent(order.data.whatsappUrl), /Gants \(Réf\. GN-100\) — Qté : 3 × Boîte de 100/);
});

const auth = () => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

const createOrderWithProduct = async () => {
    // Prix interne connu du catalogue : doit pré-remplir le devis.
    await requestJson('/api/products', {
        method: 'POST', headers: auth(),
        body: JSON.stringify({ name: 'Tensiomètre devis', category: 'Diagnostic', price: 25000 }),
    });
    const { data } = await requestJson('/api/orders', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_name: 'Clinique Test', phone: '771112233',
            items: [{ name: 'Tensiomètre devis', category: 'Diagnostic', quantity: 2 }, { name: 'Article inconnu', quantity: 1 }],
        }),
    });
    const { data: list } = await requestJson('/api/orders', { headers: auth() });
    return list.data.find((o) => o.order_number === data.orderNumber);
};

test('devis : réservé à l’administrateur', async () => {
    const order = await createOrderWithProduct();
    const { response } = await requestJson(`/api/orders/${order.id}/quote`);
    assert.equal(response.status, 401);
    const put = await requestJson(`/api/orders/${order.id}/quote`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ name: 'X', quantity: 1, unit_price: 1 }] }),
    });
    assert.equal(put.response.status, 401);
});

test('devis : brouillon pré-rempli avec le prix interne du catalogue', async () => {
    const order = await createOrderWithProduct();
    const { response, data } = await requestJson(`/api/orders/${order.id}/quote`, { headers: auth() });
    assert.equal(response.status, 200);
    assert.equal(data.data.draft, true);
    assert.equal(data.data.quote_number, order.order_number.replace('CMD-', 'DEV-'));
    assert.equal(data.data.valid_days, 15);
    assert.deepEqual(data.data.items.map((i) => i.unit_price), [25000, 0]);
});

test('devis : totaux calculés côté serveur, TVA selon les paramètres, PDF privé', async () => {
    const order = await createOrderWithProduct();
    const body = (extra = {}) => JSON.stringify({
        items: [{ name: 'Tensiomètre', quantity: 2, unit_price: 25000.4 }, { name: 'Brassard', quantity: 1, unit_price: 5000 }],
        delivery_fee: 2000, valid_days: 30, total_ttc: 1, ...extra,
    });

    // Sans TVA
    await requestJson('/api/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ vat_enabled: false }) });
    let { response, data } = await requestJson(`/api/orders/${order.id}/quote`, { method: 'PUT', headers: auth(), body: body() });
    assert.equal(response.status, 200, JSON.stringify(data));
    assert.equal(data.data.total_ht, 57000);
    assert.equal(data.data.total_vat, 0);
    assert.equal(data.data.total_ttc, 57000);
    const firstPdf = data.data.pdf_url;

    // Avec TVA 18 % : nouveau PDF, l'ancien lien n'est plus servi
    await requestJson('/api/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ vat_enabled: true, vat_rate: 18, shop_address: 'Rue 10, Dakar' }) });
    ({ response, data } = await requestJson(`/api/orders/${order.id}/quote`, { method: 'PUT', headers: auth(), body: body() }));
    assert.equal(response.status, 200);
    assert.equal(data.data.total_vat, 10260);
    assert.equal(data.data.total_ttc, 67260);
    assert.equal(data.data.valid_days, 30);
    assert.match(data.data.pdf_url, /\/uploads\/quotes\/Devis_DEV-\d{4}-\d{4}_[0-9a-f]{24}\.pdf$/);
    assert.match(data.data.whatsapp_url, /^https:\/\/wa\.me\/221771112233\?text=/);

    const pdf = await fetch(data.data.pdf_url);
    assert.equal(pdf.status, 200);
    assert.equal((await pdf.arrayBuffer()).byteLength > 1000, true);
    assert.equal((await fetch(firstPdf)).status, 404);

    // Le total est reporté sur la commande
    const { data: list } = await requestJson('/api/orders', { headers: auth() });
    const updated = list.data.find((o) => o.id === order.id);
    assert.equal(updated.total, 67260);
    assert.equal(updated.quote_number, order.order_number.replace('CMD-', 'DEV-'));

    await requestJson('/api/settings', { method: 'PUT', headers: auth(), body: JSON.stringify({ vat_enabled: false }) });
});

test('devis : rejette les lignes et paramètres invalides', async () => {
    const order = await createOrderWithProduct();
    const put = (payload) => requestJson(`/api/orders/${order.id}/quote`, { method: 'PUT', headers: auth(), body: JSON.stringify(payload) });
    const line = { name: 'Article', quantity: 1, unit_price: 100 };
    for (const payload of [
        { items: [] },
        { items: [{ ...line, name: ' ' }] },
        { items: [{ ...line, quantity: 0 }] },
        { items: [{ ...line, quantity: 1.5 }] },
        { items: [{ ...line, unit_price: -1 }] },
        { items: [line], delivery_fee: -5 },
        { items: [line], valid_days: 0 },
    ]) {
        const { response } = await put(payload);
        assert.equal(response.status, 400, JSON.stringify(payload));
    }
    const missing = await requestJson('/api/orders/999999/quote', { method: 'PUT', headers: auth(), body: JSON.stringify({ items: [line] }) });
    assert.equal(missing.response.status, 404);
});

test('la 2FA TOTP est exigée quand elle est configurée', async () => {
    const body = (extra) => ({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'correct-horse-battery-staple', ...extra }),
    });
    // Mot de passe correct mais pas de code → refus explicite otpRequired.
    const without = await requestJson('/api/login', body({}));
    assert.equal(without.response.status, 401);
    assert.equal(without.data.otpRequired, true);
    // Code faux → refus.
    const wrong = await requestJson('/api/login', body({ otp: '000000' }));
    assert.equal(wrong.response.status, 401);
    // Code valide → token délivré.
    const ok = await requestJson('/api/login', body({ otp: currentCode(TEST_TOTP_SECRET) }));
    assert.equal(ok.response.status, 200);
    assert.ok(ok.data.token);
});

test('bloque les tentatives répétées de connexion', async () => {
    let status;
    // Limite : 10 essais / 15 min (un essai avec 2FA = 2 requêtes).
    for (let attempt = 0; attempt < 11; attempt += 1) {
        const result = await requestJson('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: 'incorrect' }),
        });
        status = result.response.status;
    }
    assert.equal(status, 429);
});
