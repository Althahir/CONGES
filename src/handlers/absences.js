const { avecRetry } = require('./utils-db');

module.exports = function registerAbsencesHandlers(ctx, safeHandle) {

    // Débit des soldes pour une absence validée (logique partagée avec updateSoldesAfterAbsence)
    // `db` : client ou transaction en cours (validerAbsence passe sa transaction).
    async function debiterSoldes(salarieId, annee, type, dureeJours, dureeHeures, absenceId, db = ctx.db) {
        if (type === 'MALADIE') return;

        const soldesResult = await db.execute({
            sql: 'SELECT * FROM soldes WHERE salarie_id = ? AND annee = ?',
            args: [salarieId, annee]
        });
        let soldes = soldesResult.rows[0];
        if (!soldes) {
            // Ex. demande pour janvier validée en décembre : la ligne de l'année suivante n'est
            // créée qu'au 1er traitement CP mensuel. On la crée à zéro (comme traitements.js).
            await db.execute({
                sql: 'INSERT INTO soldes (salarie_id, annee, cp_n, cp_n1, rtt, recup_heures) VALUES (?, ?, 0, 0, 0, 0)',
                args: [salarieId, annee]
            });
            soldes = { cp_n1: 0, cp_n: 0, rtt: 0, recup_heures: 0 };
        }

        let cp_n1 = soldes.cp_n1;
        let cp_n = soldes.cp_n;
        let rtt = soldes.rtt;
        let recup_heures = soldes.recup_heures;
        let debiteN1 = 0;
        let debiteN = 0;

        if (type === 'CP' || type === 'CP_N' || type === 'CP_N1') {
            let reste = dureeJours || 0;
            if (cp_n1 > 0) {
                const deduc = Math.min(cp_n1, reste);
                cp_n1 -= deduc;
                reste -= deduc;
                debiteN1 = deduc;
            }
            if (reste > 0) {
                cp_n -= reste;
                debiteN = reste;
            }
        } else if (type === 'RTT') {
            rtt -= (dureeJours || 0);
        } else if (type === 'RECUP') {
            if (dureeHeures && dureeHeures > 0) recup_heures -= dureeHeures;
            else if (dureeJours && dureeJours > 0) recup_heures -= dureeJours * 7;
        }

        await db.execute({
            sql: `UPDATE soldes SET cp_n1 = ?, cp_n = ?, rtt = ?, recup_heures = ?, derniere_maj = CURRENT_TIMESTAMP WHERE salarie_id = ? AND annee = ?`,
            args: [cp_n1, cp_n, rtt, recup_heures, salarieId, annee]
        });

        if (absenceId && (type === 'CP' || type === 'CP_N' || type === 'CP_N1')) {
            await db.execute({
                sql: 'UPDATE absences SET debite_cp_n1 = ?, debite_cp_n = ? WHERE id = ?',
                args: [debiteN1, debiteN, absenceId]
            });
        }
    }

    function formatDate(d) {
        const [y, m, j] = d.split('-');
        return `${j}/${m}`;
    }

    const LABELS_TYPE = { CP_N: 'CP', CP_N1: 'CP', CP: 'CP', RTT: 'RTT', RECUP: 'Récup', MALADIE: 'Maladie' };

    // Affiche les absences validées ET en attente (pas les refusées)
    safeHandle('getAbsences', async (event, salarieId) => {
        const result = await ctx.db.execute({
            sql: "SELECT * FROM absences WHERE salarie_id = ? AND statut IN ('valide', 'en_attente') ORDER BY date_debut DESC",
            args: [salarieId]
        });
        return result.rows;
    });

    // annee (optionnel) : ne renvoie que les absences qui touchent cette année. Le calendrier
    // global la rappelle à chaque polling (30 s) : sans filtre, le coût (rows read Turso)
    // grossirait indéfiniment avec l'historique. Sans annee : tout l'historique (rétro-compat).
    safeHandle('getAllAbsences', async (event, annee) => {
        let sql = "SELECT a.*, s.nom, s.prenom FROM absences a JOIN salaries s ON a.salarie_id = s.id WHERE a.statut IN ('valide', 'en_attente')";
        const args = [];
        if (Number.isInteger(annee)) {
            sql += ' AND a.date_fin >= ? AND a.date_debut <= ?';
            args.push(`${annee}-01-01`, `${annee}-12-31`);
        }
        const result = await ctx.db.execute({ sql: sql + ' ORDER BY a.date_debut DESC', args });
        return result.rows;
    });

    // Liste des demandes en attente (admin) — avec infos salarié
    safeHandle('getAbsencesEnAttente', async (event) => {
        const result = await ctx.db.execute({
            sql: "SELECT a.*, s.nom, s.prenom FROM absences a JOIN salaries s ON a.salarie_id = s.id WHERE a.statut = 'en_attente' ORDER BY a.date_creation DESC",
            args: []
        });
        return result.rows;
    });

    // Montants engagés en attente par salarié / année (pour le solde prévisionnel)
    safeHandle('getEnAttenteParSalarie', async (event, salarieId, annee) => {
        const anneeDebut = `${annee}-01-01`;
        const anneeFin = `${annee}-12-31`;
        // duree_heures est désormais autoritatif pour les RECUP (3h matin / 4h après-midi / 7h jour).
        // Fallback duree_jours×7 pour les saisies legacy où duree_heures n'était pas rempli.
        const result = await ctx.db.execute({
            sql: `SELECT type,
                         SUM(duree_jours) AS jours,
                         SUM(COALESCE(NULLIF(duree_heures, 0), duree_jours * 7, 0)) AS heures
                  FROM absences
                  WHERE salarie_id = ? AND statut = 'en_attente'
                    AND date_debut <= ? AND date_fin >= ?
                  GROUP BY type`,
            args: [salarieId, anneeFin, anneeDebut]
        });

        const engagement = { cp: 0, rtt: 0, recup_heures: 0 };
        for (const row of result.rows) {
            if (row.type === 'CP' || row.type === 'CP_N' || row.type === 'CP_N1') {
                engagement.cp += row.jours || 0;
            } else if (row.type === 'RTT') {
                engagement.rtt += row.jours || 0;
            } else if (row.type === 'RECUP') {
                engagement.recup_heures += row.heures || 0;
            }
        }

        // Ajouter les retraits d'heures de récup en attente (table heures_supplementaires)
        // Les crédits (heures > 0) sont validés immédiatement donc pas concernés.
        const hsupRes = await ctx.db.execute({
            sql: `SELECT SUM(ABS(heures)) AS heures FROM heures_supplementaires
                  WHERE salarie_id = ? AND statut = 'en_attente' AND heures < 0
                    AND date BETWEEN ? AND ?`,
            args: [salarieId, anneeDebut, anneeFin]
        });
        if (hsupRes.rows[0] && hsupRes.rows[0].heures) {
            engagement.recup_heures += Number(hsupRes.rows[0].heures);
        }

        return engagement;
    });

    safeHandle('createAbsence', async (event, absenceData) => {
        const { salarie_id, type, date_debut, date_fin, duree_jours, duree_heures, commentaire, debut_periode, fin_periode, skipNotification, autoValide } = absenceData;

        const statut = autoValide ? 'valide' : 'en_attente';
        const dateValidation = autoValide ? new Date().toISOString() : null;

        const insertResult = await ctx.db.execute({
            sql: `INSERT INTO absences (salarie_id, type, date_debut, date_fin, duree_jours, duree_heures, statut, commentaire, debut_periode, fin_periode, date_validation)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [salarie_id, type, date_debut, date_fin, duree_jours, duree_heures, statut, commentaire, debut_periode || 'journee-complete', fin_periode || 'journee-complete', dateValidation]
        });
        const absenceId = Number(insertResult.lastInsertRowid);
        console.log(`Absence créée ID:${absenceId} statut:${statut}`);

        if (skipNotification) return { success: true, id: absenceId, statut };

        try {
            const salarieResult = await ctx.db.execute({
                sql: 'SELECT nom, prenom FROM salaries WHERE id = ?',
                args: [salarie_id]
            });
            const salarie = salarieResult.rows[0];
            if (!salarie) return { success: true, id: absenceId, statut };

            const typeLabel = LABELS_TYPE[type] || type;
            const dureeStr = (type === 'RECUP' && !duree_jours) ? `${duree_heures}h` : `${duree_jours}j`;
            const periode = `du ${formatDate(date_debut)} au ${formatDate(date_fin)}`;

            if (statut === 'en_attente') {
                // Pas de notif DB pour les demandes en attente — le badge nav + bandeau Historique
                // servent déjà de signal à l'admin, évite le doublon dans le dropdown cloche.
            } else {
                // Notif globale admins : absence posée directement (admin ou auto-validée)
                const anneeAbsence = new Date(date_debut).getFullYear();
                const soldesResult = await ctx.db.execute({
                    sql: 'SELECT * FROM soldes WHERE salarie_id = ? AND annee = ?',
                    args: [salarie_id, anneeAbsence]
                });
                const soldes = soldesResult.rows[0];
                let soldeStr = '';
                if (soldes && type !== 'MALADIE') {
                    if (type === 'CP' || type === 'CP_N' || type === 'CP_N1') {
                        const restant = (soldes.cp_n1 + soldes.cp_n) - (duree_jours || 0);
                        soldeStr = ` · Solde restant : ${restant % 1 === 0 ? restant : restant.toFixed(2)}j`;
                    } else if (type === 'RTT') {
                        const restant = soldes.rtt - (duree_jours || 0);
                        soldeStr = ` · Solde restant : ${restant % 1 === 0 ? restant : restant.toFixed(2)}j`;
                    } else if (type === 'RECUP') {
                        const restant = soldes.recup_heures - (duree_heures || 0);
                        soldeStr = ` · Solde restant : ${restant % 1 === 0 ? restant : restant.toFixed(2)}h`;
                    }
                }
                const titre = `Absence posée — ${salarie.prenom} ${salarie.nom}`;
                const message = `${typeLabel} · ${periode} (${dureeStr})${soldeStr}`;
                await ctx.db.execute({
                    sql: `INSERT INTO notifications (type, titre, message, statut) VALUES ('absence', ?, ?, 'success')`,
                    args: [titre, message]
                });
            }
        } catch (errNotif) {
            console.error('Erreur création notification absence:', errNotif);
        }

        return { success: true, id: absenceId, statut };
    });

    // ---------- Validation / refus : transaction + retry réseau ----------
    // Avant (déc. 2026) : UPDATE statut puis débit des soldes en requêtes séparées. Une coupure
    // réseau entre les deux laissait une demande « valide » sans débit, et chaque reclic
    // affichait « déjà traitée ». Désormais :
    //  - tout (statut + soldes + notif DB) est écrit dans UNE transaction : tout passe ou rien ;
    //  - en cas d'erreur réseau, avecRetry rejoue l'opération ;
    //  - si un essai précédent a en fait été commité (réponse perdue), l'UPDATE conditionnel
    //    ne touche aucune ligne : on relit le statut et, s'il correspond à cet admin, on
    //    considère l'opération comme réussie (idempotence).

    // Relit une demande après un UPDATE conditionnel sans effet : succès « déjà fait » si
    // c'est ce même admin qui l'a passée au statut voulu, sinon erreur métier (pas de retry).
    async function verifierDejaTraitee(absenceId, adminId, statutVoulu) {
        const r = await ctx.db.execute({ sql: 'SELECT * FROM absences WHERE id = ?', args: [absenceId] });
        const a = r.rows[0];
        if (a && a.statut === statutVoulu && Number(a.validee_par) === Number(adminId)) return a;
        throw new Error('Demande introuvable ou déjà traitée (probablement retirée par le salarié).');
    }

    async function validerAbsenceUneFois(absenceId, adminId) {
        const tx = await ctx.db.transaction('write');
        try {
            const upd = await tx.execute({
                sql: `UPDATE absences SET statut = 'valide', date_validation = CURRENT_TIMESTAMP, validee_par = ? WHERE id = ? AND statut = 'en_attente'`,
                args: [adminId, absenceId]
            });
            if (Number(upd.rowsAffected) === 0) {
                await tx.rollback();
                const absence = await verifierDejaTraitee(absenceId, adminId, 'valide');
                return { absence, notifId: null, dejaTraitee: true };
            }

            const absence = (await tx.execute({ sql: 'SELECT * FROM absences WHERE id = ?', args: [absenceId] })).rows[0];
            if (!absence) throw new Error('Absence introuvable après validation');

            const annee = new Date(absence.date_debut).getFullYear();
            await debiterSoldes(absence.salarie_id, annee, absence.type, absence.duree_jours, absence.duree_heures, absenceId, tx);

            // Notif ciblée salarié — dans la transaction : pas de notif sans validation, ni l'inverse
            const typeLabel = LABELS_TYPE[absence.type] || absence.type;
            const periode = `du ${formatDate(absence.date_debut)} au ${formatDate(absence.date_fin)}`;
            const titre = `Demande validée ✓`;
            const message = `Votre demande ${typeLabel} ${periode} a été validée.`;
            const insRes = await tx.execute({
                sql: `INSERT INTO notifications (type, titre, message, details, statut, user_id) VALUES ('demande_validee', ?, ?, ?, 'success', ?)`,
                args: [titre, message, JSON.stringify({ absence_id: absenceId }), absence.salarie_id]
            });

            await tx.commit();
            return { absence, notifId: Number(insRes.lastInsertRowid), titre, message, dejaTraitee: false };
        } finally {
            tx.close();
        }
    }

    safeHandle('validerAbsence', async (event, absenceId, adminId) => {
        const res = await avecRetry(() => validerAbsenceUneFois(absenceId, adminId), { label: 'validerAbsence' });

        // Event live (le salarié connecté sur ce poste voit le toast). Si dejaTraitee, la notif
        // DB existe déjà : le polling du salarié la récupérera.
        if (!res.dejaTraitee && ctx.mainWindow && ctx.mainWindow.webContents) {
            ctx.mainWindow.webContents.send('traitement-automatique', {
                id: res.notifId, type: 'demande_validee', titre: res.titre, message: res.message,
                statut: 'success', user_id: res.absence.salarie_id, absence_id: absenceId
            });
        }
        return { success: true, dejaTraitee: res.dejaTraitee };
    });

    async function refuserAbsenceUneFois(absenceId, adminId, motifTrim) {
        const tx = await ctx.db.transaction('write');
        try {
            const upd = await tx.execute({
                sql: `UPDATE absences SET statut = 'refuse', date_validation = CURRENT_TIMESTAMP, validee_par = ?, motif_refus = ? WHERE id = ? AND statut = 'en_attente'`,
                args: [adminId, motifTrim || null, absenceId]
            });
            if (Number(upd.rowsAffected) === 0) {
                await tx.rollback();
                const absence = await verifierDejaTraitee(absenceId, adminId, 'refuse');
                return { absence, notifId: null, dejaTraitee: true };
            }

            const absence = (await tx.execute({ sql: 'SELECT * FROM absences WHERE id = ?', args: [absenceId] })).rows[0];
            if (!absence) throw new Error('Absence introuvable après refus');

            const typeLabel = LABELS_TYPE[absence.type] || absence.type;
            const periode = `du ${formatDate(absence.date_debut)} au ${formatDate(absence.date_fin)}`;
            const titre = `Demande refusée ✕`;
            // Le motif n'est PAS inclus dans le toast (trop court pour l'accueillir).
            // Il reste stocké en DB dans absences.motif_refus pour audit / consultation ultérieure.
            const message = `Demande ${typeLabel} ${periode} refusée.`;
            // Snapshot embarqué : depuis v1.2 le user a reçu l'ICS dès la pose,
            // l'event est donc présent dans son calendrier malgré le refus.
            // Le snapshot permet au toast côté user de proposer un bouton
            // « Retirer de mon calendrier » qui génère un ICS CANCEL.
            const snapshot = {
                absence_id: absenceId,
                absence_snapshot: {
                    salarie_id: absence.salarie_id,
                    type: absence.type,
                    date_debut: absence.date_debut,
                    date_fin: absence.date_fin,
                    debut_periode: absence.debut_periode,
                    fin_periode: absence.fin_periode,
                    commentaire: absence.commentaire || null
                }
            };
            const insRes = await tx.execute({
                sql: `INSERT INTO notifications (type, titre, message, details, statut, user_id) VALUES ('demande_refusee', ?, ?, ?, 'error', ?)`,
                args: [titre, message, JSON.stringify(snapshot), absence.salarie_id]
            });

            await tx.commit();
            return { absence, notifId: Number(insRes.lastInsertRowid), titre, message, snapshot, dejaTraitee: false };
        } finally {
            tx.close();
        }
    }

    safeHandle('refuserAbsence', async (event, absenceId, adminId, motif) => {
        const motifTrim = (motif || '').trim();
        const res = await avecRetry(() => refuserAbsenceUneFois(absenceId, adminId, motifTrim), { label: 'refuserAbsence' });

        if (!res.dejaTraitee && ctx.mainWindow && ctx.mainWindow.webContents) {
            ctx.mainWindow.webContents.send('traitement-automatique', {
                id: res.notifId,
                type: 'demande_refusee',
                titre: res.titre,
                message: res.message,
                statut: 'error',
                user_id: res.absence.salarie_id,
                absence_id: res.snapshot.absence_id,
                absence_snapshot: res.snapshot.absence_snapshot
            });
        }
        return { success: true, dejaTraitee: res.dejaTraitee };
    });

    safeHandle('deleteAbsence', async (event, absenceId, options = {}) => {
        // DELETE atomique avec RETURNING : on récupère la ligne avec son statut au
        // moment exact de la suppression. Cela évite la race condition entre un
        // SELECT initial et le DELETE (admin pourrait valider entre les deux).
        const delResult = await ctx.db.execute({
            sql: 'DELETE FROM absences WHERE id = ? RETURNING *',
            args: [absenceId]
        });
        const absence = delResult.rows[0];

        if (!absence) throw new Error('Absence introuvable');

        const salarieId = absence.salarie_id;
        const type = absence.type;
        const statut = absence.statut;
        const dureeJours = absence.duree_jours || 0;
        const dureeHeures = absence.duree_heures || 0;
        const annee = new Date(absence.date_debut).getFullYear();

        // Mode "skipRecredit" : DELETE seul, recrédit géré par le caller via appliquerRecreditCp.
        // Utilisé pour le workflow CP avec choix admin (modale 2 de réaffectation).
        const skipRecredit = options && options.skipRecredit === true;

        // Rollback solde UNIQUEMENT si l'absence était validée (en_attente et refuse n'ont jamais débité)
        if (!skipRecredit && statut === 'valide' && type !== 'MALADIE') {
            const soldesResult = await ctx.db.execute({
                sql: 'SELECT * FROM soldes WHERE salarie_id = ? AND annee = ?',
                args: [salarieId, annee]
            });
            const soldes = soldesResult.rows[0];

            if (!soldes) throw new Error(`Soldes introuvables pour l'année ${annee}`);

            let nouveauCPN1 = soldes.cp_n1;
            let nouveauCPN = soldes.cp_n;
            let nouveauRTT = soldes.rtt;
            let nouvelleRecup = soldes.recup_heures;

            if (type === 'CP' || type === 'CP_N' || type === 'CP_N1') {
                const debiteN1 = absence.debite_cp_n1 || 0;
                const debiteN = absence.debite_cp_n || 0;
                if (debiteN1 > 0 || debiteN > 0) {
                    nouveauCPN1 = soldes.cp_n1 + debiteN1;
                    nouveauCPN = soldes.cp_n + debiteN;
                } else {
                    // Fallback (anciennes absences pré-v6 sans décomposition)
                    if (type === 'CP_N1') nouveauCPN1 = soldes.cp_n1 + dureeJours;
                    else nouveauCPN = soldes.cp_n + dureeJours;
                }
            } else if (type === 'RTT') {
                nouveauRTT = soldes.rtt + dureeJours;
            } else if (type === 'RECUP') {
                nouvelleRecup = soldes.recup_heures + dureeHeures;
            }

            await ctx.db.execute({
                sql: `UPDATE soldes SET cp_n1 = ?, cp_n = ?, rtt = ?, recup_heures = ?, derniere_maj = CURRENT_TIMESTAMP WHERE salarie_id = ? AND annee = ?`,
                args: [nouveauCPN1, nouveauCPN, nouveauRTT, nouvelleRecup, salarieId, annee]
            });
        }

        // Si l'absence était en attente, prévenir les admins pour rafraîchir le bandeau Validation
        if (statut === 'en_attente' && ctx.mainWindow && ctx.mainWindow.webContents) {
            ctx.mainWindow.webContents.send('traitement-automatique', {
                type: 'demande_supprimee',
                titre: 'Demande retirée',
                message: 'Une demande en attente a été retirée par le salarié.',
                statut: 'info'
            });
        }

        // Notif au salarié quand un admin supprime son absence validée
        // (skip si l'admin = salarié lui-même : auto-action)
        const adminId = options && options.adminId;
        if (statut === 'valide' && adminId && Number(adminId) !== Number(salarieId)) {
            try {
                const labelType = LABELS_TYPE[type] || type;
                const dateDebutFr = formatDate(absence.date_debut);
                const dateFinFr = formatDate(absence.date_fin);
                const periode = (absence.date_debut === absence.date_fin)
                    ? `du ${dateDebutFr}`
                    : `du ${dateDebutFr} au ${dateFinFr}`;
                const titre = `Absence supprimée — ${labelType}`;
                const message = `Absence ${periode} supprimée par l'administrateur. Soldes mis à jour.`;
                // Snapshot embarqué dans la notif : permet au user de générer un
                // ICS CANCEL pour retirer l'event de son calendrier, alors même
                // que l'absence n'existe plus en DB.
                const snapshot = {
                    absence_id: absenceId,
                    absence_snapshot: {
                        salarie_id: salarieId,
                        type,
                        date_debut: absence.date_debut,
                        date_fin: absence.date_fin,
                        debut_periode: absence.debut_periode,
                        fin_periode: absence.fin_periode,
                        commentaire: absence.commentaire || null
                    }
                };
                const detailsJson = JSON.stringify(snapshot);
                const insRes = await ctx.db.execute({
                    sql: `INSERT INTO notifications (type, titre, message, details, statut, user_id) VALUES ('absence_supprimee', ?, ?, ?, 'success', ?)`,
                    args: [titre, message, detailsJson, salarieId]
                });
                const notifId = Number(insRes.lastInsertRowid);
                if (ctx.mainWindow && ctx.mainWindow.webContents) {
                    ctx.mainWindow.webContents.send('traitement-automatique', {
                        id: notifId,
                        type: 'absence_supprimee',
                        titre,
                        message,
                        statut: 'success',
                        user_id: salarieId,
                        absence_id: snapshot.absence_id,
                        absence_snapshot: snapshot.absence_snapshot
                    });
                }
            } catch (errNotif) {
                console.error('Erreur notification deleteAbsence:', errNotif);
            }
        }

        return { success: true, absence, message: 'Absence supprimée' };
    });

    safeHandle('updateAbsence', async (event, absenceId, updates) => {
        const fields = [];
        const values = [];

        if (updates.date_debut !== undefined) { fields.push('date_debut = ?'); values.push(updates.date_debut); }
        if (updates.date_fin !== undefined) { fields.push('date_fin = ?'); values.push(updates.date_fin); }
        if (updates.duree_jours !== undefined) { fields.push('duree_jours = ?'); values.push(updates.duree_jours); }
        if (updates.duree_heures !== undefined) { fields.push('duree_heures = ?'); values.push(updates.duree_heures); }

        values.push(absenceId);

        await ctx.db.execute({
            sql: `UPDATE absences SET ${fields.join(', ')} WHERE id = ?`,
            args: values
        });
        return { success: true };
    });

    // Recrédit CP après une suppression skipRecredit (modale 2 de réaffectation)
    safeHandle('appliquerRecreditCp', async (event, salarieId, annee, recreditCpN1, recreditCpN) => {
        const n1 = Number(recreditCpN1) || 0;
        const n = Number(recreditCpN) || 0;
        if (n1 < 0 || n < 0) throw new Error('Recrédit invalide : valeurs négatives non autorisées.');

        const result = await ctx.db.execute({
            sql: 'SELECT * FROM soldes WHERE salarie_id = ? AND annee = ?',
            args: [salarieId, annee]
        });
        const soldes = result.rows[0];
        if (!soldes) throw new Error(`Soldes introuvables pour l'année ${annee}`);

        await ctx.db.execute({
            sql: `UPDATE soldes SET cp_n1 = ?, cp_n = ?, derniere_maj = CURRENT_TIMESTAMP WHERE salarie_id = ? AND annee = ?`,
            args: [soldes.cp_n1 + n1, soldes.cp_n + n, salarieId, annee]
        });
        return { success: true };
    });

    // Met à jour la décomposition CP_N-1 / CP_N d'une absence (utilisé après création d'une absence raccourcie)
    safeHandle('setDecompositionAbsence', async (event, absenceId, debiteCpN1, debiteCpN) => {
        await ctx.db.execute({
            sql: 'UPDATE absences SET debite_cp_n1 = ?, debite_cp_n = ? WHERE id = ?',
            args: [Number(debiteCpN1) || 0, Number(debiteCpN) || 0, absenceId]
        });
        return { success: true };
    });

};
