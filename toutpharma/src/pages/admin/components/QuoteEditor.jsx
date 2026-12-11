import React, { useEffect, useMemo, useState } from 'react';
import { X, Plus, Trash2, FileText, FileDown, MessageCircle, Loader, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '../../../lib/api';

const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`;
const toNumber = (v) => Number(String(v).replace(/\s/g, '').replace(',', '.'));

// Mêmes règles d'arrondi que le serveur (FCFA entiers). L'aperçu sert au
// confort de saisie : les montants du PDF sont toujours recalculés côté serveur.
const computeTotals = (items, deliveryFee, vatRate) => {
    const subtotal = items.reduce((s, it) => s + Math.round((toNumber(it.unit_price) || 0) * (toNumber(it.quantity) || 0)), 0);
    const delivery = Math.round(toNumber(deliveryFee) || 0);
    const totalHt = subtotal + delivery;
    const totalVat = vatRate > 0 ? Math.round((totalHt * vatRate) / 100) : 0;
    return { subtotal, delivery, totalHt, totalVat, totalTtc: totalHt + totalVat };
};

const inputClass = 'w-full px-3 py-2 rounded-lg border focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden text-sm';
const fieldClass = `${inputClass} bg-white border-slate-200`;

/**
 * Éditeur du « devis retour » d'une commande : lignes et prix, frais de
 * livraison, validité, puis génération du PDF et envoi au client sur WhatsApp.
 */
export default function QuoteEditor({ order, onClose, onSaved, onSent }) {
    const [loading, setLoading] = useState(true);
    const [items, setItems] = useState([]);
    const [deliveryFee, setDeliveryFee] = useState('0');
    const [validDays, setValidDays] = useState('15');
    const [vatRate, setVatRate] = useState(0);
    const [saved, setSaved] = useState(null); // devis enregistré (pdf_url, whatsapp_url…)
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        api.getQuote(order.id)
            .then((q) => {
                // Prix inconnu → champ vide (plus visible qu'un « 0 »).
                setItems(q.items.map((it) => ({ ...it, quantity: String(it.quantity), unit_price: it.unit_price ? String(it.unit_price) : '' })));
                setDeliveryFee(String(q.delivery_fee || 0));
                setValidDays(String(q.valid_days || 15));
                // Une régénération applique le taux actuel des paramètres.
                setVatRate(Number(q.current_vat_rate) || 0);
                if (!q.draft) setSaved(q);
            })
            .catch(() => setError('Impossible de charger le devis.'))
            .finally(() => setLoading(false));
    }, [order.id]);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const totals = useMemo(() => computeTotals(items, deliveryFee, vatRate), [items, deliveryFee, vatRate]);
    const missingPrices = items.filter((it) => !(toNumber(it.unit_price) > 0)).length;

    const edit = (fn) => { fn(); setDirty(true); };
    const updateItem = (index, field, value) => edit(() =>
        setItems((prev) => prev.map((it, i) => (i === index ? { ...it, [field]: value } : it))));
    const removeItem = (index) => edit(() => setItems((prev) => prev.filter((_, i) => i !== index)));
    const addItem = () => edit(() => setItems((prev) => [...prev, { name: '', category: '', quantity: '1', unit_price: '' }]));

    const handleGenerate = async () => {
        setError('');
        setSaving(true);
        try {
            const res = await api.saveQuote(order.id, {
                items: items.map((it) => ({
                    name: it.name,
                    category: it.category,
                    quantity: toNumber(it.quantity),
                    unit_price: toNumber(it.unit_price),
                })),
                delivery_fee: toNumber(deliveryFee) || 0,
                valid_days: toNumber(validDays),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                setError(data.error || 'Erreur lors de la génération du devis.');
                return;
            }
            setSaved(data.data);
            setDirty(false);
            onSaved?.(data.data);
        } catch {
            setError('Erreur de connexion au serveur.');
        } finally {
            setSaving(false);
        }
    };

    const handleSend = () => {
        // Ouverture synchrone (dans le clic) pour ne pas être bloquée comme popup.
        window.open(saved.whatsapp_url, '_blank', 'noopener');
        onSent?.(saved);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-2 sm:p-6 overflow-y-auto" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="quote-title"
                className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl animate-scale-in my-4"
                onClick={(e) => e.stopPropagation()}
            >
                {/* En-tête */}
                <div className="flex items-start justify-between gap-4 p-5 sm:p-6 border-b border-slate-100">
                    <div>
                        <h2 id="quote-title" className="text-xl font-bold text-slate-900 flex items-center gap-2">
                            <FileText size={22} className="text-giphar-green" />
                            Devis {order.order_number.replace(/^CMD-/, 'DEV-')}
                        </h2>
                        <p className="text-sm text-slate-500 mt-1">
                            {order.client_name || 'Client non renseigné'} · {order.phone} · demande {order.order_number}
                        </p>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Fermer">
                        <X size={20} />
                    </button>
                </div>

                {loading ? (
                    <div className="p-12 flex justify-center text-slate-400"><Loader className="animate-spin" /></div>
                ) : (
                    <div className="p-5 sm:p-6 space-y-6">
                        {/* Lignes */}
                        <div>
                            <div className="hidden sm:grid grid-cols-[1fr_80px_130px_120px_36px] gap-2 px-1 pb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                                <span>Désignation</span>
                                <span className="text-right">Qté</span>
                                <span className="text-right">P.U. (FCFA)</span>
                                <span className="text-right">Montant</span>
                                <span />
                            </div>
                            <div className="space-y-2">
                                {items.map((it, i) => {
                                    const amount = Math.round((toNumber(it.unit_price) || 0) * (toNumber(it.quantity) || 0));
                                    const noPrice = !(toNumber(it.unit_price) > 0);
                                    return (
                                        <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_80px_130px_120px_36px] gap-2 items-center bg-slate-50 sm:bg-transparent p-2 sm:p-0 rounded-lg">
                                            <input
                                                aria-label={`Désignation ligne ${i + 1}`}
                                                value={it.name}
                                                onChange={(e) => updateItem(i, 'name', e.target.value)}
                                                placeholder="Désignation"
                                                className={`${fieldClass} col-span-2 sm:col-span-1`}
                                            />
                                            <input
                                                aria-label={`Quantité ligne ${i + 1}`}
                                                inputMode="numeric"
                                                value={it.quantity}
                                                onChange={(e) => updateItem(i, 'quantity', e.target.value)}
                                                className={`${fieldClass} text-right`}
                                            />
                                            <input
                                                aria-label={`Prix unitaire ligne ${i + 1}`}
                                                inputMode="numeric"
                                                value={it.unit_price}
                                                onChange={(e) => updateItem(i, 'unit_price', e.target.value)}
                                                placeholder="Prix"
                                                className={`${inputClass} text-right ${noPrice ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}
                                            />
                                            <div className="text-right text-sm font-semibold text-slate-800 tabular-nums">
                                                {amount.toLocaleString('fr-FR')}
                                            </div>
                                            <button
                                                onClick={() => removeItem(i)}
                                                disabled={items.length === 1}
                                                className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg disabled:opacity-30 disabled:hover:bg-transparent justify-self-end"
                                                aria-label={`Supprimer la ligne ${i + 1}`}
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                            <button onClick={addItem} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-giphar-green hover:text-giphar-green-dark">
                                <Plus size={16} /> Ajouter une ligne
                            </button>
                        </div>

                        {/* Paramètres + totaux */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="grid grid-cols-2 gap-3 content-start">
                                <label className="text-sm">
                                    <span className="block font-medium text-slate-700 mb-1">Frais de livraison (FCFA)</span>
                                    <input inputMode="numeric" value={deliveryFee} onChange={(e) => edit(() => setDeliveryFee(e.target.value))} className={`${fieldClass} text-right`} />
                                </label>
                                <label className="text-sm">
                                    <span className="block font-medium text-slate-700 mb-1">Validité (jours)</span>
                                    <input inputMode="numeric" value={validDays} onChange={(e) => edit(() => setValidDays(e.target.value))} className={`${fieldClass} text-right`} />
                                </label>
                                <p className="col-span-2 text-xs text-slate-400">
                                    {vatRate > 0
                                        ? `TVA ${String(vatRate).replace('.', ',')} % appliquée (modifiable dans Paramètres).`
                                        : 'TVA désactivée (activable dans Paramètres).'}
                                </p>
                            </div>
                            <div className="bg-slate-50 rounded-xl p-4 text-sm space-y-1.5 tabular-nums">
                                <div className="flex justify-between text-slate-600"><span>Sous-total articles</span><span>{fcfa(totals.subtotal)}</span></div>
                                {totals.delivery > 0 && (
                                    <div className="flex justify-between text-slate-600"><span>Frais de livraison</span><span>{fcfa(totals.delivery)}</span></div>
                                )}
                                {vatRate > 0 && (
                                    <>
                                        <div className="flex justify-between font-semibold text-slate-800"><span>Total HT</span><span>{fcfa(totals.totalHt)}</span></div>
                                        <div className="flex justify-between text-slate-600"><span>TVA {String(vatRate).replace('.', ',')} %</span><span>{fcfa(totals.totalVat)}</span></div>
                                    </>
                                )}
                                <div className="flex justify-between pt-2 mt-1 border-t border-slate-200 text-base font-bold text-giphar-green">
                                    <span>{vatRate > 0 ? 'Total TTC' : 'Total'}</span><span>{fcfa(totals.totalTtc)}</span>
                                </div>
                            </div>
                        </div>

                        {missingPrices > 0 && (
                            <p className="flex items-center gap-2 text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
                                <AlertCircle size={16} />
                                {missingPrices} ligne{missingPrices > 1 ? 's' : ''} sans prix : vérifiez avant d'envoyer le devis.
                            </p>
                        )}
                        {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

                        {/* Actions */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-slate-100">
                            <button
                                onClick={handleGenerate}
                                disabled={saving}
                                className="inline-flex items-center justify-center gap-2 bg-giphar-green hover:bg-giphar-green-dark disabled:opacity-60 text-white px-5 py-2.5 rounded-xl font-semibold text-sm transition-colors"
                            >
                                {saving ? <Loader size={16} className="animate-spin" /> : <FileText size={16} />}
                                {saving ? 'Génération...' : saved ? 'Mettre à jour le devis PDF' : 'Générer le devis PDF'}
                            </button>

                            {saved && !dirty && (
                                <>
                                    <a
                                        href={saved.pdf_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center justify-center gap-2 border border-slate-200 hover:bg-slate-50 text-slate-700 px-4 py-2.5 rounded-xl font-semibold text-sm"
                                    >
                                        <FileDown size={16} /> Voir le PDF
                                    </a>
                                    <button
                                        onClick={handleSend}
                                        className="inline-flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 text-white px-4 py-2.5 rounded-xl font-semibold text-sm"
                                    >
                                        <MessageCircle size={16} /> Envoyer au client sur WhatsApp
                                    </button>
                                    <span className="sm:ml-auto inline-flex items-center gap-1.5 text-xs text-slate-500">
                                        <CheckCircle2 size={14} className="text-green-500" />
                                        {fcfa(saved.total_ttc)} · valable {saved.valid_days} j
                                    </span>
                                </>
                            )}
                            {saved && dirty && (
                                <span className="text-xs text-amber-700">Modifications non enregistrées : régénérez le PDF avant de l'envoyer.</span>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
