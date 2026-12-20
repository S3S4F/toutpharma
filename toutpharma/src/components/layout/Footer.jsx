import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, Phone, MessageCircle, MapPin } from 'lucide-react';
import { useShopInfo } from '../../hooks/useShopInfo';

// Liens réels uniquement. Réseaux sociaux : à ajouter ici quand les pages
// existent (ex. { label: 'Facebook', href: 'https://facebook.com/…' }).
const SITE_LINKS = [
    { to: '/equipements', label: 'Catalogue équipements' },
    { to: '/services', label: 'Services & Rendez-vous' },
    { to: '/livraison', label: 'Livraison' },
    { to: '/ordonnance', label: 'Envoyer une ordonnance' },
];
const INFO_LINKS = [
    { to: '/contact', label: 'Contact' },
    { to: '/confidentialite', label: 'Politique de confidentialité' },
    { to: '/mentions-legales', label: 'Mentions légales' },
];

export default function Footer() {
    const { phoneLabel, telUrl, whatsappUrl, address } = useShopInfo();
    const linkClass = 'hover:text-giphar-orange transition-colors';

    return (
        <footer className="bg-giphar-green text-slate-300 py-16">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-12">

                    {/* Marque */}
                    <div className="space-y-4">
                        <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-giphar-green-light rounded-lg flex items-center justify-center text-white font-bold text-xl">
                                +
                            </div>
                            <span className="text-2xl font-bold text-white">ToutPharma</span>
                        </div>
                        <p className="text-green-200 text-sm leading-relaxed">
                            Votre partenaire de confiance pour l'équipement médical et pharmaceutique.
                            Devis rapide, livraison sûre à Dakar.
                        </p>
                    </div>

                    <div>
                        <h4 className="text-white font-bold mb-6">Boutique</h4>
                        <ul className="space-y-3 text-sm">
                            {SITE_LINKS.map((l) => (
                                <li key={l.to}><Link to={l.to} className={linkClass}>{l.label}</Link></li>
                            ))}
                        </ul>
                    </div>

                    <div>
                        <h4 className="text-white font-bold mb-6">Informations</h4>
                        <ul className="space-y-3 text-sm">
                            {INFO_LINKS.map((l) => (
                                <li key={l.to}><Link to={l.to} className={linkClass}>{l.label}</Link></li>
                            ))}
                        </ul>
                    </div>

                    {/* Coordonnées (Admin → Paramètres) */}
                    <div>
                        <h4 className="text-white font-bold mb-6">Nous joindre</h4>
                        <ul className="space-y-3 text-sm">
                            <li>
                                <a href={telUrl} className={`inline-flex items-center gap-2 ${linkClass}`}>
                                    <Phone size={16} /> {phoneLabel}
                                </a>
                            </li>
                            <li>
                                <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-2 ${linkClass}`}>
                                    <MessageCircle size={16} /> WhatsApp
                                </a>
                            </li>
                            <li className="inline-flex items-start gap-2 text-green-200">
                                <MapPin size={16} className="mt-0.5 shrink-0" />
                                <span className="whitespace-pre-line">{address || 'Dakar, Sénégal'}</span>
                            </li>
                        </ul>
                    </div>
                </div>

                <div className="border-t border-green-800 pt-8 flex flex-col md:flex-row justify-between items-center gap-4 text-sm text-green-200">
                    <p>© {new Date().getFullYear()} ToutPharma. Tous droits réservés.</p>
                    <p className="flex items-center gap-1">Fait avec <Heart size={14} className="text-giphar-orange fill-giphar-orange" /> au Sénégal</p>
                </div>
            </div>
        </footer>
    );
}
