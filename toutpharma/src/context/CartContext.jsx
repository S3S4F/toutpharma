import { createContext, useContext, useState } from 'react';
import { calculateTotal, calculateQuantity } from '../utils/cart';

const CartContext = createContext();

export function CartProvider({ children }) {
    const [cart, setCart] = useState([]);
    const [isOpen, setIsOpen] = useState(false);

    const addToCart = (product) => {
        setCart(prev => {
            const existing = prev.find(item => item.id === product.id);
            if (existing) {
                return prev.map(item =>
                    item.id === product.id
                        ? { ...item, quantity: item.quantity + 1 }
                        : item
                );
            }
            return [...prev, { ...product, quantity: 1 }];
        });
        setIsOpen(true);
    };

    // Recommander : ajoute plusieurs articles d'un coup (quantités cumulées
    // si l'article est déjà au panier).
    const addItems = (items) => {
        setCart(prev => {
            const next = [...prev];
            items.forEach((item) => {
                const i = next.findIndex((c) => c.id === item.id);
                if (i >= 0) next[i] = { ...next[i], quantity: next[i].quantity + item.quantity };
                else next.push({ ...item });
            });
            return next;
        });
        setIsOpen(true);
    };

    const removeFromCart = (productId) => {
        setCart(prev => prev.filter(item => item.id !== productId));
    };

    const updateQuantity = (productId, delta) => {
        setCart(prev => prev.map(item => {
            if (item.id === productId) {
                const newQuantity = Math.max(0, item.quantity + delta);
                return { ...item, quantity: newQuantity };
            }
            return item;
        }).filter(item => item.quantity > 0));
    };

    const clearCart = () => setCart([]);

    const totalItems = calculateQuantity(cart);
    const totalPrice = calculateTotal(cart);

    return (
        <CartContext.Provider value={{
            cart,
            addToCart,
            addItems,
            removeFromCart,
            updateQuantity,
            clearCart,
            totalItems,
            totalPrice,
            isOpen,
            setIsOpen
        }}>
            {children}
        </CartContext.Provider>
    );
}

// eslint-disable-next-line react-refresh/only-export-components -- hook colocalisé avec son provider, importé partout
export const useCart = () => useContext(CartContext);
