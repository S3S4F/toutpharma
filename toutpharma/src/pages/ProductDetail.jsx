import React, { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, FileText, ImageOff, Loader, PackageSearch, Plus, Minus, ShoppingBag } from 'lucide-react';
import { useProducts } from '../hooks/useProducts';
import { useCart } from '../context/CartContext';
import { assetUrl } from '../lib/api';
import { categoryMeta } from '../lib/categories';
import ProductCard from '../components/ui/ProductCard';

// Fiche produit : image, référence fabricant, unité de vente, description
// complète et fiche technique PDF. Tout reste « sur devis ».
export default function ProductDetail() {
    const { id } = useParams();
    const { products, loading } = useProducts();
    const { addItems } = useCart();
    const [quantity, setQuantity] = useState(1);
    const [added, setAdded] = useState(false);
    const timerRef = useRef(null);

    if (loading) {
        return (
            <div className="flex justify-center items-center py-32">
                <Loader className="animate-spin text-giphar-green" size={48} />
            </div>
        );
    }

    const product = products.find((p) => String(p.id) === String(id));
    if (!product) {
        return (
            <div className="max-w-xl mx-auto px-4 py-24 text-center">
                <PackageSearch size={48} className="mx-auto text-slate-300 mb-4" />
                <h1 className="text-2xl font-bold text-slate-900 mb-2">Produit introuvable</h1>
                <p className="text-slate-500 mb-6">Ce produit n'est plus au catalogue.</p>
                <Link to="/equipements" className="text-giphar-green font-semibold hover:text-giphar-green-dark">
                    ← Voir tout le catalogue
                </Link>
            </div>
        );
    }

    const Icon = categoryMeta(product.category).icon;
    const related = products.filter((p) => p.category === product.category && p.id !== product.id).slice(0, 4);
    const image = product.image_url || product.image;

    const handleAdd = () => {
        addItems([{ ...product, quantity }]);
        setAdded(true);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setAdded(false), 1400);
    };

    const details = [
        product.reference && ['Référence fabricant', product.reference],
        product.sale_unit && ['Unité de vente', product.sale_unit],
        ['Catégorie', product.category],
    ].filter(Boolean);

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-20">
            <Link
                to={`/equipements?categorie=${encodeURIComponent(product.category)}`}
                className="inline-flex items-center gap-2 text-slate-500 hover:text-giphar-green mb-8 transition-colors"
            >
                <ArrowLeft size={18} /> {product.category}
            </Link>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-14">
                <div className="bg-slate-50 rounded-3xl border border-slate-100 aspect-square max-h-[520px] flex items-center justify-center overflow-hidden animate-fade-up">
                    {image ? (
                        <img src={assetUrl(image)} alt={product.name} className="w-full h-full object-cover" />
                    ) : (
                        <span className="flex flex-col items-center gap-2 text-slate-300">
                            <ImageOff size={40} />
                            <span className="text-sm font-medium">Image à venir</span>
                        </span>
                    )}
                </div>

                <div className="flex flex-col animate-fade-up" style={{ animationDelay: '80ms' }}>
                    <span className="inline-flex items-center gap-2 self-start text-sm font-medium text-giphar-green bg-green-50 px-3 py-1 rounded-full mb-4">
                        <Icon size={16} /> {product.category}
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-tight mb-3">{product.name}</h1>
                    <p className="text-lg font-semibold text-giphar-green mb-6">Sur devis</p>

                    <dl className="divide-y divide-slate-100 border-y border-slate-100 mb-6">
                        {details.map(([label, value]) => (
                            <div key={label} className="flex justify-between gap-4 py-3 text-sm">
                                <dt className="text-slate-500">{label}</dt>
                                <dd className="font-semibold text-slate-800 text-right">{value}</dd>
                            </div>
                        ))}
                    </dl>

                    {product.description && (
                        <p className="text-slate-600 leading-relaxed whitespace-pre-line mb-8">{product.description}</p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 mt-auto">
                        <div className="flex items-center justify-between sm:justify-start border border-slate-200 rounded-xl overflow-hidden">
                            <button
                                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                disabled={quantity <= 1}
                                aria-label="Diminuer la quantité"
                                className="w-12 h-12 flex items-center justify-center hover:bg-slate-50 disabled:opacity-30 transition-colors cursor-pointer"
                            >
                                <Minus size={16} />
                            </button>
                            <span className="w-12 text-center font-bold" aria-live="polite">{quantity}</span>
                            <button
                                onClick={() => setQuantity((q) => Math.min(9999, q + 1))}
                                aria-label="Augmenter la quantité"
                                className="w-12 h-12 flex items-center justify-center hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                                <Plus size={16} />
                            </button>
                        </div>
                        <button
                            onClick={handleAdd}
                            className={`shrink-0 sm:flex-1 h-12 px-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer ${added
                                ? 'bg-giphar-green-dark text-white'
                                : 'bg-giphar-green hover:bg-giphar-green-dark text-white shadow-lg shadow-green-200'}`}
                        >
                            {added ? <Check size={18} /> : <ShoppingBag size={18} />}
                            {added ? 'Ajouté à la demande de devis' : 'Ajouter à la demande de devis'}
                        </button>
                    </div>

                    {product.datasheet_url && (
                        <a
                            href={assetUrl(product.datasheet_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-3 h-12 rounded-xl border border-slate-200 hover:border-giphar-green hover:text-giphar-green text-slate-700 font-semibold flex items-center justify-center gap-2 transition-colors"
                        >
                            <FileText size={18} /> Télécharger la fiche technique (PDF)
                        </a>
                    )}
                </div>
            </div>

            {related.length > 0 && (
                <section className="mt-20">
                    <h2 className="text-2xl font-bold text-slate-900 mb-6">Dans la même catégorie</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        {related.map((p) => <ProductCard key={p.id} product={p} />)}
                    </div>
                </section>
            )}
        </div>
    );
}
