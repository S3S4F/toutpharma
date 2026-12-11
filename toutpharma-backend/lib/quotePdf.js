// Génération du devis chiffré (« devis retour ») côté serveur avec pdfkit.
// Le PDF est écrit dans uploads/quotes/ sous un nom imprévisible (jeton
// aléatoire) : le lien peut être envoyé au client sur WhatsApp sans que les
// devis des autres clients soient devinables.
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

// toLocaleString('fr-FR') insère une espace fine insécable (U+202F) que les
// polices standard de pdfkit ne savent pas encoder.
const money = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ');
const FCFA = (n) => `${money(n)} FCFA`;
const frDate = (d) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });

const GREEN = '#004b38';

/**
 * Calcule les montants d'un devis. Toujours fait côté serveur : les totaux
 * envoyés par le navigateur ne sont jamais utilisés.
 * Montants en FCFA entiers (pas de centimes).
 */
const computeQuoteTotals = ({ items, deliveryFee, vatRate }) => {
    const lines = items.map((it) => ({ ...it, amount: Math.round(it.unit_price * it.quantity) }));
    const subtotal = lines.reduce((s, l) => s + l.amount, 0);
    const delivery = Math.round(deliveryFee || 0);
    const totalHt = subtotal + delivery;
    const totalVat = vatRate > 0 ? Math.round((totalHt * vatRate) / 100) : 0;
    return { lines, subtotal, delivery, totalHt, totalVat, totalTtc: totalHt + totalVat };
};

/**
 * Génère le PDF du devis.
 * @returns {Promise<void>} résolue quand le fichier est entièrement écrit
 */
