import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useCart } from '../context/CartContext';
import { buildReorderItems, loadOrders } from '../utils/orderHistory';

// Historique local des commandes + action « Recommander » (remet tous les
// articles d'une commande au panier, à jour avec le catalogue).
export function useOrderHistory() {
    const { addItems } = useCart();
    const [orders, setOrders] = useState(loadOrders);
    const [reordering, setReordering] = useState(null); // n° de la commande en cours

    useEffect(() => {
        const refresh = () => setOrders(loadOrders());
        window.addEventListener('toutpharma:orders', refresh);
        window.addEventListener('storage', refresh); // autre onglet
        return () => {
            window.removeEventListener('toutpharma:orders', refresh);
            window.removeEventListener('storage', refresh);
        };
    }, []);

    const reorder = useCallback((order) => {
        setReordering(order.orderNumber);
        return api.getProducts()
            .catch(() => []) // hors ligne : on reprend les articles tels quels
            .then((products) => addItems(buildReorderItems(order, products)))
            .finally(() => setReordering(null));
    }, [addItems]);

    return { orders, reorder, reordering };
}
