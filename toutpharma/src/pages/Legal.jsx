import React from 'react';
import { Link } from 'react-router-dom';
import { useShopInfo } from '../hooks/useShopInfo';

// Informations légales de l'entreprise. Une ligne vide n'est pas affichée :
// compléter ici dès que les informations sont connues.
const COMPANY = {
    legalName: '',      // raison sociale, ex. « ToutPharma SARL »
    ninea: '',          // NINEA
    rccm: '',           // RCCM
    director: '',       // directeur ou responsable de la publication
    host: '',           // hébergeur du site (nom, adresse)
};

const UPDATED = '20 décembre 2026';

function LegalLayout({ title, children }) {
    return (
        <div className="bg-slate-50 py-12 min-h-screen">
            <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 bg-white rounded-3xl shadow-xs p-6 sm:p-10
                [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-8 [&_h2]:mb-3
                [&_p]:text-slate-600 [&_p]:leading-relaxed [&_p]:mb-3
                [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ul]:text-slate-600 [&_ul]:mb-3">
                <h1 className="text-3xl font-extrabold text-slate-900 mb-1">{title}</h1>
                <p className="text-sm text-slate-400">Dernière mise à jour : {UPDATED}</p>
                {children}
            </article>
        </div>
    );
}

function ContactLine() {
    const { phoneLabel, telUrl, address } = useShopInfo();
    return (
        <p>
            ToutPharma — {address ? address.replace(/\n/g, ', ') : 'Dakar, Sénégal'} — téléphone et WhatsApp :{' '}
            <a href={telUrl} className="text-giphar-green font-semibold hover:underline">{phoneLabel}</a>
            {' '}(ou la page <Link to="/contact" className="text-giphar-green font-semibold hover:underline">Contact</Link>).
        </p>
    );
}

export function Privacy() {
    return (
        <LegalLayout title="Politique de confidentialité">
            <p>
                Cette page explique quelles informations ToutPharma collecte sur ce site, pourquoi,
                et comment exercer vos droits, conformément à la loi sénégalaise n° 2008-12 du
                25 janvier 2008 sur la protection des données à caractère personnel.
            </p>

            <h2>Responsable du traitement</h2>
            <ContactLine />

            <h2>Informations collectées</h2>
            <ul>
                <li><strong>Demande de devis / commande</strong> : nom (facultatif), numéro de téléphone, produits et quantités demandés.</li>
                <li><strong>Rendez-vous</strong> : nom, numéro de téléphone, service choisi, date et heure.</li>
                <li><strong>Ordonnance</strong> : photo de l'ordonnance, nom et numéro de téléphone. Une ordonnance contient des
                    données de santé : elle n'est jamais publique et n'est consultable que par l'équipe ToutPharma connectée.</li>
            </ul>
            <p>
                Le site n'utilise ni publicité, ni outil de mesure d'audience, ni cookie de suivi.
                Pour le bouton « Recommander », vos dernières commandes et vos coordonnées sont gardées
                <strong> uniquement dans votre navigateur</strong> (stockage local) : elles ne sont pas envoyées
                ailleurs et disparaissent si vous effacez les données de votre navigateur.
            </p>

            <h2>Utilisation</h2>
            <p>
                Ces informations servent uniquement à traiter votre demande : établir et envoyer un devis,
                préparer et livrer une commande, confirmer un rendez-vous ou préparer une ordonnance.
                Elles ne sont ni vendues ni utilisées à des fins publicitaires.
            </p>

            <h2>Destinataires</h2>
            <ul>
                <li>L'équipe de ToutPharma.</li>
                <li>WhatsApp (Meta), lorsque vous choisissez de nous envoyer votre commande ou un message par WhatsApp,
                    ou lorsque la pharmacie est prévenue d'une nouvelle commande.</li>
                <li>L'hébergeur du site, qui stocke techniquement les données.</li>
            </ul>

            <h2>Conservation et sécurité</h2>
            <p>
                Les données sont conservées le temps nécessaire au suivi de votre demande et au respect de
                nos obligations légales. Le site est accessible uniquement en connexion chiffrée (HTTPS),
                l'espace d'administration est protégé par mot de passe, et des sauvegardes régulières
                protègent contre la perte de données.
            </p>

            <h2>Vos droits</h2>
            <p>
                Vous pouvez demander l'accès à vos données, leur rectification ou leur suppression, et vous
                opposer à leur traitement, en nous contactant :
            </p>
            <ContactLine />
            <p>
                Vous pouvez aussi saisir la Commission de Protection des Données Personnelles (CDP) du Sénégal.
            </p>
        </LegalLayout>
    );
}

export function LegalNotice() {
    const { phoneLabel, address } = useShopInfo();
    const rows = [
        ['Éditeur', COMPANY.legalName || 'ToutPharma'],
        ['Adresse', address ? address.replace(/\n/g, ', ') : 'Dakar, Sénégal'],
        ['Téléphone', phoneLabel],
        ['NINEA', COMPANY.ninea],
        ['RCCM', COMPANY.rccm],
        ['Responsable de la publication', COMPANY.director],
        ['Hébergement', COMPANY.host],
    ].filter(([, v]) => v);

    return (
        <LegalLayout title="Mentions légales">
            <h2>Éditeur du site</h2>
            <dl className="divide-y divide-slate-100 border-y border-slate-100 mb-3">
                {rows.map(([label, value]) => (
                    <div key={label} className="flex flex-col sm:flex-row sm:justify-between gap-1 py-3 text-sm">
                        <dt className="text-slate-500">{label}</dt>
                        <dd className="font-semibold text-slate-800 sm:text-right">{value}</dd>
                    </div>
                ))}
            </dl>

            <h2>Activité</h2>
            <p>
                ToutPharma propose du matériel médical et pharmaceutique aux professionnels et aux
                particuliers. Les prix ne sont pas affichés : chaque demande fait l'objet d'un devis.
                Une demande envoyée depuis le site n'engage ni le client ni ToutPharma tant que le devis
                n'a pas été accepté.
            </p>

            <h2>Propriété intellectuelle</h2>
            <p>
                Les textes, logos et éléments graphiques du site appartiennent à ToutPharma, sauf mention
                contraire. Les marques et photos de produits appartiennent à leurs fabricants respectifs.
            </p>

            <h2>Données personnelles</h2>
            <p>
                Voir la <Link to="/confidentialite" className="text-giphar-green font-semibold hover:underline">politique de confidentialité</Link>.
            </p>
        </LegalLayout>
    );
}
