import React, { useState } from 'react';
import { ShoppingCart, Search, Menu, X, ChevronDown } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { useShopInfo } from '../../hooks/useShopInfo';
import PharmacyStatus from './PharmacyStatus';

const NAV_LINKS = [
    { to: '/equipements', label: 'Catalogue équipements' },
    { to: '/services', label: 'Services & Rendez-vous' },
    { to: '/livraison', label: 'Livraison 24h' },
    { to: '/contact', label: 'Contact' },
];

// Recherche : renvoie vers le catalogue filtré (?q=…). Utilisée en haut sur
// ordinateur et dans le menu mobile.
function SearchForm({ onDone, className = '' }) {
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const current = location.pathname === '/equipements' ? searchParams.get('q') || '' : '';
    // Clé = recherche courante : le champ se recale quand l'URL change.
    return <SearchInput key={current} initial={current} className={className}
        onSubmit={(q) => {
            navigate(q ? `/equipements?q=${encodeURIComponent(q)}` : '/equipements');
            onDone?.();
        }} />;
}

function SearchInput({ initial, onSubmit, className }) {
    const [value, setValue] = useState(initial);
    return (
        <form role="search" className={`relative w-full ${className}`}
            onSubmit={(e) => { e.preventDefault(); onSubmit(value.trim()); }}>
            <input
                type="search"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                aria-label="Rechercher dans le catalogue"
                placeholder="Rechercher un équipement, un consommable..."
                className="w-full pl-5 pr-12 py-3 rounded-full border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-giphar-green/20 focus:border-giphar-green outline-hidden transition-all placeholder:text-gray-400"
            />
            <button type="submit" aria-label="Lancer la recherche" className="absolute right-2 top-1.5 p-1.5 bg-giphar-green text-white rounded-full hover:bg-giphar-green-dark transition-colors cursor-pointer">
                <Search size={18} />
            </button>
        </form>
    );
}

export default function Navbar() {
    const { totalItems, setIsOpen } = useCart();
    const { phoneLabel, telUrl } = useShopInfo();
    const [menuOpen, setMenuOpen] = useState(false);

    return (
        <nav className="sticky top-0 z-50 bg-white border-b border-gray-100 shadow-xs">
            {/* Top Bar - Contact & Hours */}
            <div className="bg-giphar-green text-white text-xs py-2 hidden sm:block">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex justify-between items-center">
                    <div className="flex items-center gap-4 opacity-90">
                        <span>📍 Dakar, Sénégal</span>
                        <a href={telUrl} className="hover:underline">📞 {phoneLabel}</a>
                    </div>
                    <div className="flex items-center gap-4 font-medium">
                        <Link to="/contact" className="hover:underline">Contact</Link>
                    </div>
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex justify-between items-center h-20 gap-8">
                    {/* Logo */}
                    <Link to="/" className="flex items-center gap-2 shrink-0 group">
                        <div className="w-10 h-10 bg-giphar-green-light rounded-tl-xl rounded-br-xl flex items-center justify-center text-white font-bold text-2xl group-hover:bg-giphar-green group-hover:rotate-10 transition-all duration-300">
                            +
                        </div>
                        <div className="flex flex-col">
                            <span className="text-2xl font-bold text-giphar-green leading-none tracking-tight">
                                ToutPharma
                            </span>
                            <span className="text-[10px] text-giphar-green font-medium tracking-widest uppercase opacity-70">
                                Grossiste Médical
                            </span>
                        </div>
                    </Link>

                    {/* Search Bar - Central */}
                    <div className="hidden md:flex flex-1 max-w-xl mx-auto">
                        <SearchForm />
                    </div>

                    {/* Right Actions */}
                    <div className="flex items-center gap-6">
                        {/* Status Badge */}
                        <div className="hidden xl:block">
                            <PharmacyStatus />
                        </div>

                        {/* Cart */}
                        <button
                            onClick={() => setIsOpen(true)}
                            className="relative flex flex-col items-center text-gray-500 hover:text-giphar-green active:scale-90 transition-all group cursor-pointer"
                        >
                            <div className="relative">
                                <ShoppingCart size={24} strokeWidth={1.5} className="group-hover:scale-110 transition-transform" />
                                {totalItems > 0 && (
                                    <span
                                        key={totalItems}
                                        className="absolute -top-1.5 -right-1.5 bg-giphar-orange text-white text-[10px] font-bold min-w-4 h-4 px-0.5 rounded-full flex items-center justify-center border border-white animate-pop"
                                    >
                                        {totalItems}
                                    </span>
                                )}
                            </div>
                            <span className="text-[10px] font-medium mt-1">Panier</span>
                        </button>

                        <button
                            onClick={() => setMenuOpen((o) => !o)}
                            aria-expanded={menuOpen}
                            aria-controls="mobile-menu"
                            aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
                            className="md:hidden p-2 text-gray-600 cursor-pointer"
                        >
                            {menuOpen ? <X size={28} /> : <Menu size={28} />}
                        </button>
                    </div>
                </div>
            </div>

            {/* Menu mobile : recherche + liens + téléphone */}
            {menuOpen && (
                <div id="mobile-menu" className="md:hidden border-t border-gray-100 bg-white px-4 pb-5 pt-4 space-y-4 animate-fade-in">
                    <SearchForm onDone={() => setMenuOpen(false)} />
                    <ul className="divide-y divide-gray-100">
                        {NAV_LINKS.map((l) => (
                            <li key={l.to}>
                                <Link to={l.to} onClick={() => setMenuOpen(false)} className="block py-3 font-medium text-gray-700 hover:text-giphar-green">
                                    {l.label}
                                </Link>
                            </li>
                        ))}
                        <li>
                            <Link to="/ordonnance" onClick={() => setMenuOpen(false)} className="block py-3 font-bold text-giphar-orange">
                                Envoyer Ordonnance
                            </Link>
                        </li>
                    </ul>
                    <a href={telUrl} className="block text-center py-3 rounded-xl bg-green-50 text-giphar-green font-semibold">
                        📞 {phoneLabel}
                    </a>
                </div>
            )}

            {/* Secondary Navigation */}
            <div className="border-t border-gray-50 hidden md:block">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center gap-8 text-sm font-medium h-12 text-gray-600">
                        <Link to="/equipements" className="nav-link hover:text-giphar-green transition-colors flex items-center gap-1">
                            Catalogue équipements <ChevronDown size={14} />
                        </Link>
                        <Link to="/services" className="nav-link hover:text-giphar-green transition-colors">
                            Services & Rendez-vous
                        </Link>
                        <Link to="/livraison" className="nav-link hover:text-giphar-green transition-colors">
                            Livraison 24h
                        </Link>
                        <Link to="/ordonnance" className="nav-link text-giphar-orange font-bold hover:text-giphar-orange-hover transition-colors">
                            Envoyer Ordonnance
                        </Link>
                    </div>
                </div>
            </div>
        </nav>
    );
}
