// Historique des commandes du client, gardé uniquement dans son navigateur
// (pas de compte client) : sert au bouton « Recommander ». Rien n'est envoyé
// au serveur ; vider le navigateur efface l'historique.
const ORDERS_KEY = 'toutpharma:orders';
const CLIENT_KEY = 'toutpharma:client';
const MAX_ORDERS = 10;

const read = (key, fallback) => {
    try {
        const value = JSON.parse(localStorage.getItem(key));
        return value ?? fallback;
    } catch {
        return fallback;
    }
};
const write = (key, value) => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch { /* stockage plein ou désactivé : l'historique est facultatif */ }
    // Prévient les autres composants (bannière du catalogue, panier).
    window.dispatchEvent(new Event('toutpharma:orders'));
};

/** Commandes passées, la plus récente d'abord. */
export const loadOrders = () => {
    const orders = read(ORDERS_KEY, []);
    return Array.isArray(orders) ? orders.filter((o) => o && Array.isArray(o.items) && o.items.length) : [];
};

/** Mémorise une commande envoyée (seuls les champs utiles pour la refaire). */
export const saveOrder = (orderNumber, cart) => {
    const items = cart.map(({ id, name, category, reference, sale_unit, image_url, quantity }) => ({
        id, name, category, reference, sale_unit, image_url, quantity,
    }));
    const orders = [{ orderNumber, date: new Date().toISOString(), items }, ...loadOrders()]
        .slice(0, MAX_ORDERS);
    write(ORDERS_KEY, orders);
};

/** Nom et téléphone saisis à la dernière commande (pré-remplissage). */
export const loadClient = () => read(CLIENT_KEY, { name: '', phone: '' });
export const saveClient = (client) => write(CLIENT_KEY, { name: client.name || '', phone: client.phone || '' });

/**
 * Articles à remettre au panier : rafraîchis avec le catalogue actuel
 * (nom, image, référence à jour). Un produit retiré du catalogue reste
 * commandable sous son ancien nom — la pharmacie le traitera sur devis.
 */
export const buildReorderItems = (order, products = []) => order.items.map((item) => {
    const current = products.find((p) => p.id === item.id)
        || products.find((p) => p.name.trim().toLowerCase() === String(item.name).trim().toLowerCase());
    return current ? { ...current, quantity: item.quantity } : { ...item };
});

/** Résumé lisible : « 3 articles · 12 déc. 2026 ». */
export const describeOrder = (order) => {
    const qty = order.items.reduce((s, i) => s + (i.quantity || 0), 0);
    const date = new Date(order.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${qty} article${qty > 1 ? 's' : ''} · ${date}`;
};
