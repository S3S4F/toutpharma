import React, { useState } from 'react';
import { Phone, MapPin, Send, MessageCircle } from 'lucide-react';
import { useShopInfo } from '../hooks/useShopInfo';

const fieldClass = 'w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-giphar-green focus:border-giphar-green outline-hidden transition-all';

// Coordonnées réelles (Admin → Paramètres) et formulaire qui ouvre WhatsApp
// avec le message pré-rempli : le site n'envoie pas d'e-mails.
export default function Contact() {
    const { phoneLabel, telUrl, address, whatsappUrl } = useShopInfo();
    const [form, setForm] = useState({ name: '', phone: '', message: '' });
    const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

    const handleSubmit = (e) => {
        e.preventDefault();
        let text = `Bonjour ToutPharma,\n\n${form.message.trim()}\n\n`;
        text += `— ${form.name.trim() || 'Client'}`;
        if (form.phone.trim()) text += ` (${form.phone.trim()})`;
        window.open(whatsappUrl(text), '_blank', 'noopener');
    };

    return (
        <div className="py-12 bg-slate-50 min-h-screen">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

                <div className="grid lg:grid-cols-2 gap-12">
                    {/* Coordonnées */}
                    <div>
                        <h1 className="text-4xl font-bold text-slate-900 mb-6">Contactez-nous</h1>
                        <p className="text-slate-600 text-lg mb-12">
                            Une question sur un produit, un devis ou une commande ? Appelez-nous ou
                            écrivez-nous sur WhatsApp : nous répondons rapidement.
                        </p>

                        <div className="space-y-6">
                            <a href={telUrl} className="bg-white p-6 rounded-2xl shadow-xs flex items-start gap-4 hover:shadow-md transition-shadow">
                                <div className="p-3 bg-green-100 text-giphar-green rounded-xl">
                                    <Phone size={24} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-900 mb-1">Téléphone</h3>
                                    <p className="text-slate-500 mb-2">Appel direct</p>
                                    <p className="font-semibold text-giphar-green text-lg">{phoneLabel}</p>
                                </div>
                            </a>

                            <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="bg-white p-6 rounded-2xl shadow-xs flex items-start gap-4 hover:shadow-md transition-shadow">
                                <div className="p-3 bg-green-100 text-giphar-green rounded-xl">
                                    <MessageCircle size={24} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-900 mb-1">WhatsApp</h3>
                                    <p className="text-slate-500 mb-2">Devis, disponibilités, suivi de commande</p>
                                    <p className="font-semibold text-giphar-green text-lg">Écrire sur WhatsApp</p>
                                </div>
                            </a>

                            <div className="bg-white p-6 rounded-2xl shadow-xs flex items-start gap-4">
                                <div className="p-3 bg-green-100 text-giphar-green rounded-xl">
                                    <MapPin size={24} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-900 mb-1">Adresse</h3>
                                    <p className="text-slate-500 whitespace-pre-line">
                                        {address || 'Dakar, Sénégal'}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Formulaire → WhatsApp */}
                    <div className="bg-white rounded-3xl p-8 shadow-xl">
                        <h2 className="text-2xl font-bold text-slate-900 mb-2">Envoyez-nous un message</h2>
                        <p className="text-sm text-slate-500 mb-6">Votre message s'ouvre dans WhatsApp, prêt à être envoyé.</p>
                        <form onSubmit={handleSubmit} className="space-y-6">
                            <div className="grid md:grid-cols-2 gap-6">
                                <div>
                                    <label htmlFor="contact-name" className="block text-sm font-medium text-slate-700 mb-2">Nom ou établissement</label>
                                    <input id="contact-name" type="text" value={form.name} onChange={set('name')} maxLength={120} className={fieldClass} placeholder="Clinique, pharmacie…" />
                                </div>
                                <div>
                                    <label htmlFor="contact-phone" className="block text-sm font-medium text-slate-700 mb-2">Téléphone</label>
                                    <input id="contact-phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={30} className={fieldClass} placeholder="77 123 45 67" />
                                </div>
                            </div>

                            <div>
                                <label htmlFor="contact-message" className="block text-sm font-medium text-slate-700 mb-2">Message</label>
                                <textarea
                                    id="contact-message"
                                    rows="5"
                                    required
                                    maxLength={2000}
                                    value={form.message}
                                    onChange={set('message')}
                                    className={`${fieldClass} resize-none`}
                                    placeholder="Comment pouvons-nous vous aider ?"
                                ></textarea>
                            </div>

                            <button
                                type="submit"
                                disabled={!form.message.trim()}
                                className="w-full bg-giphar-orange hover:bg-giphar-orange-hover disabled:opacity-50 disabled:cursor-not-allowed text-white py-4 rounded-xl font-bold shadow-lg shadow-orange-200 flex items-center justify-center gap-2 transition-all hover:scale-[1.01] cursor-pointer"
                            >
                                Envoyer sur WhatsApp <Send size={18} />
                            </button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    );
}