const generateQuotePdf = ({
    filePath, quoteNumber, orderNumber, issuedAt, validDays,
    clientName, phone, shopAddress, pharmacyPhone,
    items, deliveryFee, vatRate,
}) => new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const { lines, subtotal, delivery, totalHt, totalVat, totalTtc } = computeQuoteTotals({ items, deliveryFee, vatRate });
    const validUntil = new Date(issuedAt.getTime() + validDays * 86_400_000);

    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Devis ${quoteNumber}`, Author: 'ToutPharma' } });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    const pageW = doc.page.width;
    const margin = 50;
    const contentW = pageW - margin * 2;
    const hr = (color = '#c8c8c8') => {
        doc.moveTo(margin, doc.y).lineTo(pageW - margin, doc.y).strokeColor(color).lineWidth(0.7).stroke();
        doc.moveDown(0.5);
    };

    // En-tête : émetteur à gauche, titre + références à droite
    doc.font('Helvetica-Bold').fontSize(16).fillColor(GREEN).text('ToutPharma', margin, 50);
    doc.font('Helvetica').fontSize(8.5).fillColor('#505050')
        .text('Équipements pharmaceutiques et médicaux', margin, 70)
        .text(shopAddress || 'Dakar, Sénégal', margin, 82, { width: 250 })
        .text(`Tél / WhatsApp : ${pharmacyPhone}`, margin, doc.y + 1);
    const headerBottom = doc.y;

    doc.font('Helvetica-Bold').fontSize(20).fillColor('#1e1e1e').text('DEVIS', margin, 48, { width: contentW, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor('#505050')
        .text(`N° ${quoteNumber}`, margin, 74, { width: contentW, align: 'right' })
        .text(`Date : ${frDate(issuedAt)}`, margin, 86, { width: contentW, align: 'right' })
        .text(`Valable jusqu'au ${frDate(validUntil)} (${validDays} j)`, margin, 98, { width: contentW, align: 'right' })
        .text(`Réf. demande : ${orderNumber}`, margin, 110, { width: contentW, align: 'right' });

    doc.y = Math.max(headerBottom, 124) + 14;
    hr();

    // Client
    const clientTop = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#1e1e1e').text('Client', margin, clientTop);
    doc.font('Helvetica').fillColor('#3c3c3c')
        .text(clientName || 'Non renseigné', margin, clientTop + 14)
        .text(`Tél : ${phone}`, margin, clientTop + 27);
    doc.y = clientTop + 46;
    hr();

    // Tableau
    const cols = { name: margin, qty: margin + 285, unit: margin + 330, amount: margin + 415 };
    const widths = { name: 275, qty: 40, unit: 80, amount: contentW - 415 };
    const tableHeader = () => {
        const y = doc.y;
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#1e1e1e')
            .text('Désignation', cols.name, y, { width: widths.name })
            .text('Qté', cols.qty, y, { width: widths.qty, align: 'right' })
            .text('P.U. (FCFA)', cols.unit, y, { width: widths.unit, align: 'right' })
            .text('Montant (FCFA)', cols.amount, y, { width: widths.amount, align: 'right' });
        doc.y = y + 12;
        hr();
    };
    tableHeader();

    lines.forEach((line) => {
        const label = line.category ? `${line.name}\n${line.category}` : line.name;
        const h = Math.max(doc.heightOfString(label, { width: widths.name }), 10);
        if (doc.y + h > doc.page.height - 200) { doc.addPage(); tableHeader(); }
        const y = doc.y;
        doc.font('Helvetica').fontSize(8.5).fillColor('#282828').text(line.name, cols.name, y, { width: widths.name });
        if (line.category) doc.fontSize(7).fillColor('#8a8a8a').text(line.category, cols.name, doc.y, { width: widths.name });
        doc.fontSize(8.5).fillColor('#282828')
            .text(String(line.quantity), cols.qty, y, { width: widths.qty, align: 'right' })
            .text(money(line.unit_price), cols.unit, y, { width: widths.unit, align: 'right' });
        doc.font('Helvetica-Bold').text(money(line.amount), cols.amount, y, { width: widths.amount, align: 'right' });
        doc.y = y + h + 6;
        doc.moveTo(margin, doc.y - 3).lineTo(pageW - margin, doc.y - 3).strokeColor('#e6e6e6').lineWidth(0.5).stroke();
    });

    // Totaux, alignés à droite
    doc.moveDown(0.8);
    const labelX = margin + 260;
    const labelW = 155;
    const row = (label, value, { bold = false, size = 9, color = '#3c3c3c' } = {}) => {
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color)
            .text(label, labelX, y, { width: labelW })
            .text(value, cols.amount - 20, y, { width: widths.amount + 20, align: 'right' });
        doc.y = y + size + 6;
    };
    row('Sous-total articles', FCFA(subtotal));
    if (delivery > 0) row('Frais de livraison', FCFA(delivery));
    if (vatRate > 0) {
        row('Total HT', FCFA(totalHt), { bold: true });
        row(`TVA ${String(vatRate).replace('.', ',')} %`, FCFA(totalVat));
        doc.moveTo(labelX, doc.y).lineTo(pageW - margin, doc.y).strokeColor(GREEN).lineWidth(1).stroke();
        doc.y += 5;
        row('Total TTC', FCFA(totalTtc), { bold: true, size: 12, color: GREEN });
    } else {
        doc.moveTo(labelX, doc.y).lineTo(pageW - margin, doc.y).strokeColor(GREEN).lineWidth(1).stroke();
        doc.y += 5;
        row('Total', FCFA(totalTtc), { bold: true, size: 12, color: GREEN });
    }

    // Bon pour accord
    if (doc.y > doc.page.height - 170) doc.addPage();
    doc.moveDown(1.5);
    const agreeTop = doc.y;
    doc.roundedRect(margin, agreeTop, 230, 80, 6).strokeColor('#c8c8c8').lineWidth(0.7).stroke();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1e1e1e')
        .text('Bon pour accord', margin + 10, agreeTop + 10);
    doc.font('Helvetica').fontSize(7.5).fillColor('#787878')
        .text('Date, nom et signature du client', margin + 10, agreeTop + 23);
    doc.font('Helvetica').fontSize(8).fillColor('#505050')
        .text(
            'Pour valider ce devis, répondez simplement « OK » sur WhatsApp ou renvoyez-le signé. '
            + 'Les prix sont garantis jusqu\'à la date de validité indiquée.',
            margin + 250, agreeTop + 8, { width: contentW - 250 },
        );
    doc.y = agreeTop + 96;

    // Pied de page
    doc.x = margin;
    hr();
    doc.font('Helvetica-Oblique').fontSize(7.5).fillColor('#787878')
        .text(`ToutPharma — ${shopAddress || 'Dakar, Sénégal'} — ${pharmacyPhone}`, margin, doc.y, { width: contentW, align: 'center' });

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
});

module.exports = { generateQuotePdf, computeQuoteTotals };
