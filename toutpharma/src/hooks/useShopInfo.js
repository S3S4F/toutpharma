import { useEffect, useState } from 'react';
import { api } from '../lib/api';

// Coordonnées publiques de la boutique, réglées dans Admin → Paramètres
// (numéro WhatsApp, adresse). Une seule requête par chargement de page,
// partagée par l'en-tête, le pied de page, Contact, Services…
const DEFAULT_NUMBER = '221781669777';
let cache = null;
let pending = null;

const load = () => {
    if (!pending) {
        pending = api.getSettings()
            .then((s) => {
                cache = { number: s.whatsapp_number || DEFAULT_NUMBER, address: s.shop_address || '' };
                return cache;
            })
            .catch(() => {
                pending = null; // réessayer au prochain composant
                return { number: DEFAULT_NUMBER, address: '' };
            });
    }
    return pending;
};

/** « 221784255594 » → « +221 78 425 55 94 » */
export const formatPhone = (num) => {
    const d = String(num || '').replace(/\D/g, '');
    if (/^221\d{9}$/.test(d)) {
        const p = d.slice(3);
        return `+221 ${p.slice(0, 2)} ${p.slice(2, 5)} ${p.slice(5, 7)} ${p.slice(7, 9)}`;
    }
    return d ? `+${d}` : '';
};

export function useShopInfo() {
    const [info, setInfo] = useState(cache || { number: DEFAULT_NUMBER, address: '' });
    useEffect(() => {
        let alive = true;
        load().then((i) => { if (alive) setInfo(i); });
        return () => { alive = false; };
    }, []);
    return {
        number: info.number,
        address: info.address,
        phoneLabel: formatPhone(info.number),
        telUrl: `tel:+${info.number}`,
        whatsappUrl: (text) => `https://wa.me/${info.number}${text ? `?text=${encodeURIComponent(text)}` : ''}`,
    };
}
