import React, { useEffect, useState } from 'react';
import { useNavigate, Link, useParams } from 'react-router-dom';
import { ArrowLeft, Upload, Loader, CheckCircle2, AlertCircle, RefreshCw, FileText, X } from 'lucide-react';
import { api, assetUrl } from '../../lib/api';
import { CANONICAL_CATEGORIES } from '../../lib/categories';

// Formulaire produit : création (/admin/products/new) et édition
// (/admin/products/:id/edit) partagent le même composant.
export default function ProductForm() {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = Boolean(id);
    const [loading, setLoading] = useState(false);
    const [formData, setFormData] = useState({
        name: '',
        category: '',
        description: '',
        price: '',
        image: null,
        image_url: '',
        reference: '',
        sale_unit: '',
        datasheet_url: '',
    });
    // Nouvelle fiche technique choisie (envoyée à l'enregistrement).
    const [datasheetFile, setDatasheetFile] = useState(null);
    const [datasheetError, setDatasheetError] = useState('');
    const [preview, setPreview] = useState(null);
    // Infos du fichier choisi (nom, poids) affichées sous le grand aperçu,
    // et erreur de sélection (format/poids) signalée AVANT l'envoi.
    const [fileInfo, setFileInfo] = useState(null);
    const [imageError, setImageError] = useState('');

    // En édition : pré-remplir depuis le produit existant.
    useEffect(() => {
        if (!isEdit) return;
        api.getProducts().then((products) => {
            const product = products.find((p) => String(p.id) === String(id));
            if (product) {
                setFormData({
                    name: product.name || '',
                    category: product.category || '',
                    description: product.description || '',
                    price: product.price ?? '',
                    image: null,
                    image_url: product.image_url || '',
                    reference: product.reference || '',
                    sale_unit: product.sale_unit || '',
                    datasheet_url: product.datasheet_url || '',
                });
                setPreview(product.image_url ? assetUrl(product.image_url) : null);
            }
        }).catch((e) => console.error('Error loading product:', e));
    }, [id, isEdit]);

    // Catégories canoniques de l'équipement de pharmacie (suggestions —
    // la saisie reste libre, les icônes du site s'adaptent par mots-clés).
    const categories = CANONICAL_CATEGORIES.map((c) => c.name);

    const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
    const MAX_MO = 15;

    const handleImageChange = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        // Contrôles immédiats : l'admin voit le problème avant de valider.
        if (!ACCEPTED_TYPES.includes(file.type)) {
            setImageError(`Format non supporté (${file.type || file.name.split('.').pop()}). Utilisez une photo JPG, PNG ou WebP.`);
            e.target.value = '';
            return;
        }
        if (file.size > MAX_MO * 1024 * 1024) {
            setImageError(`Image trop lourde (${(file.size / 1024 / 1024).toFixed(1)} Mo — maximum ${MAX_MO} Mo).`);
            e.target.value = '';
            return;
        }

        setImageError('');
        if (preview && preview.startsWith('blob:')) URL.revokeObjectURL(preview);
        setFormData({ ...formData, image: file });
        setPreview(URL.createObjectURL(file));
        setFileInfo({ name: file.name, sizeMo: (file.size / 1024 / 1024).toFixed(1) });
    };

    const MAX_PDF_MO = 10;
    const handleDatasheetChange = (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        if (file.type !== 'application/pdf') {
            setDatasheetError('La fiche technique doit être un fichier PDF.');
            return;
        }
        if (file.size > MAX_PDF_MO * 1024 * 1024) {
            setDatasheetError(`PDF trop lourd (${(file.size / 1024 / 1024).toFixed(1)} Mo — maximum ${MAX_PDF_MO} Mo).`);
            return;
        }
        setDatasheetError('');
        setDatasheetFile(file);
    };

    const removeDatasheet = () => {
        setDatasheetFile(null);
        setDatasheetError('');
        setFormData({ ...formData, datasheet_url: '' });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);

        try {
            // 1. Upload Image (en édition, l'image existante est conservée si
            // aucune nouvelle n'est choisie)
            let imageUrl = formData.image_url;
            if (formData.image) {
                const imageFormData = new FormData();
                imageFormData.append('image', formData.image);
                const uploadData = await api.uploadImage(imageFormData);
                // Échec d'upload (format non supporté, fichier trop lourd…) :
                // on s'arrête au lieu de créer un produit sans image.
                if (!uploadData.imageUrl) throw new Error(uploadData.error || "L'image n'a pas pu être envoyée. Réessayez avec une photo JPG, PNG ou WebP.");
                imageUrl = uploadData.imageUrl;
            }

            // 2. Fiche technique PDF (facultative)
            let datasheetUrl = formData.datasheet_url;
            if (datasheetFile) {
                const pdfForm = new FormData();
                pdfForm.append('file', datasheetFile);
                const pdfData = await api.uploadDatasheet(pdfForm);
                if (!pdfData.datasheetUrl) throw new Error(pdfData.error || "La fiche technique n'a pas pu être envoyée.");
                datasheetUrl = pdfData.datasheetUrl;
            }

            // 3. Create or Update Product
            const body = {
                name: formData.name,
                category: formData.category,
                description: formData.description,
                price: formData.price === '' ? null : parseFloat(formData.price),
                image_url: imageUrl,
                reference: formData.reference,
                sale_unit: formData.sale_unit,
                datasheet_url: datasheetUrl,
            };
            const res = isEdit
                ? await api.updateProduct(id, body)
                : await api.createProduct(body);

            if (res.ok) {
                navigate('/admin/products');
            } else {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'Enregistrement impossible');
            }
        } catch (error) {
            console.error('Error saving product:', error);
            alert(error.message || 'Erreur lors de l\'enregistrement du produit');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 pb-20 pt-8">
            <div className="max-w-2xl mx-auto px-4">
                <Link to="/admin/products" className="inline-flex items-center gap-2 text-slate-500 hover:text-slate-900 mb-6 transition-colors">
                    <ArrowLeft size={20} /> Retour
                </Link>

                <div className="bg-white p-8 rounded-2xl shadow-xs border border-slate-200">
                    <h1 className="text-2xl font-bold text-slate-900 mb-8">
                        {isEdit ? 'Modifier le produit' : 'Ajouter un nouveau produit'}
                    </h1>

                    <form onSubmit={handleSubmit} className="space-y-6">
                        {/* Image Upload — grand aperçu : l'admin vérifie l'image
                            telle qu'elle apparaîtra AVANT de valider. */}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-2">Image du produit</label>

                            {preview && (
                                <div className="mb-3 animate-scale-in">
                                    <div className="w-full h-64 bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden flex items-center justify-center">
                                        <img src={preview} alt="Aperçu du produit avant validation" className="max-w-full max-h-full object-contain" />
                                    </div>
                                    <div className="flex items-center justify-between gap-3 mt-2 text-sm">
                                        <span className="inline-flex items-center gap-1.5 text-green-700 font-medium">
                                            <CheckCircle2 size={16} />
                                            Aperçu — vérifiez l'image avant d'enregistrer
                                        </span>
                                        {fileInfo && (
                                            <span className="text-slate-400 text-xs truncate max-w-[45%]">
                                                {fileInfo.name} · {fileInfo.sizeMo} Mo
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className={`border-2 border-dashed rounded-2xl text-center hover:border-giphar-green hover:bg-green-50/50 transition-all cursor-pointer relative group ${preview ? 'border-slate-200 p-4' : 'border-slate-200 p-8'}`}>
                                <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    onChange={handleImageChange}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    required={!isEdit && !preview}
                                />
                                {preview ? (
                                    <div className="flex items-center justify-center gap-2 text-slate-500 group-hover:text-giphar-green transition-colors text-sm font-medium">
                                        <RefreshCw size={16} />
                                        Changer l'image
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center text-slate-400 group-hover:text-giphar-green transition-colors">
                                        <Upload size={32} className="mb-2" />
                                        <span className="text-sm font-medium">Cliquez pour ajouter une image</span>
                                        <span className="text-xs mt-1">JPG, PNG ou WebP — 15 Mo max</span>
                                    </div>
                                )}
                            </div>

                            {imageError && (
                                <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-red-600 animate-fade-in">
                                    <AlertCircle size={16} className="shrink-0" />
                                    {imageError}
                                </p>
                            )}
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-2">Nom du produit</label>
                            <input
                                type="text"
                                value={formData.name}
                                onChange={e => setFormData({ ...formData, name: e.target.value })}
                                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all"
                                placeholder="Ex: Tensiomètre Électronique"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-2">Catégorie</label>
                            <div className="relative">
                                <input
                                    list="categories"
                                    value={formData.category}
                                    onChange={e => setFormData({ ...formData, category: e.target.value })}
                                    className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all"
                                    placeholder="Sélectionnez ou écrivez une catégorie"
                                    required
                                />
                                <datalist id="categories">
                                    {categories.map(cat => <option key={cat} value={cat} />)}
                                </datalist>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="reference" className="block text-sm font-medium text-slate-700 mb-2">Référence fabricant</label>
                                <input
                                    id="reference"
                                    type="text"
                                    maxLength={100}
                                    value={formData.reference}
                                    onChange={e => setFormData({ ...formData, reference: e.target.value })}
                                    className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all"
                                    placeholder="Ex: HEM-7155-E"
                                />
                            </div>
                            <div>
                                <label htmlFor="sale_unit" className="block text-sm font-medium text-slate-700 mb-2">Unité de vente</label>
                                <input
                                    id="sale_unit"
                                    list="sale-units"
                                    maxLength={60}
                                    value={formData.sale_unit}
                                    onChange={e => setFormData({ ...formData, sale_unit: e.target.value })}
                                    className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all"
                                    placeholder="Ex: Boîte de 100"
                                />
                                <datalist id="sale-units">
                                    {['Pièce', 'Lot', 'Boîte', 'Boîte de 50', 'Boîte de 100', 'Carton', 'Paquet', 'Rouleau', 'Flacon'].map(u => <option key={u} value={u} />)}
                                </datalist>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-2">
                                Prix (FCFA) — laisser vide pour « Sur devis »
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="1"
                                value={formData.price}
                                onChange={e => setFormData({ ...formData, price: e.target.value })}
                                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all"
                                placeholder="Ex: 45000"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-2">Description</label>
                            <textarea
                                rows="4"
                                value={formData.description}
                                onChange={e => setFormData({ ...formData, description: e.target.value })}
                                className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all resize-none"
                                placeholder="Description détaillée du produit..."
                            ></textarea>
                        </div>

                        {/* Fiche technique PDF : téléchargeable par le client sur la fiche produit. */}
                        <div>
                            <span className="block text-sm font-medium text-slate-700 mb-2">Fiche technique (PDF, facultatif)</span>
                            {(datasheetFile || formData.datasheet_url) ? (
                                <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200">
                                    <FileText size={20} className="text-giphar-green shrink-0" />
                                    {datasheetFile ? (
                                        <span className="flex-1 min-w-0 text-sm text-slate-700 truncate">
                                            {datasheetFile.name} <span className="text-slate-400">· {datasheetFile.size < 1024 * 1024 ? `${Math.max(1, Math.round(datasheetFile.size / 1024))} Ko` : `${(datasheetFile.size / 1024 / 1024).toFixed(1)} Mo`} — envoyé à l'enregistrement</span>
                                        </span>
                                    ) : (
                                        <a href={assetUrl(formData.datasheet_url)} target="_blank" rel="noreferrer" className="flex-1 min-w-0 text-sm font-medium text-giphar-green hover:underline truncate">
                                            Voir la fiche actuelle
                                        </a>
                                    )}
                                    <label className="text-sm font-medium text-slate-500 hover:text-giphar-green cursor-pointer whitespace-nowrap">
                                        Remplacer
                                        <input type="file" accept="application/pdf" onChange={handleDatasheetChange} className="sr-only" />
                                    </label>
                                    <button type="button" onClick={removeDatasheet} aria-label="Retirer la fiche technique" className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer">
                                        <X size={16} />
                                    </button>
                                </div>
                            ) : (
                                <label className="flex items-center justify-center gap-2 px-4 py-4 rounded-xl border-2 border-dashed border-slate-200 text-sm font-medium text-slate-400 hover:border-giphar-green hover:text-giphar-green hover:bg-green-50/50 transition-all cursor-pointer">
                                    <FileText size={18} />
                                    Ajouter une fiche technique PDF — 10 Mo max
                                    <input type="file" accept="application/pdf" onChange={handleDatasheetChange} className="sr-only" />
                                </label>
                            )}
                            {datasheetError && (
                                <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-red-600 animate-fade-in">
                                    <AlertCircle size={16} className="shrink-0" />
                                    {datasheetError}
                                </p>
                            )}
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-giphar-green hover:bg-giphar-green-dark text-white py-4 rounded-xl font-bold text-lg shadow-lg shadow-green-200 flex items-center justify-center gap-2 transition-all disabled:opacity-70 disabled:cursor-not-allowed"
                        >
                            {loading ? (
                                <>
                                    <Loader className="animate-spin" /> Enregistrement...
                                </>
                            ) : (
                                "Enregistrer le produit"
                            )}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}
