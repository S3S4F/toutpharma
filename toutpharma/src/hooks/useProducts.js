import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';

// Récupération des produits — factorise le pattern fetch/loading/erreur qui
// était copié dans Home (App.jsx), Equipment et AdminProducts.
export function useProducts() {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);

    // setState uniquement dans les callbacks de la promesse : aucun setState
    // synchrone dans l'effet (règle react-hooks/set-state-in-effect).
    const refetch = useCallback(() => api.getProducts()
        .then(setProducts)
        .catch((error) => console.error('Failed to fetch products', error))
        .finally(() => setLoading(false)), []);

    useEffect(() => {
        refetch();
    }, [refetch]);

    return { products, loading, refetch };
}
