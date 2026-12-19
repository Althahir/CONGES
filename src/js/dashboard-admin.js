// Récupérer les infos utilisateur
const user = JSON.parse(sessionStorage.getItem('user'));

// Si pas d'utilisateur ou pas admin, rediriger
if (!user) {
    window.location.href = 'login.html';
} else if (user.role !== 'admin') {
    window.location.href = 'dashboard-user.html';
}

// Afficher le nom de l'utilisateur
document.getElementById('userName').textContent = `${user.prenom} ${user.nom}`;

// Afficher la version de l'app dans le bandeau de la section Paramètres
// (utile pour le support et pour valider visuellement qu'une mise à jour auto a bien été appliquée)
window.api.getAppVersion().then(v => {
    const el = document.getElementById('appVersion');
    if (el) el.textContent = `v${v}`;
}).catch(() => { /* silencieux si la lib échoue */ });

// Badge DEV en mode développement (DB locale, prod intacte)
window.api.getIsDev().then(isDev => {
    const badge = document.getElementById('devBadge');
    if (badge && isDev) badge.style.display = 'inline-block';
}).catch(() => { /* silencieux */ });

// Toast quand une mise à jour a été téléchargée (en remplacement du dialog Electron par défaut)
if (window.api.onUpdateDownloaded) {
    window.api.onUpdateDownloaded(({ version }) => afficherToastMaj(version));
}

function afficherToastMaj(version) {
    if (document.querySelector('.update-toast')) return; // un seul à la fois
    const toast = document.createElement('div');
    toast.className = 'notification-persistante success update-toast';
    // Pas de bouton de fermeture : l'utilisateur termine ce qu'il fait puis clique Redémarrer
    toast.innerHTML = `
        <div class="notification-icon"><i class="fa-solid fa-cloud-arrow-down"></i></div>
        <div class="notification-content">
            <h4>Mise à jour disponible</h4>
            <p>${version ? 'Version ' + version + ' téléchargée' : 'Une nouvelle version est prête'}</p>
        </div>
        <button class="btn-restart-update" title="Redémarrer pour appliquer la mise à jour">
            <i class="fa-solid fa-rotate-right"></i> Redémarrer
        </button>
    `;
    document.body.appendChild(toast);
    if (typeof window.jouerSonMaj === 'function') window.jouerSonMaj();
    toast.querySelector('.btn-restart-update').addEventListener('click', () => {
        window.api.applyUpdate();
    });
}

// ========== TOGGLE THEME SOMBRE/CLAIR ==========
(function initTheme() {
    const saved = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', saved);
    const icon = document.querySelector('#btnThemeToggle i');
    if (icon) icon.className = saved === 'dark' ? 'fa-solid fa-lightbulb' : 'fa-solid fa-moon';
})();

document.getElementById('btnThemeToggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
    const icon = document.querySelector('#btnThemeToggle i');
    icon.className = next === 'dark' ? 'fa-solid fa-lightbulb' : 'fa-solid fa-moon';
    // Rafraîchir les graphiques si la section stats est active
    donutInitialized = false; // Forcer le recalcul du donut (couleurs dark/light)
    if (document.getElementById('statistiques-section')?.classList.contains('active')) {
        setTimeout(() => chargerStatistiques(), 50);
    }
});

// Variables globales — années par section
let anneeCalendrier = new Date().getFullYear();
let anneeFeries = new Date().getFullYear();
let anneeActuelle = new Date().getFullYear();
let anneeHistorique = new Date().getFullYear();
let sectionActiveAdmin = 'mes-conges';

const titresSectionAdmin = {
    'mes-conges': 'Mes Congés',
    'calendrier': 'Calendrier Global',
    'historique': 'Validation',
    'salaries': 'Salariés',
    'feries': 'Jours Fériés',
    'statistiques': 'Statistiques',
    'parametres': 'Paramètres'
};

// Sections qui utilisent la navigation par année
const sectionsAvecAnnee = ['mes-conges', 'calendrier', 'historique', 'feries', 'statistiques'];
let anneeStatistiques = new Date().getFullYear();

// ========== NAVIGATION ENTRE SECTIONS ==========

const navBtns = document.querySelectorAll('.nav-btn');
const sections = document.querySelectorAll('.content-section');



// Fonction pour obtenir l'année de la section active
function getAnneeSection(sectionName) {
    switch(sectionName) {
        case 'mes-conges': return anneeActuelle;
        case 'calendrier': return anneeCalendrier;
        case 'historique': return anneeHistorique;
        case 'feries': return anneeFeries;
        case 'statistiques': return anneeStatistiques;
        default: return new Date().getFullYear();
    }
}

// Fonction pour mettre à jour l'affichage année dans la nav
function updateYearNavDisplay() {
    const yearNav = document.getElementById('yearNavAdmin');
    const anneeSpan = document.getElementById('anneeAdmin');

    if (sectionsAvecAnnee.includes(sectionActiveAdmin)) {
        yearNav.style.display = 'flex';
        anneeSpan.textContent = getAnneeSection(sectionActiveAdmin);
    } else {
        yearNav.style.display = 'none';
    }
}

// Navigation année centralisée
function changerAnneeAdmin(delta) {
    if (getAnneeSection(sectionActiveAdmin) + delta < 2022) return;
    switch(sectionActiveAdmin) {
        case 'mes-conges':
            anneeActuelle += delta;
            chargerCalendrierUser();
            break;
        case 'calendrier':
            anneeCalendrier += delta;
            chargerCalendrierGlobal();
            break;
        case 'historique':
            anneeHistorique += delta;
            chargerCalendrierHistorique();
            break;
        case 'feries':
            anneeFeries += delta;
            chargerJoursFeries();
            break;
        case 'statistiques':
            anneeStatistiques += delta;
            setTimeout(() => chargerStatistiques(), 50);
            break;
    }
    updateYearNavDisplay();
}

navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        // Retirer active de tous
        navBtns.forEach(b => b.classList.remove('active'));
        sections.forEach(s => s.classList.remove('active'));

        // Ajouter active au cliqué
        btn.classList.add('active');

        const sectionName = btn.getAttribute('data-section');
        sectionActiveAdmin = sectionName;
        document.getElementById(`${sectionName}-section`).classList.add('active');

        // Si l'admin arrive sur la section Validation, le toast d'alerte initiale n'a plus lieu d'être
        if (sectionName === 'historique') dismissToastsByTag('demandes-pending');

        // Mettre à jour le titre du header
        document.getElementById('headerTitle').textContent = titresSectionAdmin[sectionName] || 'Administration';

        // Mettre à jour la navigation année
        updateYearNavDisplay();

        // Charger les données selon la section
        switch(sectionName) {
            case 'mes-conges':
                initMesConges();
                break;
            case 'salaries':
                chargerSalaries();
                break;
            case 'calendrier':
                chargerCalendrierGlobal();
                break;
            case 'historique':
                chargerHistoriqueComplet();
                break;
            case 'feries':
                chargerJoursFeries();
                break;
            case 'statistiques':
                setTimeout(() => chargerStatistiques(), 50);
                break;
            case 'parametres':
                chargerParametres();
                chargerTableauRTT();
                break;
            }
    });
});

// ========== EVENT LISTENERS NAVIGATION ANNÉE (TOPBAR) ==========

document.getElementById('btnPrevYearAdmin').addEventListener('click', () => changerAnneeAdmin(-1));
document.getElementById('btnNextYearAdmin').addEventListener('click', () => changerAnneeAdmin(1));

// Initialiser l'affichage année au chargement
updateYearNavDisplay();

// ========== GESTION DES SALARIÉS ==========

async function chargerSalaries() {
    try {
        const salaries = await window.api.getAllSalaries();
        const container = document.getElementById('listeSalaries');
        
        if (salaries.length === 0) {
            container.innerHTML = '<p class="text-muted">Aucun salarié</p>';
            return;
        }
        
        // Pour chaque salarié, récupérer ses soldes
        const cards = await Promise.all(salaries.map(async (salarie) => {
            const annee = new Date().getFullYear();
            const soldes = await window.api.getSoldes(salarie.id, annee);
            
            return `
                <div class="salarie-card">
                    <div class="salarie-header">
                        <div class="salarie-nom">${salarie.prenom} ${salarie.nom}</div>
                        <div class="salarie-badge ${salarie.role === 'admin' ? 'admin' : ''}">${salarie.role}</div>
                    </div>
                    <div class="salarie-info">
                        📧 ${salarie.email}<br>
                        📅 Embauché le ${new Date(salarie.date_embauche).toLocaleDateString('fr-FR')}
                    </div>
                    <div class="salarie-info">
                        RTT: ${salarie.a_droit_rtt ? '✅' : '❌'} |
                        Récup: ${salarie.a_droit_recup ? '✅' : '❌'}
                        ${salarie.en_arret_maladie ? ' | <span style="color: var(--rouge);">En arrêt maladie</span>' : ''}
                    </div>
                    ${soldes ? `
                        <div class="salarie-soldes">
                            <div class="solde-mini">
                                <div class="solde-mini-label">CP N-1</div>
                                <div class="solde-mini-value">${soldes.cp_n1.toFixed(2)}j</div>
                            </div>
                            <div class="solde-mini">
                                <div class="solde-mini-label">CP N</div>
                                <div class="solde-mini-value">${soldes.cp_n.toFixed(2)}j</div>
                            </div>
                            <div class="solde-mini">
                                <div class="solde-mini-label">RTT</div>
                                <div class="solde-mini-value">${soldes.rtt.toFixed(2)}j</div>
                            </div>
                            <div class="solde-mini">
                                <div class="solde-mini-label">Récup</div>
                                <div class="solde-mini-value">${soldes.recup_heures.toFixed(2)}h</div>
                            </div>
                        </div>
                    ` : ''}
                    <div class="salarie-actions">
                        <button class="btn-action btn-edit" onclick="editSalarie(${salarie.id})" title="Modifier">
                            <i class="fa-solid fa-edit"></i>
                        </button>
                        <button class="btn-action btn-pdf" onclick="exporterRecapPDF(${salarie.id})" title="Imprimer récap et soldes">
                            <i class="fa-solid fa-file-pdf"></i>
                        </button>
                        <button class="btn-action btn-reset" onclick="resetPassword(${salarie.id}, '${salarie.nom}', '${salarie.prenom}')" title="Réinitialiser mot de passe">
                            <i class="fa-solid fa-key"></i>
                        </button>
                        ${salarie.role !== 'admin' ? `
                            <button class="btn-action btn-delete" onclick="deactivateSalarie(${salarie.id}, '${salarie.nom}', '${salarie.prenom}')" title="Désactiver">
                                <i class="fa-solid fa-user-slash"></i>
                            </button>
                        ` : ''}
                    </div>
                </div>
            `;
        }));
        
        container.innerHTML = cards.join('');
        
    } catch (error) {
        console.error('Erreur chargement salariés:', error);
    }
}

// ========== EXPORT RÉCAP PDF ==========

async function exporterRecapPDF(salarieId) {
    try {
        const annee = new Date().getFullYear();
        await window.api.exporterRecapPDF({ salarie_id: salarieId, annee });
    } catch (error) {
        console.error('Erreur export récap PDF:', error);
        afficherNotificationPersistante('error', 'Erreur PDF', error.message);
    }
}

// ========== CALENDRIER GLOBAL ==========

// Navigation année calendrier gérée par changerAnneeAdmin()

async function chargerCalendrierGlobal() {
    console.log('=== DÉBUT chargerCalendrierGlobal ===');
    try {
        const container = document.getElementById('calendrierGlobal');
        
        // Récupérer tous les salariés et toutes les absences
        const salaries = await window.api.getAllSalaries();
        const toutesAbsences = await window.api.getAllAbsences(anneeCalendrier);
        const joursFeries = await window.api.getJoursFeries(anneeCalendrier);

        // Filtrer les absences pour l'année sélectionnée (inclure celles qui touchent l'année)
        const absencesAnnee = toutesAbsences.filter(abs => {
            const anneeDebut = new Date(abs.date_debut).getFullYear();
            const anneeFin = new Date(abs.date_fin).getFullYear();
            return anneeDebut === anneeCalendrier || anneeFin === anneeCalendrier;
        });

        // Déterminer quels salariés ont au moins une absence cette année
        const salariesAvecAbsences = new Set();
        absencesAnnee.forEach(abs => salariesAvecAbsences.add(abs.salarie_id));
        
        // Filtrer et trier les salariés qui ont des absences (par ordre alphabétique)
        const salariesActifs = salaries
            .filter(sal => salariesAvecAbsences.has(sal.id))
            .sort((a, b) => {
                const nomA = `${a.nom} ${a.prenom}`.toLowerCase();
                const nomB = `${b.nom} ${b.prenom}`.toLowerCase();
                return nomA.localeCompare(nomB);
            });
        
        // Palette de couleurs (8 couleurs max)
        const couleursDisponibles = [
            'rgb(249, 198, 73)',   // 5. Jaune
            'rgb(237, 113, 17)',   // 4. Orange
            'rgb(181, 22, 63)',    // 3. Rouge
            'rgb(116, 43, 135)',   // 2. Mauve
        'rgb(0, 108, 137)',    // 1. Bleu
        '#10B981',             // 6. Vert émeraude
        '#8B5CF6',             // 7. Violet
        '#14B8A6'              // 8. Turquoise
        ];
        
        // Attribuer une couleur et une position à chaque salarié actif
        const couleursSalaries = {};
        const positionsSalaries = {};
        salariesActifs.forEach((sal, index) => {
            couleursSalaries[sal.id] = couleursDisponibles[index % 8];
            positionsSalaries[sal.id] = index % 8; // Position 0-7
        });
        
        // Générer la légende
        const legendeHTML = `
            <div class="legende-salaries">
                ${salariesActifs.map(sal => `
                    <div class="legende-salarie">
                        <span class="legende-color" style="background: ${couleursSalaries[sal.id]}"></span>
                        <span>${sal.prenom} ${sal.nom}</span>
                    </div>
                `).join('')}
            </div>
        `;
        
        // Générer le tableau
        const nomsMois = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 
                          'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
        
        let tableHTML = '<div class="calendrier-lineaire"><table class="calendrier-table">';
        
        // En-tête des mois
        tableHTML += '<thead><tr>';
        nomsMois.forEach((mois, i) => {
            tableHTML += `<th${estMoisCourant(anneeCalendrier, i) ? ' class="mois-courant"' : ''}>${mois}</th>`;
        });
        tableHTML += '</tr></thead><tbody>';
        
        // Générer les lignes (jours 1 à 31)
        for (let jour = 1; jour <= 31; jour++) {
            tableHTML += '<tr>';
            
            for (let mois = 0; mois < 12; mois++) {
                // Vérifier si ce jour existe dans ce mois
                const dernierJourDuMois = new Date(anneeCalendrier, mois + 1, 0).getDate();
                
                if (jour > dernierJourDuMois) {
                    // Jour inexistant, cellule vide
                    tableHTML += '<td></td>';
                } else {
                    // Construire la date
                    const dateISO = `${anneeCalendrier}-${String(mois + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
                    const date = new Date(anneeCalendrier, mois, jour);
                    const dayOfWeek = date.getDay();
                    
                    // Vérifier si c'est un jour férié
                    const estFerie = joursFeries.some(f => f.date === dateISO);
                    const ferie = joursFeries.find(f => f.date === dateISO);
                    
                    // Vérifier si c'est un weekend
                    const estWeekend = dayOfWeek === 0 || dayOfWeek === 6;
                    
                    // Trouver tous les absents ce jour (en excluant les jours chômés)
                    const absentsJour = absencesAnnee.filter(abs => {
                        return dateISO >= abs.date_debut && dateISO <= abs.date_fin;
                    });
                                        // Classes CSS
                    let cellClass = '';
                    if (dateISO === isoAujourdhui()) cellClass += 'jour-aujourdhui ';
                    if (estFerie) cellClass += 'jour-ferie ';
                    if (estWeekend) cellClass += 'jour-weekend ';
                    
                    // Tooltip
                    let tooltip = '';
                    if (estFerie) {
                        tooltip = ferie.libelle;
                    }
                    // Tooltip de cellule : ne lister que les absences validées (en_attente exclues)
                    const absentsValides = absentsJour.filter(abs => abs.statut !== 'en_attente');
                    if (absentsValides.length > 0) {
                        const noms = absentsValides.map(abs => `${abs.prenom} ${abs.nom}`).join(', ');
                        tooltip = tooltip ? `${tooltip} - ${noms}` : noms;
                    }
                    // Si c'est un weekend ou jour férié, ne pas afficher d'absences
                    if (estWeekend || estFerie) {
                        tableHTML += `<td class="${cellClass}" ${tooltip ? `data-tooltip="${tooltip}"` : ''}>`;
                        
                        // Calculer la lettre du jour
                        const lettresJours = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
                        let jourSemaineIndex = dayOfWeek - 1;
                        if (jourSemaineIndex === -1) jourSemaineIndex = 6;
                        const lettreJour = lettresJours[jourSemaineIndex];

                        const jourCellClass = estFerie ? 'jour-cell jour-ferie-cell' : 'jour-cell';
                        tableHTML += `<div class="${jourCellClass}">`;
                        tableHTML += `<span class="jour-numero">${lettreJour} ${String(jour).padStart(2, '0')}</span>`;
                        tableHTML += '<div class="indicateurs-wrapper">';
    
                        // 8 colonnes vides
                        for (let i = 0; i < 8; i++) {
                            tableHTML += '<div class="indicateur-colonne"></div>';
                        }
    
                        tableHTML += '</div>'; // fin indicateurs-wrapper
    
                        if (estFerie) {
                            tableHTML += '<span class="drapeau-ferie">🚩</span>';
                        }
    
                        tableHTML += '</div></td>'; // fin jour-cell et td
                        continue; // Passer au jour suivant
                    }
                                        
                    tableHTML += `<td class="${cellClass}">`;

                    {
                        // Calculer la lettre du jour de la semaine (format français : L-D)
                        const lettresJours = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
                        let jourSemaineIndex = dayOfWeek - 1;
                        if (jourSemaineIndex === -1) jourSemaineIndex = 6;
                        const lettreJour = lettresJours[jourSemaineIndex];
                        const jourCellClass = estFerie ? 'jour-cell jour-ferie-cell' : 'jour-cell';
                        tableHTML += `<div class="${jourCellClass}">`;
                        tableHTML += `<span class="jour-numero">${lettreJour} ${String(jour).padStart(2, '0')}</span>`;
                        tableHTML += '<div class="indicateurs-wrapper">';

                        // Compter les absents uniques ce jour
                        const nbAbsents = new Set(absentsJour.map(a => a.salarie_id)).size;

                        if (nbAbsents >= 8) {
                            // Mode dégradé avec compteur — tooltip avec tous les noms
                            const nomsUniques = [...new Set(absentsJour.map(a => {
                                const suffixe = a.statut === 'en_attente' ? ' (en attente)' : '';
                                return `${a.prenom} ${a.nom}${suffixe}`;
                            }))];
                            const tooltipDegrade = nomsUniques.join(', ');
                            tableHTML += `<div class="indicateur-degrade" data-tooltip="${tooltipDegrade}">${nbAbsents}</div>`;
                        } else {
                            // Mode indicateurs individuels — tooltip par couleur
                            const indicateurs = new Array(8).fill(null);
                            const nomsSalaries = new Array(8).fill(null);
                            const statutsIndicateurs = new Array(8).fill(null);
                            const periodesIndicateurs = new Array(8).fill(null);
                            const idsIndicateurs = new Array(8).fill(null);
                            const salarieIdsIndicateurs = new Array(8).fill(null);
                            absentsJour.forEach(abs => {
                                const position = positionsSalaries[abs.salarie_id];
                                if (position !== undefined && position < 8) {
                                    // Période réelle pour ce jour : 'matin' (matin seulement), 'apres-midi' (après-midi seulement), 'plein' sinon
                                    let periode = 'plein';
                                    if (dateISO === abs.date_debut && abs.debut_periode === 'apres-midi') periode = 'apres-midi';
                                    else if (dateISO === abs.date_fin && abs.fin_periode === 'midi') periode = 'matin';
                                    indicateurs[position] = couleursSalaries[abs.salarie_id];
                                    nomsSalaries[position] = `${abs.prenom} ${abs.nom}`;
                                    statutsIndicateurs[position] = abs.statut;
                                    periodesIndicateurs[position] = periode;
                                    idsIndicateurs[position] = abs.id;
                                    salarieIdsIndicateurs[position] = abs.salarie_id;
                                }
                            });

                            indicateurs.forEach((couleur, idx) => {
                                if (couleur) {
                                    const enAttente = statutsIndicateurs[idx] === 'en_attente';
                                    const classeAttente = enAttente ? ' en-attente' : '';
                                    const periode = periodesIndicateurs[idx];
                                    let suffixe = enAttente ? ' (en attente)' : '';
                                    if (periode === 'matin') suffixe = ' · matin' + suffixe;
                                    else if (periode === 'apres-midi') suffixe = ' · après-midi' + suffixe;
                                    // Demi-journées : dégradé vertical (matin coloré en haut, après-midi en bas)
                                    let bg = couleur;
                                    if (periode === 'matin') bg = `linear-gradient(to bottom, ${couleur} 50%, transparent 50%)`;
                                    else if (periode === 'apres-midi') bg = `linear-gradient(to top, ${couleur} 50%, transparent 50%)`;
                                    // Si en attente : ajouter data-absence-id + data-salarie-id pour permettre le clic vers la card + ouverture du calendrier
                                    const anneeAbs = new Date(dateISO).getFullYear();
                                    const dataAbs = enAttente
                                        ? ` data-absence-id="${idsIndicateurs[idx]}" data-salarie-id="${salarieIdsIndicateurs[idx]}" data-annee="${anneeAbs}"`
                                        : '';
                                    tableHTML += `<div class="indicateur-colonne actif${classeAttente}" style="background: ${bg};" data-tooltip="${nomsSalaries[idx]}${suffixe}"${dataAbs}></div>`;
                                } else {
                                    tableHTML += '<div class="indicateur-colonne"></div>';
                                }
                            });
                        }
                        
                        tableHTML += '</div>'; // fin indicateurs-wrapper
                        
                        // Ajouter le drapeau pour les jours fériés (à droite)
                        if (estFerie) {
                            tableHTML += '<span class="drapeau-ferie">🚩</span>';
                        }
                        
                        tableHTML += '</div>'; // fin jour-cell
                    
                    }
                    
                    tableHTML += '</td>';
                }
            }
            
            tableHTML += '</tr>';
        }
        
        tableHTML += '</tbody></table></div>';
        
        // Injecter dans le DOM
        container.innerHTML = legendeHTML + tableHTML;

        // Délégation : clic sur un indicateur d'une demande en attente
        // → bascule sur Validation + ouvre le calendrier du salarié + scroll vers la card
        container.querySelectorAll('.indicateur-colonne[data-absence-id]').forEach(el => {
            el.style.cursor = 'pointer';
            el.addEventListener('click', () => {
                const absenceId = el.dataset.absenceId;
                const salarieId = parseInt(el.dataset.salarieId, 10);
                const annee = parseInt(el.dataset.annee, 10);
                const btnHisto = document.querySelector('.nav-btn[data-section="historique"]');
                if (btnHisto) btnHisto.click();
                setTimeout(() => {
                    if (salarieId) ouvrirCalendrierSalarieHistorique(salarieId, annee, { skipScroll: true });
                    const card = document.querySelector(`.demande-card[data-kind="absence"][data-absence-id="${absenceId}"]`);
                    if (card) {
                        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        card.classList.add('demande-card-highlight');
                        setTimeout(() => card.classList.remove('demande-card-highlight'), 2000);
                    }
                }, 200);
            });
        });

    } catch (error) {
        console.error('Erreur chargement calendrier global:', error);
    }
}

// ========== JOURS FÉRIÉS ==========

// Navigation année fériés gérée par changerAnneeAdmin()

// Calcul de la date de Pâques (algorithme de Meeus/Jones/Butcher)
function calculerPaques(annee) {
    const a = annee % 19;
    const b = Math.floor(annee / 100);
    const c = annee % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mois = Math.floor((h + l - 7 * m + 114) / 31);
    const jour = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(annee, mois - 1, jour);
}

function getFeriesLegaux(annee) {
    const paques = calculerPaques(annee);
    const jourMs = 24 * 60 * 60 * 1000;
    const lundiPaques = new Date(paques.getTime() + 1 * jourMs);
    const lundiPentecote = new Date(paques.getTime() + 50 * jourMs);

    const fmt = (d) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const j = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${j}`;
    };

    return [
        { date: `${annee}-01-01`, libelle: "Jour de l'An" },
        { date: fmt(lundiPaques), libelle: 'Lundi de Pâques' },
        { date: `${annee}-05-01`, libelle: 'Fête du Travail' },
        { date: `${annee}-05-08`, libelle: 'Victoire 1945' },
        { date: fmt(lundiPentecote), libelle: 'Lundi de Pentecôte' },
        { date: `${annee}-07-14`, libelle: 'Fête Nationale' },
        { date: `${annee}-08-15`, libelle: 'Assomption' },
        { date: `${annee}-11-01`, libelle: 'Toussaint' },
        { date: `${annee}-11-11`, libelle: 'Armistice 1918' },
        { date: `${annee}-12-25`, libelle: 'Noël' }
    ];
}

async function genererFeriesLegaux(annee) {
    const legaux = getFeriesLegaux(annee);
    const existants = await window.api.getJoursFeries(annee);
    const datesExistantes = existants.map(f => f.date);
    let ajoutes = 0;

    for (const ferie of legaux) {
        if (!datesExistantes.includes(ferie.date)) {
            await window.api.addJourFerie({ date: ferie.date, libelle: ferie.libelle, annee });
            ajoutes++;
        }
    }
    return ajoutes;
}

async function chargerJoursFeries() {
    try {
        const annee = anneeFeries;
        const feries = await window.api.getJoursFeries(annee);
        const container = document.getElementById('listeFeries');

        if (feries.length === 0) {
            container.innerHTML = `
                <div class="feries-vide">
                    <p class="text-muted">Aucun jour férié enregistré pour ${annee}</p>
                    <button id="btnGenererFeries" class="btn-primary">
                        <i class="fa-solid fa-wand-magic-sparkles"></i> Générer les ${getFeriesLegaux(annee).length} fériés légaux
                    </button>
                </div>`;
            document.getElementById('btnGenererFeries').addEventListener('click', async () => {
                const btn = document.getElementById('btnGenererFeries');
                btn.disabled = true;
                btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Génération...';
                const nb = await genererFeriesLegaux(annee);
                chargerJoursFeries();
            });
            return;
        }

        container.innerHTML = feries.map(f => `
            <div class="ferie-item" data-id="${f.id}">
                <div class="ferie-date">${new Date(f.date + 'T00:00:00').toLocaleDateString('fr-FR', {
                    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
                })}</div>
                <div class="ferie-libelle">${f.libelle}</div>
                <button class="btn-supprimer-ferie" data-id="${f.id}" title="Supprimer">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        `).join('');

        container.querySelectorAll('.btn-supprimer-ferie').forEach(btn => {
            btn.addEventListener('click', async () => {
                const ok = await confirmModal({
                    titre: 'Supprimer le jour férié', message: 'Supprimer ce jour férié ?',
                    iconClass: 'fa-trash', confirmText: 'Supprimer', confirmClass: 'btn-danger'
                });
                if (!ok) return;
                try {
                    await window.api.deleteJourFerie(parseInt(btn.dataset.id));
                    chargerJoursFeries();
                } catch (err) {
                    console.error('Erreur suppression jour férié:', err);
                }
            });
        });

    } catch (error) {
        console.error('Erreur chargement jours fériés:', error);
    }
}

// Modale jours fériés
(function() {
    const modal  = document.getElementById('modalFerie');
    const form   = document.getElementById('formFerie');
    const erreur = document.getElementById('ferieMsgErreur');

    function ouvrirModal() {
        form.reset();
        erreur.style.display = 'none';
        modal.style.display = 'flex';
    }
    function fermerModal() {
        modal.style.display = 'none';
    }

    document.getElementById('btnAjouterFerie').addEventListener('click', ouvrirModal);
    document.getElementById('closeFerieModal').addEventListener('click', fermerModal);
    document.getElementById('btnAnnulerFerie').addEventListener('click', fermerModal);
    // Fermeture au clic extérieur désactivée

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const date    = document.getElementById('ferieDate').value;
        const libelle = document.getElementById('ferieLibelle').value.trim();

        if (!date || !libelle) return;

        const btn = document.getElementById('btnSauvegarderFerie');
        btn.disabled = true;
        erreur.style.display = 'none';

        try {
            await window.api.addJourFerie({ date, libelle, annee: anneeFeries });
            fermerModal();
            chargerJoursFeries();
        } catch (err) {
            erreur.textContent = 'Erreur : ' + (err.message || 'impossible d\'ajouter ce jour férié');
            erreur.style.display = 'block';
        } finally {
            btn.disabled = false;
        }
    });
})();

// ========== TABLE RTT ==========

async function chargerTableauRTT() {
    genererOptionsJours();
    await chargerConfigTraitements();
    initRTTParams();
    await chargerRTTAnnuels();
}

// ========== PARAMETRES RTT PAR ANNEE ==========

let rttParamsInit = false;
let rttCalcData = null; // Stocke les données du dernier calcul

function initRTTParams() {
    if (rttParamsInit) return;
    rttParamsInit = true;

    document.getElementById('rttAnnee').value = new Date().getFullYear();

    // Vérifier les fériés et rafraîchir le tableau quand l'année change
    async function verifierFeriesRTT() {
        const annee = parseInt(document.getElementById('rttAnnee').value);
        const warningEl = document.getElementById('rttWarningFeries');
        const btnCalc = document.getElementById('btnCalculerRTT');

        if (!annee || annee < 2022) {
            warningEl.style.display = 'none';
            document.getElementById('btnEnregistrerRTT').disabled = false;
            return;
        }

        // Lire la date de traitement depuis les selects de la tuile
        const moisTraitement = parseInt(document.getElementById('rttMois').value) || 6;

        // La période couvre annee et annee+1 (sauf si traitement en janvier)
        const anneesConcernees = moisTraitement === 1 ? [annee] : [annee, annee + 1];

        let anneesMissing = [];
        for (const a of anneesConcernees) {
            const feries = await window.api.getJoursFeries(a) || [];
            if (feries.length === 0) anneesMissing.push(a);
        }

        if (anneesMissing.length > 0) {
            warningEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Aucun jour férié renseigné pour ${anneesMissing.join(' et ')}. Ajoutez-les dans la page "Jours fériés" avant d'enregistrer.`;
            warningEl.style.display = 'block';
            document.getElementById('btnEnregistrerRTT').disabled = true;
        } else {
            warningEl.style.display = 'none';
            document.getElementById('btnEnregistrerRTT').disabled = false;
        }

        await chargerRTTAnnuels();
    }

    document.getElementById('rttAnnee').addEventListener('change', verifierFeriesRTT);
    document.getElementById('rttAnnee').addEventListener('input', verifierFeriesRTT);
    verifierFeriesRTT(); // vérifier au chargement

    // Bouton Calculer
    document.getElementById('btnCalculerRTT').addEventListener('click', async () => {
        const annee = parseInt(document.getElementById('rttAnnee').value);
        const cp = parseInt(document.getElementById('rttCPDeduire').value) || 25;
        const forfait = parseInt(document.getElementById('rttForfaitJours').value) || 218;

        if (!annee || annee < 2022) {
            toastAdmin('partial', 'Année invalide', 'Veuillez saisir une année valide (à partir de 2022).');
            return;
        }

        // Lire la date de traitement RTT depuis les selects de la tuile
        const jourTraitement = parseInt(document.getElementById('rttJour').value) || 1;
        const moisTraitement = parseInt(document.getElementById('rttMois').value) || 6;

        // Période de référence : date traitement N → veille date traitement N+1
        const debut = new Date(annee, moisTraitement - 1, jourTraitement);
        const finDate = new Date(annee + 1, moisTraitement - 1, jourTraitement);
        finDate.setDate(finDate.getDate() - 1);

        // Compter jours totaux et weekends
        let totalJours = 0;
        let weekends = 0;
        const d = new Date(debut);
        while (d <= finDate) {
            totalJours++;
            const dow = d.getDay();
            if (dow === 0 || dow === 6) weekends++;
            d.setDate(d.getDate() + 1);
        }

        // Récupérer les jours fériés de la DB
        let feries = [];
        try {
            const feriesN = await window.api.getJoursFeries(annee) || [];
            const feriesN1 = await window.api.getJoursFeries(annee + 1) || [];
            feries = [...feriesN, ...feriesN1];
        } catch (e) {
            console.error('Erreur chargement jours fériés:', e);
        }

        // Fériés dans la période et hors weekends
        let feriesHorsWE = 0;
        feries.forEach(f => {
            const dateF = new Date(f.date + 'T00:00:00');
            if (dateF >= debut && dateF <= finDate) {
                const dow = dateF.getDay();
                if (dow !== 0 && dow !== 6) feriesHorsWE++;
            }
        });

        // RTT = jours période - WE - fériés hors WE - CP - forfait jours
        const joursOuvres = totalJours - weekends - feriesHorsWE;
        const rtt = joursOuvres - cp - forfait;

        // Formater les dates pour l'affichage
        const moisNoms = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'août', 'sep', 'oct', 'nov', 'déc'];
        const debutLabel = `${jourTraitement} ${moisNoms[moisTraitement - 1]} ${annee}`;
        const finLabel = `${finDate.getDate()} ${moisNoms[finDate.getMonth()]} ${finDate.getFullYear()}`;

        // Formater les dates pour la DB
        const pad = n => String(n).padStart(2, '0');
        const dateDebutStr = `${annee}-${pad(moisTraitement)}-${pad(jourTraitement)}`;
        const dateFinStr = `${finDate.getFullYear()}-${pad(finDate.getMonth() + 1)}-${pad(finDate.getDate())}`;

        // Stocker pour l'enregistrement
        rttCalcData = {
            annee_debut: annee,
            date_debut: dateDebutStr,
            date_fin: dateFinStr,
            nb_jours_periode: totalJours,
            nb_jours_we: weekends,
            nb_jours_feries_hors_we: feriesHorsWE,
            nb_jours_travailles: forfait,
            nb_cp_a_deduire: cp,
            nb_rtt: rtt
        };

        // Afficher le détail
        document.getElementById('rttPeriodeLabel').textContent = `${debutLabel} → ${finLabel}`;
        document.getElementById('rttJoursPeriode').textContent = totalJours;
        document.getElementById('rttWeekends').textContent = weekends;
        document.getElementById('rttFeries').textContent = feriesHorsWE;
        document.getElementById('rttJoursOuvres').textContent = joursOuvres;
        document.getElementById('rttCPAffiche').textContent = cp;
        document.getElementById('rttForfaitAffiche').textContent = forfait;
        document.getElementById('rttCalcules').textContent = rtt + 'j';
        document.getElementById('rttDetailCalc').style.display = 'block';
        // Re-vérifier l'état du bouton Enregistrer
        await verifierFeriesRTT();
    });

    // Bouton Enregistrer
    document.getElementById('btnEnregistrerRTT').addEventListener('click', async () => {
        if (!rttCalcData) {
            toastAdmin('partial', 'RTT non calculés', 'Veuillez d\'abord calculer les RTT.');
            return;
        }

        try {
            await window.api.addRTTAnnuel(rttCalcData);
            await chargerRTTAnnuels();
            // Feedback
            const btn = document.getElementById('btnEnregistrerRTT');
            btn.innerHTML = '<i class="fa-solid fa-check"></i> Enregistré !';
            setTimeout(() => {
                btn.innerHTML = '<i class="fa-solid fa-save"></i> Enregistrer';
            }, 1500);
        } catch (error) {
            console.error('Erreur ajout RTT:', error);
            toastAdmin('error', 'Enregistrement impossible', messageErreurIpc(error));
        }
    });
}

async function chargerRTTAnnuels() {
    try {
        const rttList = await window.api.getRTTAnnuels();
        const tbody = document.getElementById('rttAnnuelsBody');
        const anneeFiltre = parseInt(document.getElementById('rttAnnee').value);

        const r = rttList ? rttList.find(x => x.annee_debut === anneeFiltre) : null;

        if (!r) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 20px; color: #999;">${anneeFiltre ? 'Aucun paramètre RTT pour ' + anneeFiltre : 'Saisissez une année'}</td></tr>`;
            return;
        }

        const isOldFormat = r.nb_rtt == null;
        const rtt = r.nb_rtt != null ? r.nb_rtt : '-';
        let periodeLabel = '-';
        if (r.date_debut && r.date_fin) {
            const deb = new Date(r.date_debut + 'T00:00:00');
            const fin = new Date(r.date_fin + 'T00:00:00');
            const opts = { day: 'numeric', month: 'short', year: 'numeric' };
            periodeLabel = `${deb.toLocaleDateString('fr-FR', opts)} → ${fin.toLocaleDateString('fr-FR', opts)}`;
        }
        const joursOuvres = (r.nb_jours_periode != null && r.nb_jours_we != null)
            ? r.nb_jours_periode - r.nb_jours_we - (r.nb_jours_feries_hors_we || 0)
            : '-';
        const oldWarning = isOldFormat ? ' <small style="color: var(--orange);" title="Recalculer pour mettre à jour">⚠</small>' : '';
        tbody.innerHTML = `
            <tr${isOldFormat ? ' style="opacity: 0.6;"' : ''}>
                <td><strong>${r.annee_debut}</strong>${oldWarning}</td>
                <td>${periodeLabel}</td>
                <td>${joursOuvres}</td>
                <td>${r.nb_jours_feries_hors_we != null ? r.nb_jours_feries_hors_we : '-'}</td>
                <td>${r.nb_cp_a_deduire || 25}</td>
                <td>${r.nb_jours_travailles || '-'}</td>
                <td><strong class="rtt-recap-value">${isOldFormat ? '-' : rtt + 'j'}</strong></td>
            </tr>
        `;
    } catch (error) {
        console.error('Erreur chargement RTT annuels:', error);
    }
}

// ========== GESTION MODALE SALARIÉ ==========

const modal = document.getElementById('modalSalarie');
const modalTitle = document.getElementById('modalTitle');
const formSalarie = document.getElementById('formSalarie');
let editingSalarieId = null;

// Ouvrir la modale pour ajouter
document.getElementById('btnAjouterSalarie').addEventListener('click', () => {
    editingSalarieId = null;
    modalTitle.textContent = 'Ajouter un salarié';
    formSalarie.reset();
    document.getElementById('salarieId').value = '';
    document.getElementById('en_arret_maladie').checked = false;
    document.getElementById('date_arret_maladie').value = '';
    document.getElementById('dateArretGroup').style.display = 'none';
    modal.style.display = 'flex';
});

// Fermer la modale
document.getElementById('closeModal').addEventListener('click', () => {
    modal.style.display = 'none';
});

document.getElementById('cancelModal').addEventListener('click', () => {
    modal.style.display = 'none';
});

// Fermeture au clic extérieur désactivée

// Toggle affichage date arrêt maladie
document.getElementById('en_arret_maladie').addEventListener('change', function() {
    const dateGroup = document.getElementById('dateArretGroup');
    const label = document.getElementById('labelDateArret');
    const dateInput = document.getElementById('date_arret_maladie');

    if (editingSalarieId) {
        // En mode édition : toujours demander la date (arrêt OU reprise)
        dateGroup.style.display = '';
        dateInput.value = '';
        label.textContent = this.checked ? "Date de début d'arrêt *" : 'Date de reprise *';
    } else {
        // En mode création : seulement si coché
        dateGroup.style.display = this.checked ? '' : 'none';
        label.textContent = "Date de début d'arrêt *";
        if (!this.checked) dateInput.value = '';
    }
});

// Soumission du formulaire
formSalarie.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const errorMsg = document.getElementById('errorModalMessage');
    const successMsg = document.getElementById('successModalMessage');
    
    errorMsg.classList.remove('show');
    successMsg.classList.remove('show');
    
    const enArret = document.getElementById('en_arret_maladie').checked ? 1 : 0;
    const dateArret = document.getElementById('date_arret_maladie').value;

    // Validation : la date est obligatoire si on change le statut arrêt
    if (editingSalarieId) {
        // En édition : date obligatoire si le statut a changé
        const dateGroup = document.getElementById('dateArretGroup');
        if (dateGroup.style.display !== 'none' && !dateArret) {
            const errorMsg2 = document.getElementById('errorModalMessage');
            errorMsg2.textContent = enArret ? 'La date de début d\'arrêt est obligatoire' : 'La date de reprise est obligatoire';
            errorMsg2.classList.add('show');
            return;
        }
    } else {
        // En création : date obligatoire seulement si en arrêt
        if (enArret && !dateArret) {
            const errorMsg2 = document.getElementById('errorModalMessage');
            errorMsg2.textContent = 'La date de début d\'arrêt est obligatoire';
            errorMsg2.classList.add('show');
            return;
        }
    }

    const salarieData = {
        nom: document.getElementById('nom').value.trim(),
        prenom: document.getElementById('prenom').value.trim(),
        email: document.getElementById('email').value.trim(),
        date_embauche: document.getElementById('date_embauche').value,
        type_contrat: document.getElementById('type_contrat').value,
        a_droit_rtt: document.getElementById('a_droit_rtt').checked ? 1 : 0,
        a_droit_recup: document.getElementById('a_droit_recup').checked ? 1 : 0,
        en_arret_maladie: enArret,
        date_arret_maladie: dateArret || null
    };
    
    try {
        let result;
        if (editingSalarieId) {
            // Modification
            result = await window.api.updateSalarie(editingSalarieId, salarieData);
        } else {
            // Création
            result = await window.api.createSalarie(salarieData);
        }

        if (result && result.success === false) {
            errorMsg.textContent = result.message || 'Erreur lors de l\'enregistrement';
            errorMsg.classList.add('show');
            return;
        }

        successMsg.textContent = editingSalarieId ? 'Salarié modifié avec succès !' : 'Salarié créé avec succès !';
        successMsg.classList.add('show');
        setTimeout(() => { successMsg.classList.remove('show'); }, 3000);

        // Recharger la liste
        await chargerSalaries();

        // Si c'est l'admin connecté qui a été modifié, rafraîchir ses soldes et le formulaire
        if (editingSalarieId === user.id) {
            await loadSoldesAdmin();
            await initFormAbsenceAdmin();
        }

        // Fermer après 1 seconde
        setTimeout(() => {
            modal.style.display = 'none';
        }, 1000);

    } catch (error) {
        console.error('Erreur:', error);
        errorMsg.textContent = 'Erreur lors de l\'enregistrement';
        errorMsg.classList.add('show');
    }
});

// Fonction pour ouvrir la modale en mode édition
window.editSalarie = async (salarieId) => {
    try {
        const salarie = await window.api.getSalarie(salarieId);
        
        editingSalarieId = salarieId;
        modalTitle.textContent = 'Modifier le salarié';
        
        document.getElementById('salarieId').value = salarieId;
        document.getElementById('nom').value = salarie.nom;
        document.getElementById('prenom').value = salarie.prenom;
        document.getElementById('email').value = salarie.email;
        document.getElementById('date_embauche').value = salarie.date_embauche;
        document.getElementById('type_contrat').value = salarie.type_contrat;
        document.getElementById('a_droit_rtt').checked = salarie.a_droit_rtt === 1;
        document.getElementById('a_droit_recup').checked = salarie.a_droit_recup === 1;
        document.getElementById('en_arret_maladie').checked = salarie.en_arret_maladie === 1;
        document.getElementById('date_arret_maladie').value = '';
        document.getElementById('dateArretGroup').style.display = 'none';
        document.getElementById('labelDateArret').textContent = "Date de début d'arrêt *";
        
        modal.style.display = 'flex';
    } catch (error) {
        console.error('Erreur chargement salarié:', error);
    }
};

// Fonction pour désactiver un salarié
window.deactivateSalarie = async (salarieId, nom, prenom) => {
    const ok = await confirmModal({
        titre: 'Désactiver le salarié',
        message: `Êtes-vous sûr de vouloir désactiver ${prenom} ${nom} ?\n\nLe salarié ne pourra plus se connecter mais son historique sera conservé.`,
        iconClass: 'fa-user-slash', confirmText: 'Désactiver', confirmClass: 'btn-danger'
    });
    if (ok) {
        try {
            await window.api.deactivateSalarie(salarieId);
            await chargerSalaries();
            toastAdmin('success', 'Salarié désactivé', `${prenom} ${nom} a été désactivé.`);
        } catch (error) {
            console.error('Erreur désactivation:', error);
            toastAdmin('error', 'Désactivation impossible', messageErreurIpc(error));
        }
    }
};

// Fonction pour réinitialiser le mot de passe
window.resetPassword = async (salarieId, nom, prenom) => {
    const ok = await confirmModal({
        titre: 'Réinitialiser le mot de passe',
        message: `Réinitialiser le mot de passe de ${prenom} ${nom} ?\n\nLe salarié devra créer un nouveau mot de passe à sa prochaine connexion.`,
        iconClass: 'fa-key', confirmText: 'Réinitialiser'
    });
    if (ok) {
        try {
            await window.api.resetPassword(salarieId);
            toastAdmin('success', 'Mot de passe réinitialisé', `${prenom} ${nom} choisira un nouveau mot de passe à sa prochaine connexion.`);
        } catch (error) {
            console.error('Erreur réinitialisation:', error);
            toastAdmin('error', 'Réinitialisation impossible', messageErreurIpc(error));
        }
    }
};

// ========== AUTRES BOUTONS ==========

// Bouton "Ajouter" géré par la modale initialisée dans la section JOURS FÉRIÉS

// Bouton déconnexion
document.getElementById('logoutBtn').addEventListener('click', async () => {
    if (window._pollingIntervalId) {
        clearInterval(window._pollingIntervalId);
        window._pollingIntervalId = null;
    }
    sessionStorage.removeItem('user');
    await window.api.navigateTo('login.html');
});

// ========== AIDE (modale "?" du header) ==========
(function initAide() {
    const btnAide = document.getElementById('btnAide');
    const modal = document.getElementById('modalAide');
    const closeBtn = document.getElementById('closeModalAide');
    const listEl = document.getElementById('aideList');
    const contentEl = document.getElementById('aideContent');
    if (!btnAide || !modal || !window.AIDE_DATA) return;

    let currentId = null;

    function rendreListe() {
        listEl.innerHTML = window.AIDE_DATA.map(fiche => `
            <li>
                <button class="aide-list-item${fiche.id === currentId ? ' active' : ''}" data-id="${fiche.id}">
                    ${fiche.titre}
                </button>
            </li>
        `).join('');
        listEl.querySelectorAll('.aide-list-item').forEach(btn => {
            btn.addEventListener('click', () => selectionnerFiche(btn.dataset.id));
        });
    }

    function selectionnerFiche(id) {
        const fiche = window.AIDE_DATA.find(f => f.id === id);
        if (!fiche) return;
        currentId = id;
        contentEl.innerHTML = fiche.contenu;
        contentEl.scrollTop = 0;
        listEl.querySelectorAll('.aide-list-item').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.id === id);
        });
    }

    function ouvrir() {
        rendreListe();
        if (!currentId && window.AIDE_DATA.length > 0) {
            selectionnerFiche(window.AIDE_DATA[0].id);
        }
        modal.style.display = 'flex';
    }

    function fermer() {
        modal.style.display = 'none';
    }

    btnAide.addEventListener('click', ouvrir);
    closeBtn.addEventListener('click', fermer);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.style.display === 'flex') fermer();
    });
})();

// ========== SECTION MES CONGÉS (reprise du dashboard user) ==========
let joursFeriesUser = [];
let absencesUser = [];
let heuresRecupPoseesUser = []; // saisies hsup négatives à afficher sur le calendrier admin Mes Congés
let hasChevauchementAdmin = false;

async function initMesConges() {
    await loadSoldesAdmin();
    await initFormAbsenceAdmin();
    await chargerCalendrierUser();
    await afficherHistoriqueAdmin();
    // Navigation année gérée par changerAnneeAdmin() dans la topbar
}

// Charger les soldes de l'admin
async function loadSoldesAdmin() {
    try {
        const soldes = await window.api.getSoldes(user.id, anneeActuelle);
        const salarie = await window.api.getSalarie(user.id);
        const pending = await window.api.getEnAttenteParSalarie(user.id, anneeActuelle);

        if (soldes) {
            function appliquerEtatSolde(tuile, valeur) {
                if (!tuile) return;
                tuile.classList.remove('solde-positif', 'solde-zero', 'solde-negatif', 'sans-droit');
                if (valeur > 0) tuile.classList.add('solde-positif');
                else if (valeur === 0) tuile.classList.add('solde-zero');
                else tuile.classList.add('solde-negatif');
            }

            function afficherPending(el, valeur, unite = 'j') {
                if (!el) return;
                if (valeur > 0) {
                    const txt = valeur % 1 === 0 ? valeur : valeur.toFixed(2);
                    el.textContent = `(-${txt}${unite} en attente)`;
                    el.classList.add('has-pending');
                } else {
                    el.textContent = '';
                    el.classList.remove('has-pending');
                }
            }

            document.getElementById('solde-cp-n1-user').textContent = soldes.cp_n1.toFixed(2) + 'j';
            document.getElementById('solde-cp-n-user').textContent = soldes.cp_n.toFixed(2) + 'j';
            appliquerEtatSolde(document.querySelector('#mes-conges-section .solde-card-compact.cp-n1'), soldes.cp_n1);
            appliquerEtatSolde(document.querySelector('#mes-conges-section .solde-card-compact.cp-n'), soldes.cp_n);

            // Pending CP : répartition N-1 puis N
            const cpPending = (pending && pending.cp) || 0;
            const cpN1Pending = Math.min(Math.max(soldes.cp_n1, 0), cpPending);
            const cpNPending = Math.max(0, cpPending - cpN1Pending);
            afficherPending(document.getElementById('solde-cp-n1-user-pending'), cpN1Pending);
            afficherPending(document.getElementById('solde-cp-n-user-pending'), cpNPending);

            // RTT
            const tuileRTT = document.querySelector('#mes-conges-section .solde-card-compact.rtt');
            const pendingRTTEl = document.getElementById('solde-rtt-user-pending');
            if (salarie.a_droit_rtt === 1) {
                document.getElementById('solde-rtt-user').textContent = soldes.rtt.toFixed(2) + 'j';
                appliquerEtatSolde(tuileRTT, soldes.rtt);
                afficherPending(pendingRTTEl, (pending && pending.rtt) || 0);
            } else {
                document.getElementById('solde-rtt-user').textContent = 'N/A';
                if (tuileRTT) {
                    tuileRTT.classList.remove('solde-positif', 'solde-zero', 'solde-negatif');
                    tuileRTT.classList.add('sans-droit');
                }
                afficherPending(pendingRTTEl, 0);
            }

            // Récup
            const tuileRecup = document.querySelector('#mes-conges-section .solde-card-compact.recup');
            const pendingRecupEl = document.getElementById('solde-recup-user-pending');
            if (salarie.a_droit_recup === 1) {
                const recupJours = (soldes.recup_heures / 7).toFixed(2);
                document.getElementById('solde-recup-user').innerHTML =
                    `${soldes.recup_heures.toFixed(2)}h<p>(${recupJours}j)</p>`;
                appliquerEtatSolde(tuileRecup, soldes.recup_heures);
                afficherPending(pendingRecupEl, (pending && pending.recup_heures) || 0, 'h');
            } else {
                document.getElementById('solde-recup-user').textContent = 'N/A';
                if (tuileRecup) {
                    tuileRecup.classList.remove('solde-positif', 'solde-zero', 'solde-negatif');
                    tuileRecup.classList.add('sans-droit');
                }
                afficherPending(pendingRecupEl, 0);
            }
        }
        
        // Afficher le bouton heures sup si le salarié a droit récup
        const btnHeuresSup = document.getElementById('btnAjouterHeuresSup');
        if (btnHeuresSup && salarie && salarie.a_droit_recup === 1) {
            btnHeuresSup.style.display = 'block';
        } else if (btnHeuresSup) {
            btnHeuresSup.style.display = 'none';
        }
        
    } catch (error) {
        console.error('Erreur chargement soldes:', error);
    }
}

// ========== WORKFLOW VALIDATION — DEMANDES EN ATTENTE (admin) ==========

let _demandesEnAttenteCache = [];

let _heuresSupEnAttenteCache = [];

async function loadDemandesEnAttente() {
    try {
        const [demandes, hsupDemandes] = await Promise.all([
            window.api.getAbsencesEnAttente(),
            window.api.getHeuresSupEnAttente()
        ]);
        _demandesEnAttenteCache = demandes;
        _heuresSupEnAttenteCache = hsupDemandes;
        const bandeau = document.getElementById('bandeauDemandesAttente');
        const liste = document.getElementById('listeDemandesAttente');
        const nbEl = document.getElementById('nbDemandesAttente');
        const badge = document.getElementById('navBadgeDemandes');

        const count = demandes.length + hsupDemandes.length;
        if (nbEl) nbEl.textContent = count;
        if (badge) {
            if (count > 0) {
                badge.textContent = count;
                badge.style.display = 'inline-flex';
            } else {
                badge.style.display = 'none';
            }
        }

        if (!bandeau || !liste) return;

        if (count === 0) {
            bandeau.style.display = 'none';
            return;
        }
        bandeau.style.display = 'block';

        const fmtDate = (d) => d.split('-').reverse().slice(0, 2).join('/');
        const labelsType = { CP: 'CP', CP_N: 'CP', CP_N1: 'CP', RTT: 'RTT', RECUP: 'Récup', MALADIE: 'Maladie' };

        const cardsAbsences = demandes.map(d => {
            const dureeStr = (d.type === 'RECUP' && !d.duree_jours) ? `${d.duree_heures}h` : `${(d.duree_jours || 0).toFixed(2)}j`;
            const periode = d.date_debut === d.date_fin ? fmtDate(d.date_debut) : `${fmtDate(d.date_debut)} → ${fmtDate(d.date_fin)}`;
            const commentaire = d.commentaire
                ? `<div class="demande-card-commentaire" title="${escapeHtml(d.commentaire)}">« ${escapeHtml(d.commentaire)} »</div>`
                : '';
            return `
                <div class="demande-card type-${d.type}" data-kind="absence" data-absence-id="${d.id}" data-salarie-id="${d.salarie_id}" data-annee="${new Date(d.date_debut).getFullYear()}" title="Voir dans le calendrier du salarié">
                    <div class="demande-card-info">
                        <div class="demande-card-salarie">${escapeHtml(d.prenom)} ${escapeHtml(d.nom)}</div>
                        <div class="demande-card-details">${labelsType[d.type] || d.type} · ${periode} · ${dureeStr}</div>
                        ${commentaire}
                    </div>
                    <div class="demande-card-actions">
                        <button class="btn-valider-demande" data-kind="absence" data-id="${d.id}" title="Valider">
                            <i class="fa-solid fa-check"></i> Valider
                        </button>
                        <button class="btn-refuser-demande" data-kind="absence" data-id="${d.id}" title="Refuser">
                            <i class="fa-solid fa-xmark"></i> Refuser
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        const cardsHsup = hsupDemandes.map(h => {
            const heuresAbs = Math.abs(Number(h.heures));
            const dateStr = fmtDate(h.date);
            const annee = new Date(h.date).getFullYear();
            const commentaire = h.commentaire
                ? `<div class="demande-card-commentaire" title="${escapeHtml(h.commentaire)}">« ${escapeHtml(h.commentaire)} »</div>`
                : '';
            return `
                <div class="demande-card type-RECUP" data-kind="hsup" data-hsup-id="${h.id}" data-salarie-id="${h.salarie_id}" data-annee="${annee}" title="Voir dans le calendrier du salarié">
                    <div class="demande-card-info">
                        <div class="demande-card-salarie">${escapeHtml(h.prenom)} ${escapeHtml(h.nom)}</div>
                        <div class="demande-card-details">Récup · ${dateStr} · ${heuresAbs}h</div>
                        ${commentaire}
                    </div>
                    <div class="demande-card-actions">
                        <button class="btn-valider-demande" data-kind="hsup" data-id="${h.id}" title="Valider">
                            <i class="fa-solid fa-check"></i> Valider
                        </button>
                        <button class="btn-refuser-demande" data-kind="hsup" data-id="${h.id}" title="Refuser">
                            <i class="fa-solid fa-xmark"></i> Refuser
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        liste.innerHTML = cardsAbsences + cardsHsup;

        // Clic sur n'importe quelle card → ouvre le calendrier du salarié à l'année concernée
        liste.querySelectorAll('.demande-card').forEach(card => {
            card.addEventListener('click', () => {
                const salarieId = parseInt(card.dataset.salarieId, 10);
                const annee = parseInt(card.dataset.annee, 10);
                ouvrirCalendrierSalarieHistorique(salarieId, annee);
            });
        });

        // Boutons Valider / Refuser
        liste.querySelectorAll('.btn-valider-demande').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.id, 10);
                if (btn.dataset.kind === 'hsup') validerDemandeHeureSup(id);
                else validerDemande(id);
            });
        });
        liste.querySelectorAll('.btn-refuser-demande').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.id, 10);
                if (btn.dataset.kind === 'hsup') refuserDemandeHeureSup(id);
                else refuserDemande(id);
            });
        });
    } catch (err) {
        console.error('Erreur chargement demandes en attente:', err);
    }
}

async function validerDemandeHeureSup(id) {
    const demande = (_heuresSupEnAttenteCache || []).find(h => h.id === id);
    const info = demande
        ? `<strong>${escapeHtml(demande.prenom)} ${escapeHtml(demande.nom)}</strong><br>Récup · ${new Date(demande.date).toLocaleDateString('fr-FR')} · ${Math.abs(Number(demande.heures))}h`
        : null;
    const ok = await confirmModal({
        titre: 'Valider la demande',
        info,
        message: 'Confirmer la validation de cette demande de récup ?',
        iconClass: 'fa-circle-check',
        confirmText: 'Valider',
        confirmClass: 'btn-success'
    });
    if (!ok) return;

    const btn = document.querySelector(`.btn-valider-demande[data-kind="hsup"][data-id="${id}"]`);
    const btnRefuser = document.querySelector(`.btn-refuser-demande[data-kind="hsup"][data-id="${id}"]`);
    if (btn) btn.disabled = true;
    if (btnRefuser) btnRefuser.disabled = true;

    try {
        await window.api.validerHeureSup({ id, adminId: user.id });
        afficherNotificationPersistante('success', 'Demande validée', 'La saisie de récup a été validée.', 3000, undefined, undefined, true);
        await loadDemandesEnAttente();
        await loadSoldesAdmin();
    } catch (e) {
        console.error('Erreur validation demande hsup:', e);
        afficherNotificationPersistante('error', 'Erreur', e.message || 'Validation impossible.');
        if (btn) btn.disabled = false;
        if (btnRefuser) btnRefuser.disabled = false;
    }
}

async function refuserDemandeHeureSup(id) {
    const demande = (_heuresSupEnAttenteCache || []).find(h => h.id === id);
    const info = demande
        ? `<strong>${escapeHtml(demande.prenom)} ${escapeHtml(demande.nom)}</strong><br>Récup · ${new Date(demande.date).toLocaleDateString('fr-FR')} · ${Math.abs(Number(demande.heures))}h`
        : null;
    const ok = await confirmModal({
        titre: 'Refuser la demande',
        info,
        message: 'Confirmer le refus de cette demande de récup ?',
        iconClass: 'fa-circle-xmark',
        confirmText: 'Refuser',
        confirmClass: 'btn-danger'
    });
    if (!ok) return;

    const btn = document.querySelector(`.btn-valider-demande[data-kind="hsup"][data-id="${id}"]`);
    const btnRefuser = document.querySelector(`.btn-refuser-demande[data-kind="hsup"][data-id="${id}"]`);
    if (btn) btn.disabled = true;
    if (btnRefuser) btnRefuser.disabled = true;

    try {
        await window.api.refuserHeureSup({ id, adminId: user.id });
        afficherNotificationPersistante('success', 'Demande refusée', 'Le refus a été enregistré.', 3000, undefined, undefined, true);
        await loadDemandesEnAttente();
    } catch (e) {
        console.error('Erreur refus demande hsup:', e);
        afficherNotificationPersistante('error', 'Erreur', e.message || 'Refus impossible.');
        if (btn) btn.disabled = false;
        if (btnRefuser) btnRefuser.disabled = false;
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Modale de confirmation jolie réutilisable. Retourne une promise true/false.
// Options : { titre, message, info?, iconClass?, confirmText?, confirmClass?, cancelText? }
// hideCancel : une seule action (« OK ») → sert de remplaçant à alert() (cf. alerteModal).
// Les dialogues natifs alert()/confirm() sont BANNIS : sous Windows, Electron peut perdre
// le focus clavier après leur fermeture (champs de saisie inutilisables jusqu'à un Alt+Tab).
function confirmModal({ titre, message, info, iconClass, confirmText, confirmClass, cancelText, hideCancel }) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal modal-premier-plan';
        overlay.style.display = 'flex';
        overlay.innerHTML = `
            <div class="modal-content" style="max-width: 440px;">
                <div class="modal-header">
                    <h3><i class="fa-solid ${iconClass || 'fa-circle-question'}"></i> ${escapeHtml(titre)}</h3>
                    <button class="close-modal js-close"><i class="fa-solid fa-times"></i></button>
                </div>
                <div class="modal-body">
                    ${info ? `<p class="info-refus-demande">${info}</p>` : ''}
                    <p class="texte-refus-demande">${escapeHtml(message)}</p>
                </div>
                <div class="modal-footer">
                    ${hideCancel ? '' : `<button class="btn-secondary js-cancel">${escapeHtml(cancelText || 'Annuler')}</button>`}
                    <button class="${confirmClass || 'btn-primary'} js-confirm">${escapeHtml(confirmText || 'Confirmer')}</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        const close = (result) => {
            overlay.remove();
            resolve(result);
        };
        overlay.querySelector('.js-close').addEventListener('click', () => close(false));
        if (!hideCancel) overlay.querySelector('.js-cancel').addEventListener('click', () => close(false));
        overlay.querySelector('.js-confirm').addEventListener('click', () => close(true));
        overlay.querySelector('.js-confirm').focus();
    });
}

// Remplaçant d'alert() : modale à un bouton, au-dessus de tout (y compris DB Browser / import).
function alerteModal(titre, message, type = 'error') {
    return confirmModal({
        titre, message, hideCancel: true, confirmText: 'OK',
        iconClass: type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-info'
    });
}

// Retour d'information léger (toast) — type : 'success' | 'error' | 'partial' (orange)
function toastAdmin(type, titre, message) {
    afficherNotificationPersistante(type, titre, message, type === 'error' ? 8000 : 4000, undefined, undefined, true);
}

function ouvrirCalendrierSalarieHistorique(salarieId, annee, options) {
    if (!salarieId) return;
    salarieHistoriqueSelectionne = salarieId;
    if (typeof annee === 'number' && !isNaN(annee)) {
        anneeHistorique = annee;
        updateYearNavDisplay();
    }
    const select = document.getElementById('selectSalarieHistorique');
    if (select) select.value = String(salarieId);
    chargerCalendrierHistorique();
    // Scroll vers le calendrier (sauf si options.skipScroll = true, par exemple quand on veut garder le focus sur la card)
    if (options && options.skipScroll) return;
    const calendrierDiv = document.getElementById('calendrierHistorique');
    if (calendrierDiv) {
        setTimeout(() => calendrierDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 100);
    }
}

// Message lisible d'une erreur IPC : retire le préfixe Electron
// « Error invoking remote method 'x': Error: » et le marqueur [RESEAU] de utils-db.js.
function messageErreurIpc(err) {
    return String((err && err.message) || err || 'Erreur inconnue')
        .replace(/^Error invoking remote method '[^']*':\s*/, '')
        .replace(/^(Error|LibsqlError):\s*/, '')
        .replace(/^\[RESEAU\]\s*/, '');
}

async function validerDemande(absenceId) {
    const btn = document.querySelector(`.btn-valider-demande[data-id="${absenceId}"]`);
    const btnRefuser = document.querySelector(`.btn-refuser-demande[data-id="${absenceId}"]`);
    if (btn) btn.disabled = true;
    if (btnRefuser) btnRefuser.disabled = true;

    const demande = _demandesEnAttenteCache.find(d => d.id === absenceId);

    try {
        await window.api.validerAbsence(absenceId, user.id);
        afficherNotificationPersistante('success', 'Demande validée', 'La validation a bien été enregistrée.', 3000, undefined, undefined, true);

        // Génération du PDF officiel : enregistrement OneDrive auto + mention valideur
        if (demande) {
            try {
                const annee = new Date(demande.date_debut).getFullYear();
                const soldesAJour = await window.api.getSoldes(demande.salarie_id, annee);
                const pdfResult = await window.api.genererPDF({
                    salarie: { nom: demande.nom, prenom: demande.prenom, role: 'user' },
                    absence: {
                        type: demande.type,
                        date_debut: demande.date_debut,
                        date_fin: demande.date_fin,
                        duree_jours: demande.duree_jours,
                        duree_heures: demande.duree_heures,
                        commentaire: demande.commentaire || null
                    },
                    soldes: {
                        cp_n1: soldesAJour ? soldesAJour.cp_n1 : 0,
                        cp_n: soldesAJour ? soldesAJour.cp_n : 0,
                        rtt: soldesAJour ? soldesAJour.rtt : 0,
                        recup_heures: soldesAJour ? soldesAJour.recup_heures : 0
                    },
                    valideur: { nom: user.nom, prenom: user.prenom },
                    mode: 'auto'
                });
                if (pdfResult && pdfResult.savedPath) {
                    afficherNotificationPersistante('success', 'Document enregistré avec succès', pdfResult.fileName, 4000);
                }
            } catch (pdfErr) {
                console.error('Erreur génération PDF après validation:', pdfErr);
            }

            // Sync calendrier Outlook côté admin retirée à partir de v1.2 :
            // l'admin ne reçoit plus l'event dans son calendrier quand il valide pour
            // quelqu'un d'autre. Le salarié, lui, a reçu son ICS au moment de la pose.
        }

        await loadDemandesEnAttente();
        // Rafraîchir le calendrier historique si un salarié est sélectionné
        if (salarieHistoriqueSelectionne) await chargerCalendrierHistorique();
    } catch (err) {
        console.error('Erreur validation demande:', err);
        afficherNotificationPersistante('error', 'Validation impossible', messageErreurIpc(err), 8000, undefined, undefined, true);
        if (btn) btn.disabled = false;
        if (btnRefuser) btnRefuser.disabled = false;
        // Ne jamais laisser une carte périmée à l'écran (demande retirée par le salarié, etc.)
        try { await loadDemandesEnAttente(); } catch (e) { console.error(e); }
    }
}

let _refusDemandeEnCours = null;

function refuserDemande(absenceId) {
    const btn = document.querySelector(`.btn-refuser-demande[data-id="${absenceId}"]`);
    const card = btn ? btn.closest('.demande-card') : null;
    const salarie = card ? card.querySelector('.demande-card-salarie')?.textContent.trim() : '';
    const details = card ? card.querySelector('.demande-card-details')?.textContent.trim() : '';

    _refusDemandeEnCours = absenceId;
    const info = document.getElementById('infoRefusDemande');
    if (info) info.innerHTML = `<strong>${escapeHtml(salarie)}</strong><br>${escapeHtml(details)}`;
    // Reset systématique de la textarea motif (évite de garder le motif d'un refus précédent)
    const motifEl = document.getElementById('motifRefusDemande');
    if (motifEl) motifEl.value = '';
    document.getElementById('modalRefusDemande').style.display = 'flex';
    // Curseur placé d'office dans le motif : l'admin peut taper directement, même si un
    // élément gênait le clic (signalement LCE déc. 2026 : champ « inaccessible »).
    if (motifEl) setTimeout(() => motifEl.focus(), 50);
}

function fermerModalRefusDemande() {
    document.getElementById('modalRefusDemande').style.display = 'none';
    _refusDemandeEnCours = null;
}

async function confirmerRefusDemande() {
    const absenceId = _refusDemandeEnCours;
    if (!absenceId) return;

    const btnConfirmer = document.getElementById('btnConfirmerRefusDemande');
    const btnAnnuler = document.getElementById('btnAnnulerRefusDemande');
    btnConfirmer.disabled = true;
    btnAnnuler.disabled = true;

    try {
        const motifEl = document.getElementById('motifRefusDemande');
        const motif = motifEl ? motifEl.value.trim() : '';
        await window.api.refuserAbsence(absenceId, user.id, motif);
        fermerModalRefusDemande();
        afficherNotificationPersistante('success', 'Demande refusée', 'Le refus a bien été enregistré.', 3000, undefined, undefined, true);
        await loadDemandesEnAttente();
        if (salarieHistoriqueSelectionne) await chargerCalendrierHistorique();
    } catch (err) {
        console.error('Erreur refus demande:', err);
        fermerModalRefusDemande();  // sinon le toast d'erreur resterait sous la modale (premier plan)
        afficherNotificationPersistante('error', 'Refus impossible', messageErreurIpc(err), 8000, undefined, undefined, true);
        try { await loadDemandesEnAttente(); } catch (e) { console.error(e); }
    } finally {
        btnConfirmer.disabled = false;
        btnAnnuler.disabled = false;
    }
}

// Listeners modale refus (attachés une seule fois)
(function initModaleRefusDemande() {
    const closeBtn = document.getElementById('closeModalRefusDemande');
    const cancelBtn = document.getElementById('btnAnnulerRefusDemande');
    const confirmBtn = document.getElementById('btnConfirmerRefusDemande');
    if (closeBtn) closeBtn.addEventListener('click', fermerModalRefusDemande);
    if (cancelBtn) cancelBtn.addEventListener('click', fermerModalRefusDemande);
    if (confirmBtn) confirmBtn.addEventListener('click', confirmerRefusDemande);
})();

// Toggle collapse de la bandeau
(function initBandeauDemandes() {
    const btn = document.getElementById('btnToggleDemandesAttente');
    const liste = document.getElementById('listeDemandesAttente');
    if (!btn || !liste) return;
    btn.addEventListener('click', () => {
        const collapsed = liste.classList.toggle('hidden');
        btn.classList.toggle('collapsed', collapsed);
    });
})();

async function chargerJoursFeriesUser() {
    try {
        joursFeriesUser = await window.api.getJoursFeries(anneeActuelle);
    } catch (error) {
        console.error('Erreur chargement jours fériés:', error);
        joursFeriesUser = [];
    }
}

async function chargerAbsencesUser() {
    try {
        absencesUser = await window.api.getAbsences(user.id);  // ← AJOUTE cette ligne !
        absencesUser = absencesUser.filter(abs => {
            const anneeDebut = new Date(abs.date_debut).getFullYear();
            const anneeFin = new Date(abs.date_fin).getFullYear();
            return anneeDebut === anneeActuelle || anneeFin === anneeActuelle;
        });
        // Charger aussi les heures de récup posées (saisies hsup négatives, statut != refuse)
        try {
            const allHsup = await window.api.getHeuresSup(user.id);
            heuresRecupPoseesUser = allHsup.filter(h => Number(h.heures) < 0);
        } catch (e) { heuresRecupPoseesUser = []; }
    } catch (error) {
        console.error('Erreur chargement absences:', error);
        absencesUser = [];
        heuresRecupPoseesUser = [];
    }
}

// Date du jour au format ISO local (AAAA-MM-JJ) — sert à mettre en évidence le jour J
// et le mois en cours dans les calendriers « Mes Congés » et « Calendrier général ».
function isoAujourdhui() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function estMoisCourant(annee, mois) {
    const d = new Date();
    return annee === d.getFullYear() && mois === d.getMonth();
}

function genererCalendrierUser() {
    const calendrierContainer = document.getElementById('calendrierAnnuelUser');
    if (!calendrierContainer) return;
    
    calendrierContainer.innerHTML = '';
    
    const nomsJoursCourts = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
    const nomsMois = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 
                      'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
    
    for (let mois = 0; mois < 12; mois++) {
        const moisDiv = document.createElement('div');
        moisDiv.className = 'mois-calendrier';
        if (estMoisCourant(anneeActuelle, mois)) moisDiv.classList.add('mois-courant');
        
        const headerDiv = document.createElement('div');
        headerDiv.className = 'mois-header';
        headerDiv.textContent = nomsMois[mois];
        moisDiv.appendChild(headerDiv);
        
        const joursSemaineDiv = document.createElement('div');
        joursSemaineDiv.className = 'jours-semaine';
        nomsJoursCourts.forEach(jour => {
            const jourDiv = document.createElement('div');
            jourDiv.className = 'jour-semaine';
            jourDiv.textContent = jour;
            joursSemaineDiv.appendChild(jourDiv);
        });
        moisDiv.appendChild(joursSemaineDiv);
        
        const joursMoisDiv = document.createElement('div');
        joursMoisDiv.className = 'jours-mois';
        
        const premierJour = new Date(anneeActuelle, mois, 1);
        const dernierJour = new Date(anneeActuelle, mois + 1, 0);
        const nbJours = dernierJour.getDate();
        // Adapter pour commencer le lundi (0 = lundi, 6 = dimanche)
        let premierJourSemaine = premierJour.getDay() - 1;
        if (premierJourSemaine === -1) premierJourSemaine = 6; // Si dimanche, mettre à la fin        
        for (let i = 0; i < premierJourSemaine; i++) {
            const jourVide = document.createElement('div');
            jourVide.className = 'jour vide';
            joursMoisDiv.appendChild(jourVide);
        }
        
        for (let jour = 1; jour <= nbJours; jour++) {
            const dateISO = `${anneeActuelle}-${String(mois + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
            const date = new Date(anneeActuelle, mois, jour);
            const dayOfWeek = date.getDay();
            
            const jourDiv = document.createElement('div');
            jourDiv.className = 'jour';
            jourDiv.textContent = jour;
            jourDiv.dataset.date = dateISO;
            if (dateISO === isoAujourdhui()) jourDiv.classList.add('aujourdhui');

            if (dayOfWeek === 0 || dayOfWeek === 6) {
                jourDiv.classList.add('weekend');
            }

            const jourFerie = joursFeriesUser.find(f => f.date === dateISO);
            if (jourFerie) {
                jourDiv.classList.add('ferie');
                jourDiv.setAttribute('data-tooltip', jourFerie.libelle);
            }
            
            const absence = absencesUser.find(abs => {
                return dateISO >= abs.date_debut && dateISO <= abs.date_fin;
            });

            // Ne colorer que si ce n'est PAS un jour chômé
            if (absence && dayOfWeek !== 0 && dayOfWeek !== 6 && !jourFerie) {
                const type = absence.type.toUpperCase();
                let tooltipLabel = '';
                if (type === 'CP' || type === 'CP_N' || type === 'CP_N1') {
                    jourDiv.classList.add('cp');
                    tooltipLabel = 'Congés payés';
                } else if (type === 'RTT') {
                    jourDiv.classList.add('rtt');
                    tooltipLabel = 'RTT';
                } else if (type === 'RECUP') {
                    jourDiv.classList.add('recup');
                    tooltipLabel = 'Récup.';
                } else if (type === 'MALADIE') {
                    jourDiv.classList.add('maladie');
                    tooltipLabel = 'Arrêt maladie';
                }

                if (absence.statut === 'en_attente') {
                    jourDiv.classList.add('en-attente');
                    tooltipLabel += ' — En attente de validation';
                }

                // Demi-journées : dégradé horizontal (matin = gauche, après-midi = droite)
                const estPremier = dateISO === absence.date_debut;
                const estDernier = dateISO === absence.date_fin;
                if (estPremier && absence.debut_periode === 'apres-midi') {
                    jourDiv.classList.add('demi-pm');
                    tooltipLabel += ' (après-midi)';
                }
                if (estDernier && absence.fin_periode === 'midi') {
                    jourDiv.classList.add('demi-am');
                    tooltipLabel += ' (matin)';
                }

                if (absence.commentaire) {
                    tooltipLabel += `\n${absence.commentaire}`;
                }
                if (tooltipLabel) jourDiv.setAttribute('data-tooltip', tooltipLabel);
            }

            // Heures de récup posées (saisies hsup négatives) — superposable à une demi-journée d'absence
            if (dayOfWeek !== 0 && dayOfWeek !== 6 && !jourFerie) {
                const saisiesJour = heuresRecupPoseesUser.filter(h => h.date === dateISO);
                if (saisiesJour.length > 0) {
                    const totalHeures = saisiesJour.reduce((s, h) => s + Math.abs(Number(h.heures)), 0);
                    const enAttente = saisiesJour.some(h => h.statut === 'en_attente');
                    jourDiv.classList.add('hsup-pose');
                    if (enAttente) jourDiv.classList.add('en-attente');
                    const coin = document.createElement('span');
                    coin.className = 'hsup-coin';
                    jourDiv.appendChild(coin);
                    const badge = document.createElement('span');
                    badge.className = 'hsup-badge';
                    badge.textContent = `${totalHeures}h`;
                    jourDiv.appendChild(badge);
                    const commentaireGenerique = /^(Récupération d'heures|Heures supplémentaires) du \d{4}-\d{2}-\d{2}$/;
                    const lignes = saisiesJour.map(h => {
                        const hAbs = Math.abs(Number(h.heures));
                        const att = h.statut === 'en_attente' ? ' (en attente)' : '';
                        const com = h.commentaire && !commentaireGenerique.test(h.commentaire) ? h.commentaire : null;
                        return com ? `${hAbs}h · ${com}${att}` : `${hAbs}h${att}`;
                    });
                    const tooltipHsup = `Récup.\n${lignes.join('\n')}`;
                    const existing = jourDiv.getAttribute('data-tooltip');
                    jourDiv.setAttribute('data-tooltip', existing ? `${existing}\n${tooltipHsup}` : tooltipHsup);
                }
            }

            joursMoisDiv.appendChild(jourDiv);
        }

        // Compléter à 42 cases (6 lignes × 7 colonnes) pour uniformiser la hauteur
        const totalCases = premierJourSemaine + nbJours;
        for (let i = totalCases; i < 42; i++) {
            const jourVide = document.createElement('div');
            jourVide.className = 'jour vide';
            joursMoisDiv.appendChild(jourVide);
        }

        moisDiv.appendChild(joursMoisDiv);
        calendrierContainer.appendChild(moisDiv);
    }
}

// ========== DRAG-TO-SELECT SUR LE CALENDRIER ==========

let dragStartDate = null;
let isDragging = false;

// Réinitialise les toggles de période (matin pour début, après-midi pour fin)
// du formulaire admin "Mes Congés".
function resetPeriodTogglesAdmin() {
    const debutHidden = document.getElementById('debutApremUser');
    const finHidden = document.getElementById('finMidiUser');
    if (debutHidden) debutHidden.value = 'am';
    if (finHidden) finHidden.value = 'pm';
    document.querySelectorAll('#mes-conges-section .period-toggle').forEach(toggle => {
        toggle.querySelectorAll('.period-btn').forEach(b => {
            const target = b.dataset.target;
            const expected = target === 'debutApremUser' ? 'am' : 'pm';
            b.classList.toggle('active', b.dataset.value === expected);
        });
    });
}

function initCalendrierDragSelect() {
    const container = document.getElementById('calendrierAnnuelUser');
    if (!container) return;

    container.addEventListener('mousedown', (e) => {
        const jourDiv = e.target.closest('.jour[data-date]');
        if (!jourDiv || jourDiv.classList.contains('vide')) return;
        e.preventDefault();
        dragStartDate = jourDiv.dataset.date;
        isDragging = true;
        document.getElementById('dateDebutUser').value = dragStartDate;
        document.getElementById('dateFinUser').value = dragStartDate;
        surlignerJoursPrevisualisation(dragStartDate, dragStartDate);
    });

    container.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const jourDiv = e.target.closest('.jour[data-date]');
        if (!jourDiv || jourDiv.classList.contains('vide')) return;
        const currentDate = jourDiv.dataset.date;
        const debut = dragStartDate < currentDate ? dragStartDate : currentDate;
        const fin = dragStartDate < currentDate ? currentDate : dragStartDate;
        document.getElementById('dateDebutUser').value = debut;
        document.getElementById('dateFinUser').value = fin;
        surlignerJoursPrevisualisation(debut, fin);
    });

    document.addEventListener('mouseup', () => {
        if (!isDragging) return;
        isDragging = false;
        dragStartDate = null;
        resetPeriodTogglesAdmin();
        calculerDureeAbsenceAdmin();
    });
}

async function chargerCalendrierUser() {
    await chargerJoursFeriesUser();
    await chargerAbsencesUser();
    genererCalendrierUser();
    initCalendrierDragSelect();
}

async function initFormAbsenceAdmin() {
    try {
        const salarie = await window.api.getSalarie(user.id);
        const typeAbsenceSelect = document.getElementById('typeAbsenceUser');
        
        if (!typeAbsenceSelect) return;
        
        // Supprimer les options dynamiques existantes
        const existingRTT = Array.from(typeAbsenceSelect.options).find(opt => opt.value === 'RTT');
        if (existingRTT) existingRTT.remove();
        const existingRecup = Array.from(typeAbsenceSelect.options).find(opt => opt.value === 'RECUP');
        if (existingRecup) existingRecup.remove();

        // Réajouter dans l'ordre alpha : CP (déjà en dur), Récupération, RTT
        if (salarie.a_droit_recup === 1) {
            const optionRecup = document.createElement('option');
            optionRecup.value = 'RECUP';
            optionRecup.textContent = 'Récupération';
            typeAbsenceSelect.appendChild(optionRecup);
        }

        if (salarie.a_droit_rtt === 1) {
            const optionRTT = document.createElement('option');
            optionRTT.value = 'RTT';
            optionRTT.textContent = 'RTT';
            typeAbsenceSelect.appendChild(optionRTT);
        }
    } catch (error) {
        console.error('Erreur init formulaire:', error);
    }

    updateBtnValiderAdmin();
}

// Listeners formulaire admin — attachés une seule fois au chargement
(function initFormListenersAdmin() {
    const typeSelect = document.getElementById('typeAbsenceUser');
    const recupFields = document.getElementById('recupFieldsUser');
    const recupTypeSelect = document.getElementById('recupTypeUser');
    const recupHeuresGroup = document.getElementById('recupHeuresGroupUser');
    const dateDebut = document.getElementById('dateDebutUser');
    const dateFin = document.getElementById('dateFinUser');
    const recupHeures = document.getElementById('recupHeuresUser');
    
    // Afficher/masquer champs Récup
    if (typeSelect) {
        typeSelect.addEventListener('change', (e) => {
            if (recupFields) {
                recupFields.style.display = e.target.value === 'RECUP' ? 'block' : 'none';
            }
            calculerDureeAbsenceAdmin();
            updateBtnValiderAdmin();
        });
    }

    // Afficher/masquer champ heures
    if (recupTypeSelect) {
        recupTypeSelect.addEventListener('change', (e) => {
            if (recupHeuresGroup) {
                recupHeuresGroup.style.display = e.target.value === 'heures' ? 'block' : 'none';
                if (recupHeures) {
                    recupHeures.required = e.target.value === 'heures';
                }
            }
            calculerDureeAbsenceAdmin();
            updateBtnValiderAdmin();
        });
    }

    // Calcul automatique sur changement de dates
    if (dateDebut) {
        dateDebut.addEventListener('change', () => {
            resetPeriodTogglesAdmin();
            calculerDureeAbsenceAdmin();
            updateBtnValiderAdmin();
            if (dateFin.value) {
                surlignerJoursPrevisualisation(dateDebut.value, dateFin.value);
            }
        });
    }

    if (dateFin) {
        dateFin.addEventListener('change', () => {
            resetPeriodTogglesAdmin();
            calculerDureeAbsenceAdmin();
            updateBtnValiderAdmin();
            if (dateDebut.value) {
                surlignerJoursPrevisualisation(dateDebut.value, dateFin.value);
            }
        });
    }

    // Toggle AM/PM buttons
    document.querySelectorAll('#mes-conges-section .period-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.target;
            const toggle = btn.closest('.period-toggle');
            toggle.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(target).value = btn.dataset.value;
            calculerDureeAbsenceAdmin();
            updateBtnValiderAdmin();
        });
    });

    if (recupHeures) {
        recupHeures.addEventListener('input', () => { calculerDureeAbsenceAdmin(); updateBtnValiderAdmin(); });
    }
})();

// ========== VALIDATION BOUTON VALIDER (ADMIN) ==========

function updateBtnValiderAdmin() {
    const btn = document.getElementById('btnValiderUser');
    const wrapper = document.getElementById('btnSubmitWrapperUser');
    if (!btn || !wrapper) return;
    const type = document.getElementById('typeAbsenceUser').value;
    const dateDebut = document.getElementById('dateDebutUser').value;
    const dateFin = document.getElementById('dateFinUser').value;
    const recupType = document.getElementById('recupTypeUser')?.value;
    const recupHeures = document.getElementById('recupHeuresUser')?.value;

    const manquants = [];
    if (!type) manquants.push('type d\'absence');
    if (!dateDebut || !dateFin) manquants.push('dates');
    if (dateDebut && dateFin && dateFin < dateDebut) manquants.push('date de fin antérieure au début');
    const resumeDiv = document.getElementById('resumeAbsenceUser');
    if (dateDebut && dateFin && dateFin >= dateDebut && type && resumeDiv && resumeDiv.style.display === 'none') {
        manquants.push('aucun jour ouvré dans cette période');
    }
    if (type === 'RECUP' && recupType === 'heures' && (!recupHeures || recupHeures <= 0)) {
        manquants.push('nombre d\'heures');
    }
    if (type === 'RECUP' && recupType === 'heures' && parseFloat(recupHeures) > 2.5) {
        manquants.push('au-delà de 2h30, posez une demi-journée');
    }
    if (hasChevauchementAdmin) {
        manquants.push('chevauchement avec une absence existante');
    }

    if (manquants.length > 0) {
        btn.disabled = true;
        wrapper.dataset.tooltip = 'Manquant : ' + manquants.join(', ');
    } else {
        btn.disabled = false;
        delete wrapper.dataset.tooltip;
    }
}

// ========== CALCUL ET VALIDATION DES ABSENCES (ADMIN) ==========

// Fonction pour calculer la durée automatiquement
async function calculerDureeAbsenceAdmin() {
    const typeAbsence = document.getElementById('typeAbsenceUser').value;
    const dateDebut = document.getElementById('dateDebutUser').value;
    const dateFin = document.getElementById('dateFinUser').value;
    const debutPeriode = document.getElementById('debutApremUser').value === 'pm' ? 'apres-midi' : 'matin';
    const finPeriode = document.getElementById('finMidiUser').value === 'am' ? 'midi' : 'fin-journee';
    const recupType = document.getElementById('recupTypeUser')?.value;
    const recupHeures = document.getElementById('recupHeuresUser')?.value;

    const resumeDiv = document.getElementById('resumeAbsenceUser');
    const resumeDuree = document.getElementById('resumeDureeUser');
    const resumeDecompte = document.getElementById('resumeDecompteUser');
    const alerteSolde = document.getElementById('alerteSoldeUser');
    const alertePeriode = document.getElementById('alertePeriodeUser');

    // Réinitialiser les alertes
    alerteSolde.textContent = '';
    alerteSolde.classList.remove('alert-warning');
    alertePeriode.textContent = '';
    alertePeriode.classList.remove('alert-warning');

    if (!dateDebut || !dateFin) {
        resumeDiv.style.display = 'none';
        updateBtnValiderAdmin();
        return;
    }

    if (dateFin < dateDebut) {
        resumeDiv.style.display = 'none';
        updateBtnValiderAdmin();
        return;
    }

    // Vérifier si la période est dans le passé
    const aujourdhui = new Date();
    aujourdhui.setHours(0, 0, 0, 0);
    const debut = new Date(dateDebut);

    if (debut < aujourdhui) {
        alertePeriode.textContent = '⚠️ La période commence dans le passé';
        alertePeriode.classList.add('alert-warning');
    }

    if (!typeAbsence) {
        resumeDiv.style.display = 'block';
        try {
            const result = await window.api.calculerDuree(dateDebut, dateFin, debutPeriode, finPeriode);
            resumeDuree.textContent = `${result.dureeJours.toFixed(2)} jour(s)`;
            resumeDecompte.textContent = 'Sélectionnez un type d\'absence';
        } catch (error) {
            console.error('Erreur calcul durée:', error);
        }
        return;
    }
    
    try {
        let dureeJours = 0;
        let dureeHeures = 0;
        
        // Calcul selon le type
        if (typeAbsence === 'RECUP' && recupType === 'heures') {
            if (!recupHeures || recupHeures <= 0) {
                resumeDiv.style.display = 'none';
                return;
            }
            dureeHeures = parseFloat(recupHeures);
            dureeJours = dureeHeures / 7;
        } else {
            const result = await window.api.calculerDuree(dateDebut, dateFin, debutPeriode, finPeriode);
            dureeJours = result.dureeJours;
            dureeHeures = result.dureeHeures;
        }

        // Bloquer si durée = 0 (jour férié, weekend...)
        if (dureeJours <= 0) {
            alertePeriode.textContent = '⚠️ Aucun jour ouvré dans cette période (jour férié ou weekend)';
            alertePeriode.classList.add('alert-warning');
            resumeDiv.style.display = 'none';
            updateBtnValiderAdmin();
            return;
        }

        // Récupérer les soldes actuels
        const soldes = await window.api.getSoldes(user.id, anneeActuelle);

        // Afficher la durée
        resumeDuree.textContent = typeAbsence === 'RECUP' && recupType === 'heures'
            ? `${dureeHeures.toFixed(2)} heure(s)`
            : `${dureeJours.toFixed(2)} jour(s)`;

        // Calculer et afficher le décompte selon le type
        let soldeNegatif = false;

        if (typeAbsence === 'CP') {
            const cpN1Utilise = Math.min(dureeJours, soldes.cp_n1);
            const cpNUtilise = Math.max(0, dureeJours - soldes.cp_n1);
            const nouveauCPN1 = soldes.cp_n1 - cpN1Utilise;
            const nouveauCPN = soldes.cp_n - cpNUtilise;
            if (nouveauCPN < 0) soldeNegatif = true;

            resumeDecompte.innerHTML = `<table>
                <tr><th></th><th>Posé</th><th>Reste</th></tr>
                <tr><td><strong>CP N-1</strong></td><td>${cpN1Utilise.toFixed(2)}j</td><td>${nouveauCPN1.toFixed(2)}j</td></tr>
                <tr><td><strong>CP N</strong></td><td>${cpNUtilise.toFixed(2)}j</td><td style="color:${nouveauCPN < 0 ? 'var(--rouge)' : 'inherit'}">${nouveauCPN.toFixed(2)}j</td></tr>
            </table>`;

        } else if (typeAbsence === 'RTT') {
            const nouveauRTT = soldes.rtt - dureeJours;
            if (nouveauRTT < 0) soldeNegatif = true;
            resumeDecompte.innerHTML = `<table>
                <tr><th></th><th>Posé</th><th>Reste</th></tr>
                <tr><td><strong>RTT</strong></td><td>${dureeJours.toFixed(2)}j</td><td style="color:${nouveauRTT < 0 ? 'var(--rouge)' : 'inherit'}">${nouveauRTT.toFixed(2)}j</td></tr>
            </table>`;

        } else if (typeAbsence === 'RECUP') {
            // Plafond RECUP horaire à 2h30 : au-delà, demi-journée obligatoire
            if (recupType === 'heures' && parseFloat(recupHeures) > 2.5) {
                alertePeriode.textContent = '⚠️ Au-delà de 2h30, posez une demi-journée (matin ou après-midi) au lieu d\'heures';
                alertePeriode.classList.add('alert-warning');
            }

            const nouvelleRecup = soldes.recup_heures - dureeHeures;
            if (nouvelleRecup < 0) soldeNegatif = true;
            resumeDecompte.innerHTML = `<table>
                <tr><th></th><th>Posé</th><th>Reste</th></tr>
                <tr><td><strong>Récup</strong></td><td>${dureeHeures.toFixed(2)}h</td><td style="color:${nouvelleRecup < 0 ? 'var(--rouge)' : 'inherit'}">${nouvelleRecup.toFixed(2)}h</td></tr>
            </table>`;

        } else if (typeAbsence === 'MALADIE') {
            resumeDecompte.textContent = 'Pas de décompte';
        }
        
        // Alerte solde
        if (soldeNegatif) {
            alerteSolde.textContent = '⚠️ Cette absence mettra votre solde en négatif';
            alerteSolde.classList.add('alert-warning');
        } else if (typeAbsence !== 'MALADIE') {
            alerteSolde.textContent = '✓ Solde suffisant';
        }
        
        // Vérifier les chevauchements (absences valides + en attente, hors maladie)
        const absences = await window.api.getAbsences(user.id);
        const chevauchement = absences.find(abs => {
            if (abs.statut !== 'valide' && abs.statut !== 'en_attente') return false;
            return (dateDebut <= abs.date_fin && dateFin >= abs.date_debut);
        });

        hasChevauchementAdmin = !!chevauchement;

        if (chevauchement) {
            const typesTexte = { CP_N: 'CP', CP_N1: 'CP', RTT: 'RTT', RECUP: 'Récup', MALADIE: 'Maladie' };
            const typeTexte = typesTexte[chevauchement.type] || chevauchement.type;
            const fmtDate = (d) => d.split('-').reverse().slice(0, 2).join('/');
            const suffixe = chevauchement.statut === 'en_attente' ? ' (en attente)' : '';
            alertePeriode.textContent = `⚠️ Chevauchement avec ${typeTexte}${suffixe} du ${fmtDate(chevauchement.date_debut)} au ${fmtDate(chevauchement.date_fin)}`;
            alertePeriode.classList.add('alert-warning');
        }

        if (!alertePeriode.textContent) {
            alertePeriode.textContent = '✓ Période valide';
        }
        
        resumeDiv.style.display = 'block';
        
    } catch (error) {
        console.error('Erreur calcul:', error);
    }
    updateBtnValiderAdmin();
}

// Fonction de surlignage des jours
function surlignerJoursPrevisualisation(dateDebut, dateFin) {
    document.querySelectorAll('#calendrierAnnuelUser .jour.preview').forEach(j => j.classList.remove('preview'));
    if (!dateDebut || !dateFin) return;
    document.querySelectorAll('#calendrierAnnuelUser .jour[data-date]').forEach(jourDiv => {
        if (jourDiv.dataset.date >= dateDebut && jourDiv.dataset.date <= dateFin) {
            jourDiv.classList.add('preview');
        }
    });
}

async function afficherHistoriqueAdmin() {
    try {
        const historiqueContainer = document.getElementById('historiqueListUser');
        if (!historiqueContainer) return;
        
        const toutesAbsences = await window.api.getAbsences(user.id);
        const dernieresAbsences = toutesAbsences
            .sort((a, b) => new Date(b.date_debut) - new Date(a.date_debut))
            .slice(0, 5);
        
        if (dernieresAbsences.length === 0) {
            historiqueContainer.innerHTML = '<p class="text-muted">Aucune absence enregistrée</p>';
            return;
        }
        
        const typeLabels = {
            'CP_N': 'CP',
            'CP_N1': 'CP N-1',
            'RTT': 'RTT',
            'RECUP': 'Récup',
            'MALADIE': 'Maladie'
        };
        
        const typeClasses = {
            'CP_N': 'cp',
            'CP_N1': 'cp',
            'RTT': 'rtt',
            'RECUP': 'recup',
            'MALADIE': 'maladie'
        };
        
        historiqueContainer.innerHTML = dernieresAbsences.map(abs => {
            const dateD = new Date(abs.date_debut).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
            const dateF = new Date(abs.date_fin).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
            const duree = abs.duree_jours ? `${abs.duree_jours.toFixed(2)}j` : `${abs.duree_heures.toFixed(2)}h`;
            
            return `
                <div class="historique-item ${typeClasses[abs.type]}">
                    <div class="historique-date">${dateD} - ${dateF}</div>
                    <div class="historique-type">${typeLabels[abs.type]} • ${duree}</div>
                    ${abs.commentaire ? `<div class="historique-duree">${abs.commentaire}</div>` : ''}
                </div>
            `;
        }).join('');
        
    } catch (error) {
        console.error('Erreur affichage historique:', error);
    }
}
// ========== GESTION DES TYPES DE CONGÉS ==========

async function chargerConfigTraitements() {
    try {
        const config = await window.api.getConfigTraitements();
        
        // CP Annuel
        const cpConfig = config.find(c => c.type === 'CP_ANNUEL');
        if (cpConfig) {
            document.getElementById('cpJour').value = cpConfig.jour;
            document.getElementById('cpMois').value = cpConfig.mois;
        }
        
        // RTT Annuel
        const rttConfig = config.find(c => c.type === 'RTT_ANNUEL');
        if (rttConfig) {
            document.getElementById('rttJour').value = rttConfig.jour;
            document.getElementById('rttMois').value = rttConfig.mois;
        }
        
        // Charger l'historique
        await chargerHistoriqueTraitements();
        
    } catch (error) {
        console.error('Erreur chargement config:', error);
    }
}

async function chargerHistoriqueTraitements() {
    try {
        const historique = await window.api.getHistoriqueTraitements();
        const tbody = document.getElementById('historiqueBody');
        
        const historiqueContainer = document.querySelector('.historique-traitements');

        // Garder uniquement le traitement le plus récent par type
        const dernierParType = [];
        ['CP_ANNUEL', 'RTT_ANNUEL'].forEach(type => {
            const derniere = historique.find(h => h.type === type);
            if (derniere) dernierParType.push(derniere);
        });

        // Dernier CP mensuel (type stocké sous forme `CP_MENSUEL_<mois>`)
        const dernierCPMensuel = historique.find(h => typeof h.type === 'string' && h.type.startsWith('CP_MENSUEL_'));
        const elCPMensuel = document.getElementById('cpMensuelDernierTraitement');
        if (elCPMensuel) {
            if (dernierCPMensuel) {
                const dateStrM = dernierCPMensuel.date_execution.includes('Z') ? dernierCPMensuel.date_execution : dernierCPMensuel.date_execution + 'Z';
                const dateM = new Date(dateStrM).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' });
                const moisNum = parseInt(dernierCPMensuel.type.replace('CP_MENSUEL_', ''), 10);
                const moisNoms = ['', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
                const moisLabel = moisNoms[moisNum] ? `${moisNoms[moisNum]} ${dernierCPMensuel.annee}` : `mois ${moisNum} ${dernierCPMensuel.annee}`;
                elCPMensuel.innerHTML = `${dateM} (${moisLabel}) - ${dernierCPMensuel.nb_salaries_traites} salarié(s) - <span class="statut-badge statut-${dernierCPMensuel.statut}">${dernierCPMensuel.statut}</span>`;
            } else {
                elCPMensuel.textContent = 'Jamais effectué';
            }
        }

        if (dernierParType.length === 0) {
            historiqueContainer.style.display = 'none';
            document.getElementById('cpDernierTraitement').textContent = 'Jamais effectué';
            document.getElementById('rttDernierTraitement').textContent = 'Jamais effectué';
            return;
        }
        historiqueContainer.style.display = '';

        tbody.innerHTML = dernierParType.map(h => {
            const dateStr = h.date_execution.includes('Z') ? h.date_execution : h.date_execution + 'Z';
            const date = new Date(dateStr);
            const dateFormatee = date.toLocaleString('fr-FR', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Europe/Paris'
            });

            const typeLabel = h.type === 'CP_ANNUEL' ? 'CP Annuel' : 'RTT Annuel';
            const statutLabel = {
                'success': '✅ Réussi',
                'error': '❌ Erreur',
                'partial': '⚠️ Partiel'
            }[h.statut] || h.statut;

            return `
                <tr>
                    <td><strong>${typeLabel}</strong></td>
                    <td>${dateFormatee}</td>
                    <td>${h.annee}</td>
                    <td>${h.nb_salaries_traites} salarié(s)</td>
                    <td><span class="statut-badge statut-${h.statut}">${statutLabel}</span></td>
                </tr>
            `;
        }).join('');
        
        // Mettre à jour les derniers traitements
        const dernierCP = historique.find(h => h.type === 'CP_ANNUEL');
        const dernierRTT = historique.find(h => h.type === 'RTT_ANNUEL');
        
        if (dernierCP) {
            const date = new Date(dernierCP.date_execution).toLocaleDateString('fr-FR');
            document.getElementById('cpDernierTraitement').innerHTML = 
                `${date} - ${dernierCP.nb_salaries_traites} salarié(s) - <span class="statut-badge statut-${dernierCP.statut}">${dernierCP.statut}</span>`;
        } else {
            document.getElementById('cpDernierTraitement').textContent = 'Jamais effectué';
        }
        
        if (dernierRTT) {
            const date = new Date(dernierRTT.date_execution).toLocaleDateString('fr-FR');
            document.getElementById('rttDernierTraitement').innerHTML = 
                `${date} - ${dernierRTT.nb_salaries_traites} salarié(s) - <span class="statut-badge statut-${dernierRTT.statut}">${dernierRTT.statut}</span>`;
        } else {
            document.getElementById('rttDernierTraitement').textContent = 'Jamais effectué';
        }
        
    } catch (error) {
        console.error('Erreur chargement historique:', error);
    }
}

// Générer les options de jours (1-31)
function genererOptionsJours() {
    const selects = document.querySelectorAll('.select-jour');
    const options = Array.from({length: 31}, (_, i) => 
        `<option value="${i + 1}">${i + 1}</option>`
    ).join('');
    
    selects.forEach(select => {
        select.innerHTML = options;
    });
}

// Enregistrer la configuration
document.getElementById('btnEnregistrerConfig').addEventListener('click', async () => {
    const cpJour = parseInt(document.getElementById('cpJour').value);
    const cpMois = parseInt(document.getElementById('cpMois').value);
    const rttJour = parseInt(document.getElementById('rttJour').value);
    const rttMois = parseInt(document.getElementById('rttMois').value);
    
    const ok = await confirmModal({
        titre: 'Enregistrer la configuration',
        message: 'Voulez-vous enregistrer cette configuration ?\n\nLes modifications seront prises en compte pour les prochains traitements automatiques.',
        iconClass: 'fa-floppy-disk', confirmText: 'Enregistrer'
    });
    if (!ok) return;
    
    const btn = document.getElementById('btnEnregistrerConfig');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enregistrement...';
    
    try {
        await window.api.updateConfigTraitement('CP_ANNUEL', cpJour, cpMois);
        await window.api.updateConfigTraitement('RTT_ANNUEL', rttJour, rttMois);
        
        toastAdmin('success', 'Configuration enregistrée', 'Les dates de traitement ont été mises à jour.');
        await chargerConfigTraitements();
        
    } catch (error) {
        console.error('Erreur:', error);
        toastAdmin('error', 'Enregistrement impossible', messageErreurIpc(error));
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-save"></i> Enregistrer la configuration';
    }
});

// ========== FILE D'ATTENTE DES TOASTS ==========

const _toastQueue = [];
let _toastActif = false;

// Si notificationId est fourni, la fermeture du toast (manuelle OU auto) marque
// la notif DB comme lue et rafraîchit le badge cloche.
// Si onClick est fourni, cliquer sur le contenu du toast l'exécute + ferme le toast.
// Si silencieux=true, le son du toast est forcé à false (pour les actions admin contextuelles).
// Si tag fourni, le toast peut être fermé programmatiquement via dismissToastsByTag(tag).
function afficherNotificationPersistante(type, titre, message, autoDismissMs, notificationId, onClick, silencieux, tag) {
    // Le son ne joue qu'une fois par rafale : si un toast est déjà visible ou
    // dans la file, ce push rejoint la rafale en silence.
    const playSon = !silencieux && !_toastActif && _toastQueue.length === 0;
    _toastQueue.push({ type, titre, message, autoDismissMs, playSon, notificationId, onClick, tag });
    _afficherProchainToast();
}

function _afficherProchainToast() {
    if (_toastActif || _toastQueue.length === 0) return;
    _toastActif = true;
    const { type, titre, message, autoDismissMs, playSon, notificationId, onClick, tag } = _toastQueue.shift();
    _rendreToast(type, titre, message, autoDismissMs, playSon, notificationId, onClick, tag);
}

// Ferme tous les toasts (DOM + file) ayant le tag fourni.
function dismissToastsByTag(tag) {
    if (!tag) return;
    // Retire de la file les toasts pas encore affichés
    for (let i = _toastQueue.length - 1; i >= 0; i--) {
        if (_toastQueue[i].tag === tag) _toastQueue.splice(i, 1);
    }
    // Ferme les toasts déjà affichés
    document.querySelectorAll(`.notification-persistante[data-toast-tag="${tag}"]`).forEach(t => {
        const closeBtn = t.querySelector('.notification-close');
        if (closeBtn) closeBtn.click();
    });
}

function _rendreToast(type, titre, message, autoDismissMs, playSon, notificationId, onClick, tag) {
    const toast = document.createElement('div');
    toast.className = `notification-persistante ${type}`;
    if (onClick) toast.style.cursor = 'pointer';
    if (tag) toast.setAttribute('data-toast-tag', tag);

    const icon = type === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle';
    toast.innerHTML = `
        <div class="notification-icon"><i class="fa-solid ${icon}"></i></div>
        <div class="notification-content">
            <h4>${titre}</h4>
            <p>${message}</p>
        </div>
        <button class="notification-close"><i class="fa-solid fa-times"></i></button>
    `;

    document.body.appendChild(toast);
    if (playSon && typeof window.jouerSonToast === 'function') window.jouerSonToast();

    let dismissed = false;
    const dismiss = async () => {
        if (dismissed) return;
        dismissed = true;
        clearTimeout(timer);
        toast.classList.add('dismissing');
        if (notificationId) {
            try {
                await window.api.marquerNotificationLue(notificationId);
                await chargerNotificationsNonLues();
            } catch (e) {
                console.error('Erreur marquage notif lue:', e);
            }
        }
        setTimeout(() => {
            toast.remove();
            _toastActif = false;
            _afficherProchainToast();
        }, 300);
    };

    const timer = autoDismissMs ? setTimeout(dismiss, autoDismissMs) : null;
    toast.querySelector('.notification-close').addEventListener('click', (e) => {
        e.stopPropagation();
        dismiss();
    });

    if (onClick) {
        toast.addEventListener('click', () => {
            try { onClick(); } catch (e) { console.error('onClick toast:', e); }
            dismiss();
        });
    }
}

// TEST NOTIFICATION
// setTimeout(() => {
//     afficherNotificationPersistante(
//         'error',
//         '✅ Traitement CP Annuel effectué',
//         '8 salarié(s) traité(s) avec succès'
//     );
// }, 2000);
// ========== STATISTIQUES ==========

let chartAbsencesMois = null;
let chartRepartitionType = null;
let donutInitialized = false;

async function chargerStatistiques() {
    const annee = anneeStatistiques;

    if (typeof Chart === 'undefined') {
        console.error('Chart.js non chargé');
        return;
    }

    // Forcer le recalcul du layout avant de créer les graphiques
    const section = document.getElementById('statistiques-section');
    section.offsetHeight; // Force reflow

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
    const tickColor = isDark ? '#ccc' : '#666';
    const borderColorChart = isDark ? '#1a1a1a' : '#fff';

    try {
        const [absences, salaries] = await Promise.all([
            window.api.getAllAbsences(Number(annee)),
            window.api.getAllSalaries()
        ]);
        // Filtrer les absences de l'année
        const absencesAnnee = absences.filter(a => {
            const debut = a.date_debut.substring(0, 4);
            const fin = a.date_fin.substring(0, 4);
            return debut === String(annee) || fin === String(annee);
        });

        const couleurs = {
            CP_N: 'rgb(0, 108, 137)',
            CP_N1: 'rgb(0, 140, 178)',
            RTT: isDark ? 'rgb(237, 113, 17)' : 'rgb(116, 43, 135)',
            RECUP: 'rgb(181, 22, 63)',
            MALADIE: isDark ? 'rgb(116, 43, 135)' : 'rgb(237, 113, 17)'
        };
        const labels = {
            CP_N: 'CP N',
            CP_N1: 'CP N-1',
            RTT: 'RTT',
            RECUP: 'Récupération',
            MALADIE: 'Maladie'
        };

        // === 1. Absences par mois (barres empilées) ===
        const moisLabels = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];
        const types = Object.keys(couleurs);
        const dataMois = {};
        types.forEach(t => { dataMois[t] = new Array(12).fill(0); });

        absencesAnnee.forEach(a => {
            const mois = parseInt(a.date_debut.substring(5, 7)) - 1;
            const type = a.type;
            if (dataMois[type]) {
                dataMois[type][mois] += (a.duree_jours || 0);
            }
        });

        // Fusionner CP_N + CP_N1 en un seul dataset "CP" pour le graphique
        const dataMoisCP = dataMois['CP_N'].map((v, i) => v + dataMois['CP_N1'][i]);
        const chartTypes = [
            { key: 'CP', label: 'CP', data: dataMoisCP, color: couleurs['CP_N'] },
            { key: 'RTT', label: 'RTT', data: dataMois['RTT'], color: couleurs['RTT'] },
            { key: 'RECUP', label: 'Récupération', data: dataMois['RECUP'], color: couleurs['RECUP'] },
            { key: 'MALADIE', label: 'Maladie', data: dataMois['MALADIE'], color: couleurs['MALADIE'] }
        ];

        const ctxMois = document.getElementById('chartAbsencesMois');
        if (chartAbsencesMois) chartAbsencesMois.destroy();
        chartAbsencesMois = new Chart(ctxMois, {
            type: 'bar',
            data: {
                labels: moisLabels,
                datasets: chartTypes.filter(t => t.data.some(v => v > 0)).map(t => ({
                    label: t.label,
                    data: t.data,
                    backgroundColor: t.color,
                    borderColor: borderColorChart,
                    borderWidth: { top: 1, left: 0, right: 0, bottom: 0 },
                    borderRadius: 3
                }))
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { color: tickColor } } },
                scales: {
                    x: { stacked: true, grid: { color: gridColor }, ticks: { color: tickColor } },
                    y: { stacked: true, beginAtZero: true, title: { display: true, text: 'Jours', color: tickColor }, grid: { color: gridColor }, ticks: { color: tickColor } }
                }
            }
        });

        // === 2. Répartition par type (donut) — toujours année courante, rendu une seule fois ===
        if (!donutInitialized) {
        const anneeCourante = String(new Date().getFullYear());
        const absencesAnneeCourante = absences.filter(a => {
            const debut = a.date_debut.substring(0, 4);
            const fin = a.date_fin.substring(0, 4);
            return debut === anneeCourante || fin === anneeCourante;
        });
        const totauxParType = {};
        types.forEach(t => { totauxParType[t] = 0; });
        absencesAnneeCourante.forEach(a => {
            if (totauxParType[a.type] !== undefined) {
                totauxParType[a.type] += (a.duree_jours || 0);
            }
        });

        // Calculer les soldes restants globaux (CP + RTT)
        const salariesActifs = salaries.filter(s => s.actif === 1);
        let totalSoldeCP = 0;
        let totalSoldeRTT = 0;
        for (const s of salariesActifs) {
            const soldes = await window.api.getSoldes(s.id, new Date().getFullYear());
            if (soldes) {
                totalSoldeCP += (soldes.cp_n1 + soldes.cp_n);
                totalSoldeRTT += soldes.rtt;
            }
        }
        totalSoldeCP = Math.round(totalSoldeCP * 100) / 100;
        totalSoldeRTT = Math.round(totalSoldeRTT * 100) / 100;

        // Créer un motif hachuré à partir d'une couleur
        function createHatchPattern(color) {
            const c = document.createElement('canvas');
            c.width = 10; c.height = 10;
            const cx = c.getContext('2d');
            cx.fillStyle = color;
            cx.fillRect(0, 0, 10, 10);
            cx.strokeStyle = isDark ? 'rgba(217,217,217,0.5)' : 'rgba(255,255,255,0.5)';
            cx.lineWidth = 2.5;
            cx.beginPath();
            cx.moveTo(0, 10); cx.lineTo(10, 0); cx.stroke();
            cx.beginPath();
            cx.moveTo(-3, 3); cx.lineTo(3, -3); cx.stroke();
            cx.beginPath();
            cx.moveTo(7, 13); cx.lineTo(13, 7); cx.stroke();
            return cx.createPattern(c, 'repeat');
        }

        // Construire segments groupés par type : posés puis restants (adjacents)
        const donutLabels = [];
        const donutData = [];
        const donutColors = [];
        const donutBorderWidths = [];

        // CP : posés + restants (adjacents, pas de bordure entre eux)
        const cpPose = (totauxParType['CP_N'] || 0) + (totauxParType['CP_N1'] || 0);
        if (cpPose > 0 || totalSoldeCP > 0) {
            if (cpPose > 0) {
                donutLabels.push('CP posés');
                donutData.push(Math.round(cpPose * 100) / 100);
                donutColors.push(couleurs['CP_N']);
                donutBorderWidths.push(2);
            }
            if (totalSoldeCP > 0) {
                donutLabels.push('CP restants');
                donutData.push(totalSoldeCP);
                donutColors.push(createHatchPattern(couleurs['CP_N']));
                donutBorderWidths.push(cpPose > 0 ? 0 : 2);
            }
        }

        // RTT : posés + restants
        const rttPose = totauxParType['RTT'] || 0;
        if (rttPose > 0 || totalSoldeRTT > 0) {
            if (rttPose > 0) {
                donutLabels.push('RTT posés');
                donutData.push(Math.round(rttPose * 100) / 100);
                donutColors.push(couleurs['RTT']);
                donutBorderWidths.push(2);
            }
            if (totalSoldeRTT > 0) {
                donutLabels.push('RTT restants');
                donutData.push(totalSoldeRTT);
                donutColors.push(createHatchPattern(couleurs['RTT']));
                donutBorderWidths.push(rttPose > 0 ? 0 : 2);
            }
        }

        // RECUP et MALADIE (pas de solde restant)
        ['RECUP', 'MALADIE'].forEach(t => {
            if (totauxParType[t] > 0) {
                donutLabels.push(labels[t]);
                donutData.push(Math.round(totauxParType[t] * 100) / 100);
                donutColors.push(couleurs[t]);
                donutBorderWidths.push(2);
            }
        });

        const ctxType = document.getElementById('chartRepartitionType');
        if (chartRepartitionType) chartRepartitionType.destroy();
        chartRepartitionType = new Chart(ctxType, {
            type: 'doughnut',
            data: {
                labels: donutLabels,
                datasets: [{
                    data: donutData,
                    backgroundColor: donutColors,
                    borderColor: 'transparent',
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom', labels: { color: tickColor } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.label} : ${ctx.parsed} jours`
                        }
                    }
                }
            }
        });
        donutInitialized = true;

        } // fin if (!donutInitialized)

        // === 3. Détail des absences par salarié (tableau avec filtres) ===
        const tableContainer = document.getElementById('tableAbsencesSalaries');
        const absencesDetail = absencesAnnee
            .filter(a => a.statut === 'valide')
            .sort((a, b) => a.date_debut.localeCompare(b.date_debut));

        // Associer les noms des salariés
        const salariesMap = {};
        salaries.forEach(s => { salariesMap[s.id] = `${s.prenom} ${s.nom}`; });

        const formatDate = (d) => {
            const dt = new Date(d + 'T00:00:00');
            return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        const typeColors = {
            CP: isDark ? 'var(--jaune)' : 'var(--bleu)',
            CP_N: isDark ? 'var(--jaune)' : 'var(--bleu)',
            CP_N1: isDark ? 'var(--jaune)' : 'var(--bleu)',
            RTT: isDark ? 'var(--orange)' : 'var(--mauve)',
            RECUP: 'var(--rouge)',
            MALADIE: isDark ? 'var(--mauve)' : 'var(--orange)'
        };

        const filtreTypes = ['CP', 'RTT', 'RECUP', 'MALADIE'];
        const filtreLabels = { CP: 'CP', RTT: 'RTT', RECUP: 'Récup', MALADIE: 'Maladie' };

        function renderTableauAbsences() {
            const typesCoches = filtreTypes.filter(t => {
                const cb = document.getElementById('filtreStats_' + t);
                return cb && cb.checked;
            });

            const moisFiltre = parseInt(document.getElementById('filtreStatsMois').value);

            const filtered = absencesDetail.filter(a => {
                const typeOk = (a.type === 'CP_N' || a.type === 'CP_N1' || a.type === 'CP') ? typesCoches.includes('CP') : typesCoches.includes(a.type);
                if (!typeOk) return false;
                if (moisFiltre > 0) {
                    const moisDebut = parseInt(a.date_debut.substring(5, 7));
                    const moisFin = parseInt(a.date_fin.substring(5, 7));
                    if (moisDebut !== moisFiltre && moisFin !== moisFiltre) return false;
                }
                return true;
            });

            const tbody = tableContainer.querySelector('.stats-absences-tbody');
            if (!tbody) return;

            if (filtered.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#999; padding:20px;">Aucune absence pour cette sélection</td></tr>';
            } else {
                // Grouper par salarié puis par type
                const grouped = {};
                filtered.forEach(a => {
                    const nom = salariesMap[a.salarie_id] || 'Inconnu';
                    if (!grouped[nom]) grouped[nom] = {};
                    const typeLabel = (a.type === 'CP_N' || a.type === 'CP_N1') ? 'CP' : a.type;
                    if (!grouped[nom][typeLabel]) grouped[nom][typeLabel] = [];
                    grouped[nom][typeLabel].push(a);
                });

                let html = '';
                const nomsTriés = Object.keys(grouped).sort();
                const typeOrdre = ['CP', 'RTT', 'RECUP', 'MALADIE'];

                nomsTriés.forEach(nom => {
                    const typesPresents = typeOrdre.filter(t => grouped[nom][t]);
                    const nbLignes = typesPresents.reduce((sum, t) => sum + grouped[nom][t].length, 0);

                    let first = true;
                    typesPresents.forEach(typeLabel => {
                        const absences = grouped[nom][typeLabel];
                        absences.forEach((a, i) => {
                            html += '<tr>';
                            if (first) {
                                html += `<td class="stats-cell-salarie" rowspan="${nbLignes}"><strong>${nom}</strong></td>`;
                                first = false;
                            }
                            if (i === 0) {
                                html += `<td rowspan="${absences.length}"><span style="color:${typeColors[typeLabel] || '#333'}; font-weight:600;">${typeLabel}</span></td>`;
                            }
                            html += `<td>${formatDate(a.date_debut)}</td>`;
                            html += `<td>${formatDate(a.date_fin)}</td>`;
                            html += `<td>${a.duree_jours || '-'}</td>`;
                            html += '</tr>';
                        });
                    });
                });

                tbody.innerHTML = html;
            }
        }

        const moisOptions = ['Tous', 'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

        // Construire les checkboxes + select mois + tableau
        tableContainer.innerHTML = `
            <div class="stats-filtres">
                <span class="stats-filtre-titre">Type :</span>
                ${filtreTypes.map(t => `
                    <label class="stats-filtre-label">
                        <input type="checkbox" id="filtreStats_${t}" checked>
                        <span style="color:${typeColors[t]}">${filtreLabels[t]}</span>
                    </label>
                `).join('')}
                <div class="stats-filtre-right">
                    <span class="stats-filtre-titre">Période :</span>
                    <select id="filtreStatsMois" class="stats-filtre-mois">
                        ${moisOptions.map((m, i) => `<option value="${i}" ${i === new Date().getMonth() + 1 ? 'selected' : ''}>${m}</option>`).join('')}
                    </select>
                    <button id="btnExportStatsPDF" class="btn-stats-pdf" title="Exporter en PDF">
                        <i class="fa-solid fa-file-pdf"></i>
                    </button>
                </div>
            </div>
            <div class="stats-table-scroll">
                <table class="table-stats-absences">
                    <thead>
                        <tr>
                            <th>Salarié</th>
                            <th>Type</th>
                            <th>Du</th>
                            <th>Au</th>
                            <th>Jours</th>
                        </tr>
                    </thead>
                    <tbody class="stats-absences-tbody"></tbody>
                </table>
            </div>
        `;

        // Listeners sur les checkboxes et le select mois
        filtreTypes.forEach(t => {
            document.getElementById('filtreStats_' + t).addEventListener('change', renderTableauAbsences);
        });
        document.getElementById('filtreStatsMois').addEventListener('change', renderTableauAbsences);

        document.getElementById('btnExportStatsPDF').addEventListener('click', async () => {
            const typesCoches = filtreTypes.filter(t => {
                const cb = document.getElementById('filtreStats_' + t);
                return cb && cb.checked;
            });
            const moisFiltre = parseInt(document.getElementById('filtreStatsMois').value);

            const filtered = absencesDetail.filter(a => {
                const typeOk = (a.type === 'CP_N' || a.type === 'CP_N1' || a.type === 'CP') ? typesCoches.includes('CP') : typesCoches.includes(a.type);
                if (!typeOk) return false;
                if (moisFiltre > 0) {
                    const moisDebut = parseInt(a.date_debut.substring(5, 7));
                    const moisFin = parseInt(a.date_fin.substring(5, 7));
                    if (moisDebut !== moisFiltre && moisFin !== moisFiltre) return false;
                }
                return true;
            });

            // Trier par salarié puis par type puis par date
            filtered.sort((a, b) => {
                const nomA = salariesMap[a.salarie_id] || '';
                const nomB = salariesMap[b.salarie_id] || '';
                if (nomA !== nomB) return nomA.localeCompare(nomB);
                const tA = (a.type === 'CP_N' || a.type === 'CP_N1') ? 'CP' : a.type;
                const tB = (b.type === 'CP_N' || b.type === 'CP_N1') ? 'CP' : b.type;
                if (tA !== tB) return tA.localeCompare(tB);
                return a.date_debut.localeCompare(b.date_debut);
            });

            const pdfData = filtered.map(a => ({
                salarie: salariesMap[a.salarie_id] || 'Inconnu',
                type: (a.type === 'CP_N' || a.type === 'CP_N1') ? 'CP' : a.type,
                du: formatDate(a.date_debut),
                au: formatDate(a.date_fin),
                jours: String(a.duree_jours || '-')
            }));

            try {
                await window.api.exporterStatsPDF({
                    annee: anneeStatistiques,
                    mois: moisFiltre,
                    types: typesCoches,
                    absences: pdfData
                });
            } catch (err) {
                console.error('Erreur export PDF stats:', err);
            }
        });

        renderTableauAbsences();

    } catch (error) {
        console.error('Erreur chargement statistiques:', error);
    }
}

// ========== DB BROWSER (Ctrl+DEBUG) ==========

let sequence = [];
const secretCode = ['d', 'e', 'b', 'u', 'g'];
let sequenceTimeout;

document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.ctrlKey && e.key.length === 1) {
        const letter = e.key.toLowerCase();
        sequence.push(letter);
        if (sequence.length > 5) sequence.shift();

        if (sequence.join('') === secretCode.join('')) {
            e.preventDefault();
            ouvrirDbBrowser();
            sequence = [];
            clearTimeout(sequenceTimeout);
        }

        clearTimeout(sequenceTimeout);
        sequenceTimeout = setTimeout(() => { sequence = []; }, 2000);
    }
});

let _dbBrowserCurrentTable = null;
let _dbBrowserCurrentPk = null;
let _dbBrowserColumns = [];

async function ouvrirDbBrowser() {
    const modal = document.getElementById('modalDbBrowser');
    modal.style.display = 'flex';
    await chargerTablesDbBrowser();
}

async function chargerTablesDbBrowser() {
    const container = document.getElementById('dbBrowserTables');
    container.innerHTML = '<p class="db-browser-loading">Chargement…</p>';
    try {
        const tables = await window.api.dbListTables();
        container.innerHTML = tables.map(t => `
            <div class="db-table-item" data-table="${t.name}">
                <span class="db-table-name">${t.name}</span>
                <span class="db-table-count">${t.rowCount}</span>
            </div>
        `).join('');
        container.querySelectorAll('.db-table-item').forEach(item => {
            item.addEventListener('click', () => chargerContenuTable(item.dataset.table));
        });
    } catch (err) {
        container.innerHTML = `<p class="db-browser-error">${err.message || err}</p>`;
    }
}

async function chargerContenuTable(tableName) {
    _dbBrowserCurrentTable = tableName;
    document.getElementById('dbBrowserTableTitle').textContent = tableName;
    document.querySelectorAll('.db-table-item').forEach(i => {
        i.classList.toggle('active', i.dataset.table === tableName);
    });
    document.getElementById('btnDbBrowserRefresh').disabled = false;
    document.getElementById('btnDbBrowserAddRow').disabled = false;

    const container = document.getElementById('dbBrowserTableContainer');
    const rowInfo = document.getElementById('dbBrowserRowInfo');
    container.innerHTML = '<p class="db-browser-loading">Chargement…</p>';

    try {
        const data = await window.api.dbGetTable(tableName, 500, 0);
        _dbBrowserCurrentPk = data.primaryKey;
        _dbBrowserColumns = data.columns;

        rowInfo.textContent = `${data.rows.length} / ${data.totalCount} lignes${data.primaryKey ? ' · clé : ' + data.primaryKey : ' · pas de clé primaire (lecture seule)'}`;

        if (data.rows.length === 0) {
            container.innerHTML = '<p class="db-browser-empty">Table vide.</p>';
            return;
        }

        const cols = data.columns.map(c => c.name);
        let html = '<table class="db-browser-table"><thead><tr>';
        for (const col of data.columns) {
            const pkMark = col.pk === 1 ? ' <span class="db-pk-mark" title="Clé primaire">🔑</span>' : '';
            html += `<th title="${col.type}${col.notnull ? ' NOT NULL' : ''}">${col.name}${pkMark}</th>`;
        }
        if (data.primaryKey) html += '<th class="db-actions-col"></th>';
        html += '</tr></thead><tbody>';

        for (const row of data.rows) {
            const pkValue = data.primaryKey ? row[data.primaryKey] : null;
            html += `<tr data-pk="${pkValue !== null && pkValue !== undefined ? String(pkValue).replace(/"/g, '&quot;') : ''}">`;
            for (const col of cols) {
                const val = row[col];
                const displayVal = val === null ? '<em class="db-null">NULL</em>' : String(val);
                const editable = data.primaryKey && col !== data.primaryKey;
                html += `<td class="${editable ? 'db-cell-editable' : ''}" data-col="${col}" title="Double-clic pour éditer">${escapeHtmlAdmin(displayVal)}</td>`;
            }
            if (data.primaryKey) {
                html += `<td class="db-actions-col"><button class="db-btn-delete-row" title="Supprimer la ligne"><i class="fa-solid fa-trash"></i></button></td>`;
            }
            html += '</tr>';
        }
        html += '</tbody></table>';
        container.innerHTML = html;

        // Édition inline
        container.querySelectorAll('.db-cell-editable').forEach(td => {
            td.addEventListener('dblclick', () => demarrerEditionCellule(td));
        });
        // Suppression ligne
        container.querySelectorAll('.db-btn-delete-row').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const tr = btn.closest('tr');
                const pkValue = tr.dataset.pk;
                const ok = await confirmModal({
                    titre: 'Supprimer la ligne',
                    message: `Supprimer la ligne ${_dbBrowserCurrentPk} = ${pkValue} de "${_dbBrowserCurrentTable}" ?\n\nIrréversible.`,
                    iconClass: 'fa-trash', confirmText: 'Supprimer', confirmClass: 'btn-danger'
                });
                if (ok) {
                    supprimerLigneDbBrowser(pkValue);
                }
            });
        });
    } catch (err) {
        container.innerHTML = `<p class="db-browser-error">Erreur : ${err.message || err}</p>`;
    }
}

function escapeHtmlAdmin(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
        .replace(/&lt;em class=&quot;db-null&quot;&gt;NULL&lt;\/em&gt;/g, '<em class="db-null">NULL</em>');
}

function demarrerEditionCellule(td) {
    if (td.querySelector('input')) return; // déjà en édition
    const original = td.textContent;
    const col = td.dataset.col;
    const tr = td.closest('tr');
    const pkValue = tr.dataset.pk;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'db-cell-input';
    input.value = original === 'NULL' ? '' : original;
    td.innerHTML = '';
    td.appendChild(input);
    input.focus();
    input.select();

    const annuler = () => {
        td.textContent = original === '' ? 'NULL' : original;
        if (original === '') td.innerHTML = '<em class="db-null">NULL</em>';
    };

    const sauver = async () => {
        const newVal = input.value;
        if (newVal === original) { annuler(); return; }
        try {
            await window.api.dbUpdateCell(_dbBrowserCurrentTable, _dbBrowserCurrentPk, pkValue, col, newVal);
            td.textContent = newVal;
            if (newVal === '') td.innerHTML = '<em class="db-null">NULL</em>';
            td.classList.add('db-cell-saved');
            setTimeout(() => td.classList.remove('db-cell-saved'), 600);
        } catch (err) {
            alerteModal('Erreur UPDATE', messageErreurIpc(err));
            annuler();
        }
    };

    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); annuler(); }
    });
    input.addEventListener('blur', sauver);
}

async function supprimerLigneDbBrowser(pkValue) {
    try {
        await window.api.dbDeleteRow(_dbBrowserCurrentTable, _dbBrowserCurrentPk, pkValue);
        await chargerContenuTable(_dbBrowserCurrentTable);
        await chargerTablesDbBrowser();
    } catch (err) {
        alerteModal('Erreur DELETE', messageErreurIpc(err));
    }
}

// Ajouter ligne
document.getElementById('btnDbBrowserAddRow').addEventListener('click', () => {
    if (!_dbBrowserCurrentTable) return;
    const modal = document.getElementById('modalDbBrowserAddRow');
    document.getElementById('dbAddRowTable').textContent = _dbBrowserCurrentTable;
    const form = document.getElementById('dbAddRowForm');
    const msg = document.getElementById('dbAddRowMsg');
    msg.style.display = 'none';

    form.innerHTML = _dbBrowserColumns.map(col => {
        const placeholder = col.dflt_value ? `défaut : ${col.dflt_value}` : (col.notnull ? 'obligatoire' : 'optionnel');
        const isPk = col.pk === 1;
        return `
            <div class="form-group-compact">
                <label>${col.name} <small style="color:#999">${col.type}${col.notnull ? ' · NOT NULL' : ''}${isPk ? ' · PK' : ''}</small></label>
                <input type="text" data-col="${col.name}" placeholder="${placeholder}" ${isPk && col.type.toUpperCase().includes('INT') ? 'disabled title="Auto-incrémenté"' : ''}>
            </div>
        `;
    }).join('');

    modal.style.display = 'flex';
});

document.getElementById('closeModalDbAddRow').addEventListener('click', () => {
    document.getElementById('modalDbBrowserAddRow').style.display = 'none';
});
document.getElementById('btnDbAddRowAnnuler').addEventListener('click', () => {
    document.getElementById('modalDbBrowserAddRow').style.display = 'none';
});
document.getElementById('btnDbAddRowOk').addEventListener('click', async () => {
    const form = document.getElementById('dbAddRowForm');
    const msg = document.getElementById('dbAddRowMsg');
    const inputs = form.querySelectorAll('input[data-col]');
    const values = {};
    inputs.forEach(input => {
        if (input.disabled) return;
        const col = input.dataset.col;
        const val = input.value;
        if (val !== '') values[col] = val;
    });

    try {
        await window.api.dbInsertRow(_dbBrowserCurrentTable, values);
        document.getElementById('modalDbBrowserAddRow').style.display = 'none';
        await chargerContenuTable(_dbBrowserCurrentTable);
        await chargerTablesDbBrowser();
    } catch (err) {
        msg.textContent = 'Erreur INSERT : ' + (err.message || err);
        msg.className = 'error-message';
        msg.style.display = 'block';
    }
});

// Boutons toolbar
document.getElementById('btnDbBrowserRefresh').addEventListener('click', () => {
    if (_dbBrowserCurrentTable) chargerContenuTable(_dbBrowserCurrentTable);
});

// SQL libre panel
document.getElementById('btnDbBrowserSqlToggle').addEventListener('click', () => {
    const panel = document.getElementById('dbBrowserSqlPanel');
    panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
});
document.getElementById('btnDbBrowserSqlClose').addEventListener('click', () => {
    document.getElementById('dbBrowserSqlPanel').style.display = 'none';
});
document.getElementById('btnDbBrowserSqlExec').addEventListener('click', async () => {
    const sql = document.getElementById('dbBrowserSqlInput').value.trim();
    const result = document.getElementById('dbBrowserSqlResult');
    if (!sql) { result.innerHTML = '<p class="db-browser-error">Aucune requête.</p>'; return; }

    result.innerHTML = '<p class="db-browser-loading">Exécution…</p>';
    try {
        const r = await window.api.dbExecRaw(sql);
        if (r.rows && r.rows.length > 0) {
            const cols = Object.keys(r.rows[0]);
            let html = `<p class="db-browser-success">${r.rows.length} ligne(s) retournée(s)</p><table class="db-browser-table"><thead><tr>`;
            cols.forEach(c => html += `<th>${c}</th>`);
            html += '</tr></thead><tbody>';
            r.rows.forEach(row => {
                html += '<tr>';
                cols.forEach(c => {
                    const v = row[c];
                    html += `<td>${v === null ? '<em class="db-null">NULL</em>' : escapeHtmlAdmin(String(v))}</td>`;
                });
                html += '</tr>';
            });
            html += '</tbody></table>';
            result.innerHTML = html;
        } else {
            result.innerHTML = `<p class="db-browser-success">OK · ${r.rowsAffected} ligne(s) affectée(s)</p>`;
        }
        // Rafraîchir table/sidebar si table courante modifiée
        if (_dbBrowserCurrentTable) await chargerContenuTable(_dbBrowserCurrentTable);
        await chargerTablesDbBrowser();
    } catch (err) {
        result.innerHTML = `<p class="db-browser-error">Erreur : ${err.message || err}</p>`;
    }
});

// Fermer modale DB browser
document.getElementById('closeModalDbBrowser').addEventListener('click', () => {
    document.getElementById('modalDbBrowser').style.display = 'none';
});
// ========== CODE SECRET POUR IMPORT EXCEL ==========
// Séquence : Ctrl+I, Ctrl+M, Ctrl+P, Ctrl+O, Ctrl+R, Ctrl+T

let sequenceImport = [];
const secretCodeImport = ['l', 'o', 'a', 'd'];
let sequenceTimeoutImport;

document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.ctrlKey && e.key.length === 1) {
        const letter = e.key.toLowerCase();

        sequenceImport.push(letter);

        if (sequenceImport.length > 4) {
            sequenceImport.shift();
        }

        if (sequenceImport.join('') === secretCodeImport.join('')) {
            e.preventDefault();
            document.getElementById('modalImport').style.display = 'flex';
            sequenceImport = [];
            clearTimeout(sequenceTimeoutImport);
        }

        clearTimeout(sequenceTimeoutImport);
        sequenceTimeoutImport = setTimeout(() => {
            sequenceImport = [];
        }, 2000);
    }
});

// ========== GESTION MODALE IMPORT ==========

// Fermer la modale
document.getElementById('closeModalImport').addEventListener('click', () => {
    document.getElementById('modalImport').style.display = 'none';
    resetImportModal();
});

// Sélection du fichier
document.getElementById('btnSelectFileImport').addEventListener('click', () => {
    document.getElementById('fileImportExcel').click();
});

// Lecture du fichier
document.getElementById('fileImportExcel').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    document.getElementById('fileNameImport').textContent = file.name;
    document.getElementById('fileSelectedImport').style.display = 'flex';
    
    // Lire le fichier
    try {
        const btn = document.getElementById('btnSelectFileImport');
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Lecture en cours...';
        
        const data = await lireExcelImport(file);
        
        // Afficher la prévisualisation
        afficherPreviewImport(data);
        
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-folder-open"></i> Sélectionner un autre fichier';
        
    } catch (error) {
        console.error('Erreur lecture fichier:', error);
        alerteModal('Lecture du fichier impossible', messageErreurIpc(error));
        
        document.getElementById('btnSelectFileImport').disabled = false;
        document.getElementById('btnSelectFileImport').innerHTML = '<i class="fa-solid fa-folder-open"></i> Sélectionner le fichier';
    }
});

// Retour à l'étape 1
document.getElementById('btnCancelImportModal').addEventListener('click', () => {
    document.getElementById('importStep2').style.display = 'none';
    document.getElementById('importStep1').style.display = 'block';
});

// Confirmer l'import
document.getElementById('btnConfirmImportModal').addEventListener('click', async () => {
    const btn = document.getElementById('btnConfirmImportModal');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Import en cours...';
    
    try {
        await executerImport();
    } catch (error) {
        console.error('Erreur import:', error);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-check"></i> Confirmer l\'import';
    }
});

// Fermer le résultat
document.getElementById('btnCloseImportResult').addEventListener('click', () => {
    document.getElementById('modalImport').style.display = 'none';
    resetImportModal();
});

// Réinitialiser la modale
function resetImportModal() {
    document.getElementById('importStep1').style.display = 'block';
    document.getElementById('importStep2').style.display = 'none';
    document.getElementById('importStep3').style.display = 'none';
    document.getElementById('fileImportExcel').value = '';
    document.getElementById('fileSelectedImport').style.display = 'none';
    document.getElementById('btnSelectFileImport').disabled = false;
    document.getElementById('btnSelectFileImport').innerHTML = '<i class="fa-solid fa-folder-open"></i> Sélectionner le fichier';
}

// Variable globale pour stocker les données
let dataImportGlobal = null;

// Fonction pour lire le fichier Excel
async function lireExcelImport(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                // cellDates: false (défaut) — on convertit nous-même les serials Excel via XLSX.SSF.parse_date_code
                // pour éviter les bugs DST/timezone que xlsx applique sur les Date JS
                const workbook = XLSX.read(data, { type: 'array' });

                if (!workbook.SheetNames.includes('Archives')) {
                    reject(new Error('Onglet "Archives" introuvable dans le fichier'));
                    return;
                }

                // Onglet Archives → absences
                const worksheet = workbook.Sheets['Archives'];
                const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: true, defval: null });
                const absences = parseDataExcel(jsonData);

                // Onglets "RECUP <Nom>" → heures de récup
                const heuresRecup = [];
                for (const sheetName of workbook.SheetNames) {
                    if (!sheetName.startsWith('RECUP ')) continue;
                    const ws = workbook.Sheets[sheetName];
                    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
                    const saisies = parseRecupSheet(rows, sheetName);
                    heuresRecup.push(...saisies);
                }

                resolve({ absences, heuresRecup });

            } catch (error) {
                reject(error);
            }
        };

        reader.onerror = () => reject(new Error('Erreur lecture fichier'));
        reader.readAsArrayBuffer(file);
    });
}

// Parse un onglet "RECUP <Nom Prenom>" et retourne les saisies normalisées
function parseRecupSheet(jsonData, sheetName) {
    // Nom du salarié : depuis le titre de l'onglet (priorité), fallback sur ligne 1 col A
    let personne = sheetName.replace(/^RECUP\s+/i, '').trim();
    if (jsonData.length > 1 && jsonData[1] && jsonData[1][0]) {
        const nomLigne = jsonData[1][0].toString().trim();
        if (nomLigne) personne = nomLigne;
    }

    // Trouver la ligne d'en-tête (chercher "IDENTIFICATION")
    let headerRow = -1;
    for (let i = 0; i < Math.min(10, jsonData.length); i++) {
        const row = jsonData[i];
        if (!row) continue;
        if (row[0] && row[0].toString().toUpperCase().includes('IDENTIFICATION')) {
            headerRow = i;
            break;
        }
    }
    if (headerRow === -1) return [];

    const saisies = [];
    for (let i = headerRow + 1; i < jsonData.length; i++) {
        const row = jsonData[i];
        if (!row) continue;
        const type = row[0] ? row[0].toString().trim().toUpperCase() : '';
        if (type !== 'H.SUP' && type !== 'RECUP') continue;

        const dateRaw = row[1];
        const date = parseDateUS(dateRaw);
        if (!date) continue;

        const objet = row[2] ? row[2].toString().trim() : '';
        const horaires = row[3] ? row[3].toString().trim() : '';
        const heuresPos = parseFloat(row[4]);
        const heuresNeg = parseFloat(row[5]);

        // Skip les RECUP "journée entière" : déjà importées via l'onglet Archives en tant qu'absence
        if (type === 'RECUP' && /journ[ée]e/i.test(horaires)) {
            continue;
        }

        let heures = NaN;
        if (type === 'H.SUP' && !isNaN(heuresPos)) heures = heuresPos;
        else if (type === 'RECUP' && !isNaN(heuresNeg)) heures = -heuresNeg;
        if (isNaN(heures) || heures === 0) continue;

        const commentaireParts = [];
        if (objet) commentaireParts.push(objet);
        if (horaires) commentaireParts.push(`(${horaires})`);
        const commentaire = commentaireParts.join(' ').trim();

        saisies.push({
            personne,
            date: formatDateISO(date),
            heures,
            commentaire: commentaire || null,
            type
        });
    }
    return saisies;
}

// Parse une date depuis cellule Excel : serial number Excel, Date JS, ou string D/M/YY FR / M/D/YY US
// Détection automatique du format string selon les valeurs (si une partie > 12, elle est forcément le jour)
function parseDateUS(value) {
    if (value == null || value === '') return null;

    // Cellule Excel formatée en date → serial number. On le convertit via SSF.parse_date_code
    // qui retourne {y, m, d} en UTC pure, sans bug DST/timezone
    if (typeof value === 'number') {
        if (typeof XLSX !== 'undefined' && XLSX.SSF && XLSX.SSF.parse_date_code) {
            const obj = XLSX.SSF.parse_date_code(value);
            if (obj && obj.y) {
                const dt = new Date(obj.y, obj.m - 1, obj.d);
                return isNaN(dt.getTime()) ? null : dt;
            }
        }
        return null;
    }

    if (value instanceof Date) {
        if (isNaN(value.getTime())) return null;
        // xlsx peut décaler les Date JS d'~1 sec selon DST → on corrige via les composants UTC
        // décalés de l'offset local pour retomber sur le bon jour (lecture en local timezone)
        const adjusted = new Date(value.getTime() - value.getTimezoneOffset() * 60000 + 12 * 3600 * 1000);
        return new Date(adjusted.getUTCFullYear(), adjusted.getUTCMonth(), adjusted.getUTCDate());
    }
    const parts = value.toString().split('/');
    if (parts.length !== 3) return null;
    const a = parseInt(parts[0]);
    const b = parseInt(parts[1]);
    let y = parseInt(parts[2]);
    if (isNaN(a) || isNaN(b) || isNaN(y)) return null;
    if (y < 100) y = y < 50 ? 2000 + y : 1900 + y;

    let day, month;
    if (a > 12 && b <= 12) {
        // parts[0] est forcément le jour → format FR (D/M/Y)
        day = a; month = b;
    } else if (b > 12 && a <= 12) {
        // parts[1] est forcément le jour → format US (M/D/Y)
        day = b; month = a;
    } else if (a <= 12 && b <= 12) {
        // Ambigu : par défaut format français (D/M/Y) puisque le fichier vient d'un contexte FR
        day = a; month = b;
    } else {
        return null; // les deux > 12 : invalide
    }

    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const dt = new Date(y, month - 1, day);
    if (isNaN(dt.getTime())) return null;
    return dt;
}

// Parser les données Excel
// Parser les données Excel
function parseDataExcel(jsonData) {
    // Trouver la ligne d'en-tête (chercher "PERSONNE")
    let headerRow = -1;
    let colonnePersonne = -1;
    
    for (let i = 0; i < Math.min(10, jsonData.length); i++) {
        for (let j = 0; j < jsonData[i].length; j++) {
            if (jsonData[i][j] && jsonData[i][j].toString().includes('PERSONNE')) {
                headerRow = i;
                colonnePersonne = j;
                break;
            }
        }
        if (headerRow !== -1) break;
    }
    
    if (headerRow === -1) {
        throw new Error('En-tête introuvable (colonne PERSONNE non trouvée)');
    }
    
    console.log(`📌 En-tête trouvé ligne ${headerRow}, colonne PERSONNE à l'index ${colonnePersonne}`);
    
    const data = [];
    
    // Parser chaque ligne
    for (let i = headerRow + 1; i < jsonData.length; i++) {
        const row = jsonData[i];
        
        // Ignorer les lignes vides
        if (!row || row.length === 0) continue;
        
        // Lire PERSONNE à l'index détecté
        const personne = row[colonnePersonne] ? row[colonnePersonne].toString().trim() : '';
        if (!personne || personne === '') continue;
        
        // Les autres colonnes sont décalées selon colonnePersonne
        const ligne = {
            personne: personne,
            date: row[colonnePersonne + 1] ? row[colonnePersonne + 1] : '', // Date d'absence
            nature: row[colonnePersonne + 2] ? row[colonnePersonne + 2].toString().trim() : '', // Nature
            jour: row[colonnePersonne + 3] ? parseInt(row[colonnePersonne + 3]) : 0,
            mois: row[colonnePersonne + 4] ? parseInt(row[colonnePersonne + 4]) : 0,
            annee: row[colonnePersonne + 5] ? parseInt(row[colonnePersonne + 5]) : 0,
            duree: row[colonnePersonne + 6] ? parseFloat(row[colonnePersonne + 6]) : 1,
            periode: row[colonnePersonne + 7] ? row[colonnePersonne + 7].toString().trim() : 'Journée'
        };
        
        data.push(ligne);
    }
    
    return data;
}

// Afficher la prévisualisation
function afficherPreviewImport(data) {
    dataImportGlobal = data;

    const absences = data.absences || [];
    const heuresRecup = data.heuresRecup || [];

    // Statistiques absences
    const personnesAbs = [...new Set(absences.map(d => d.personne))];
    const anneesAbs = [...new Set(absences.map(d => d.annee))];

    // Statistiques heures récup
    const personnesRecup = [...new Set(heuresRecup.map(h => h.personne))];
    const anneesRecup = [...new Set(heuresRecup.map(h => new Date(h.date).getFullYear()))];
    const totalHsup = heuresRecup.filter(h => h.type === 'H.SUP').length;
    const totalRecup = heuresRecup.filter(h => h.type === 'RECUP').length;

    document.getElementById('previewStatsImport').innerHTML = `
        <p><strong>Absences (onglet Archives)</strong></p>
        <p>${absences.length} lignes — ${personnesAbs.length} personne(s) — années ${anneesAbs.sort().join(', ') || '—'}</p>
        ${heuresRecup.length > 0 ? `
            <p style="margin-top:10px;"><strong>Heures de récupération (onglets RECUP)</strong></p>
            <p>${heuresRecup.length} saisies (${totalHsup} H.SUP / ${totalRecup} RECUP) — ${personnesRecup.length} personne(s) — années ${anneesRecup.sort().join(', ') || '—'}</p>
        ` : '<p style="margin-top:10px; color:var(--text-secondary);">Aucun onglet "RECUP &lt;Nom&gt;" trouvé.</p>'}
    `;

    // Tableau preview absences
    const preview = absences.slice(0, 10);
    let tableHTML = `
        <h5 style="margin-bottom:6px;">Aperçu des absences</h5>
        <table>
            <thead>
                <tr>
                    <th>Personne</th>
                    <th>Date</th>
                    <th>Nature</th>
                    <th>Durée</th>
                </tr>
            </thead>
            <tbody>
    `;
    preview.forEach(ligne => {
        tableHTML += `
            <tr>
                <td>${ligne.personne}</td>
                <td>${ligne.jour}/${ligne.mois}/${ligne.annee}</td>
                <td>${ligne.nature}</td>
                <td>${ligne.duree}j</td>
            </tr>
        `;
    });
    tableHTML += '</tbody></table>';
    if (absences.length > 10) {
        tableHTML += `<p style="text-align: center; color: #999; margin-top: 10px;">... et ${absences.length - 10} autres absences</p>`;
    }

    // Tableau preview heures récup
    if (heuresRecup.length > 0) {
        const previewR = heuresRecup.slice(0, 10);
        tableHTML += `
            <h5 style="margin-top:14px; margin-bottom:6px;">Aperçu des heures de récupération</h5>
            <table>
                <thead>
                    <tr>
                        <th>Personne</th>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Heures</th>
                        <th>Commentaire</th>
                    </tr>
                </thead>
                <tbody>
        `;
        previewR.forEach(h => {
            const heuresAffich = (h.heures > 0 ? '+' : '') + h.heures.toFixed(2).replace(/\.?0+$/, '') + 'h';
            tableHTML += `
                <tr>
                    <td>${h.personne}</td>
                    <td>${new Date(h.date).toLocaleDateString('fr-FR')}</td>
                    <td>${h.type}</td>
                    <td style="color:${h.heures > 0 ? 'var(--bleu)' : 'var(--rouge)'}; font-weight:600;">${heuresAffich}</td>
                    <td>${h.commentaire || ''}</td>
                </tr>
            `;
        });
        tableHTML += '</tbody></table>';
        if (heuresRecup.length > 10) {
            tableHTML += `<p style="text-align: center; color: #999; margin-top: 10px;">... et ${heuresRecup.length - 10} autres saisies</p>`;
        }
    }

    document.getElementById('previewTableImport').innerHTML = tableHTML;

    // Passer à l'étape 2
    document.getElementById('importStep1').style.display = 'none';
    document.getElementById('importStep2').style.display = 'block';
}

// Fonction pour exécuter l'import (on va la coder après)
// Fonction pour exécuter l'import
async function executerImport() {
    try {
        // Passer à l'étape 3
        document.getElementById('importStep2').style.display = 'none';
        document.getElementById('importStep3').style.display = 'block';
        
        document.getElementById('importResultModal').innerHTML = `
            <div style="text-align: center; padding: 40px;">
                <i class="fa-solid fa-spinner fa-spin" style="font-size: 3em; color: var(--bleu);"></i>
                <p style="margin-top: 20px; font-size: 1.1em;">Import en cours...</p>
            </div>
        `;
        
        // Compatibilité : si l'appel renvoie encore un array (anciens flux), on l'enveloppe
        const payload = Array.isArray(dataImportGlobal)
            ? { absences: dataImportGlobal, heuresRecup: [] }
            : (dataImportGlobal || { absences: [], heuresRecup: [] });
        const absencesData = payload.absences || [];
        const heuresRecupData = payload.heuresRecup || [];

        // Regrouper les absences par personne
        const parPersonne = {};
        absencesData.forEach(ligne => {
            if (!parPersonne[ligne.personne]) {
                parPersonne[ligne.personne] = [];
            }
            parPersonne[ligne.personne].push(ligne);
        });
        
        // Statistiques
        let nbAbsencesCreees = 0;
        let nbDoublons = 0;
        let nbErreursPersonne = 0;
        let nbErreursLignes = 0;
        const details = [];
        const erreurs = [];
        
        // Pour chaque personne
        for (const [nomComplet, lignes] of Object.entries(parPersonne)) {
            try {
                // Chercher le salarié dans la base
                const salarie = await trouverSalarie(nomComplet);
                
                if (!salarie) {
                    nbErreursPersonne++;
                    erreurs.push(`❌ ${nomComplet} : Salarié introuvable dans la base`);
                    continue;
                }
                
                // Trier par date
                lignes.sort((a, b) => {
                    const dateA = new Date(a.annee, a.mois - 1, a.jour);
                    const dateB = new Date(b.annee, b.mois - 1, b.jour);
                    return dateA - dateB;
                });
                
                // Regrouper les jours consécutifs
                const absences = regrouperAbsencesConsecutives(lignes);
                
                // Créer les absences
                for (const absence of absences) {
                    try {
                        await creerAbsenceImport(salarie.id, absence);
                        nbAbsencesCreees++;
                    } catch (error) {
                        if (error.message.includes('Doublon')) {
                            nbDoublons++;
                        } else {
                            nbErreursLignes++;
                            erreurs.push(`❌ ${nomComplet} (${absence.date_debut} - ${absence.date_fin}) : ${error.message}`);
                        }
                    }
                }
                
                details.push(`✅ ${nomComplet} : ${absences.length} absence(s) créée(s)`);

            } catch (error) {
                nbErreursPersonne++;
                erreurs.push(`❌ ${nomComplet} : ${error.message}`);
            }
        }

        // ===== Import des heures de récupération (onglets RECUP <Nom>) =====
        const parPersonneRecup = {};
        heuresRecupData.forEach(h => {
            if (!parPersonneRecup[h.personne]) parPersonneRecup[h.personne] = [];
            parPersonneRecup[h.personne].push(h);
        });

        let nbRecupCreees = 0;
        let nbRecupDoublons = 0;
        let nbRecupInconnus = 0;
        let nbRecupErreurs = 0;

        for (const [nomComplet, lignes] of Object.entries(parPersonneRecup)) {
            try {
                const salarie = await trouverSalarie(nomComplet);
                if (!salarie) {
                    nbRecupInconnus++;
                    erreurs.push(`❌ ${nomComplet} : Salarié inconnu (onglet RECUP ignoré, ${lignes.length} saisie(s) non importée(s))`);
                    continue;
                }

                const existantes = await window.api.getHeuresSup(salarie.id);
                let cree = 0;
                let dbl = 0;

                for (const ligne of lignes) {
                    const doublon = existantes.find(e =>
                        e.date === ligne.date &&
                        Math.abs(Number(e.heures) - ligne.heures) < 0.001 &&
                        (e.commentaire || null) === (ligne.commentaire || null)
                    );
                    if (doublon) { dbl++; nbRecupDoublons++; continue; }

                    try {
                        const annee = new Date(ligne.date).getFullYear();
                        await window.api.ajouterRecup({
                            salarie_id: salarie.id,
                            annee,
                            heures: ligne.heures,
                            date: ligne.date,
                            commentaire: ligne.commentaire,
                            source: 'import_excel'
                        });
                        existantes.push({ date: ligne.date, heures: ligne.heures, commentaire: ligne.commentaire });
                        cree++;
                        nbRecupCreees++;
                    } catch (errLigne) {
                        nbRecupErreurs++;
                        erreurs.push(`❌ ${nomComplet} (${ligne.date}, ${ligne.heures}h) : ${errLigne.message}`);
                    }
                }

                details.push(`📋 ${nomComplet} : ${cree} saisie(s) récup importée(s)${dbl > 0 ? `, ${dbl} doublon(s)` : ''}`);
            } catch (error) {
                nbRecupErreurs++;
                erreurs.push(`❌ ${nomComplet} (récup) : ${error.message}`);
            }
        }

        // Log dans historique_traitements
        try {
            await window.api.logHistoriqueTraitement({
                type: 'IMPORT_EXCEL',
                annee: new Date().getFullYear(),
                nb_salaries_traites: Object.keys(parPersonne).length - nbErreursPersonne,
                details: `Absences : ${nbAbsencesCreees} créée(s), ${nbDoublons} doublon(s), ${nbErreursLignes} erreur(s), ${nbErreursPersonne} introuvable(s) | Récup : ${nbRecupCreees} créée(s), ${nbRecupDoublons} doublon(s), ${nbRecupErreurs} erreur(s), ${nbRecupInconnus} salarié(s) inconnu(s)`,
                statut: (nbErreursPersonne === 0 && nbErreursLignes === 0 && nbRecupInconnus === 0 && nbRecupErreurs === 0) ? 'success' : 'partial',
                message_erreur: erreurs.length > 0 ? erreurs.join(' | ') : ''
            });
        } catch (logErr) {
            console.error('Erreur log historique:', logErr);
        }

        // Afficher le résultat
        let resultHTML = '';
        const okGlobal = (nbErreursPersonne === 0 && nbErreursLignes === 0 && nbRecupInconnus === 0 && nbRecupErreurs === 0);

        if (okGlobal) {
            resultHTML += `
                <div class="import-success">
                    <h4>✅ Import réussi !</h4>
                    <p><strong>${nbAbsencesCreees}</strong> absence(s) créée(s) pour <strong>${Object.keys(parPersonne).length}</strong> personne(s)</p>
                    ${nbDoublons > 0 ? `<p><strong>${nbDoublons}</strong> doublon(s) absence(s) ignoré(s)</p>` : ''}
                    ${heuresRecupData.length > 0 ? `<p><strong>${nbRecupCreees}</strong> saisie(s) récup importée(s)${nbRecupDoublons > 0 ? ` — ${nbRecupDoublons} doublon(s) ignoré(s)` : ''}</p>` : ''}
                </div>
            `;
        } else {
            resultHTML += `
                <div class="import-error">
                    <h4>⚠️ Import terminé avec des avertissements</h4>
                    <p><strong>${nbAbsencesCreees}</strong> absence(s) créée(s)</p>
                    ${nbDoublons > 0 ? `<p><strong>${nbDoublons}</strong> doublon(s) absence(s) ignoré(s)</p>` : ''}
                    ${nbErreursPersonne > 0 ? `<p><strong>${nbErreursPersonne}</strong> personne(s) non trouvée(s)</p>` : ''}
                    ${nbErreursLignes > 0 ? `<p><strong>${nbErreursLignes}</strong> ligne(s) absence(s) en erreur</p>` : ''}
                    ${heuresRecupData.length > 0 ? `<p style="margin-top:8px;"><strong>${nbRecupCreees}</strong> saisie(s) récup importée(s)${nbRecupDoublons > 0 ? ` — ${nbRecupDoublons} doublon(s)` : ''}</p>` : ''}
                    ${nbRecupInconnus > 0 ? `<p><strong>${nbRecupInconnus}</strong> salarié(s) inconnu(s) sur les onglets RECUP</p>` : ''}
                    ${nbRecupErreurs > 0 ? `<p><strong>${nbRecupErreurs}</strong> erreur(s) sur les saisies récup</p>` : ''}
                </div>
            `;
        }
        
        // Détails
        resultHTML += '<div class="import-details">';
        
        if (details.length > 0) {
            resultHTML += '<h5>✅ Succès :</h5>';
            details.forEach(d => {
                resultHTML += `<div class="import-detail-item">${d}</div>`;
            });
        }
        
        if (erreurs.length > 0) {
            resultHTML += '<h5 style="margin-top: 15px;">❌ Erreurs :</h5>';
            erreurs.forEach(e => {
                resultHTML += `<div class="import-detail-item" style="border-left-color: #dc3545;">${e}</div>`;
            });
        }
        
        resultHTML += '</div>';
        
        document.getElementById('importResultModal').innerHTML = resultHTML;
        
    } catch (error) {
        console.error('Erreur import:', error);
        document.getElementById('importResultModal').innerHTML = `
            <div class="import-error">
                <h4>❌ Erreur critique</h4>
                <p>${error.message}</p>
            </div>
        `;
    }
}

// Fonction pour trouver un salarié par nom complet
async function trouverSalarie(nomComplet) {
    const salaries = await window.api.getAllSalaries();
    
    // Essayer différents formats
    const formats = [
        nomComplet.toUpperCase(),
        nomComplet.toLowerCase(),
        // "NOM Prenom" -> chercher par nom et prénom
    ];
    
    // Extraire nom et prénom
    const parts = nomComplet.split(' ');
    
    for (const salarie of salaries) {
        const nomSalarie = `${salarie.nom} ${salarie.prenom}`;
        const nomSalarieInverse = `${salarie.prenom} ${salarie.nom}`;
        
        if (nomSalarie.toUpperCase() === nomComplet.toUpperCase() ||
            nomSalarieInverse.toUpperCase() === nomComplet.toUpperCase()) {
            return salarie;
        }
        
        // Essayer avec juste le nom
        if (parts.length >= 2) {
            const nom = parts[0];
            const prenom = parts.slice(1).join(' ');
            
            if (salarie.nom.toUpperCase() === nom.toUpperCase() &&
                salarie.prenom.toUpperCase() === prenom.toUpperCase()) {
                return salarie;
            }
        }
    }
    
    return null;
}

// Fonction pour regrouper les absences consécutives
function regrouperAbsencesConsecutives(lignes) {
    const absences = [];
    let absenceCourante = null;
    
    lignes.forEach((ligne, index) => {
        const dateJour = new Date(ligne.annee, ligne.mois - 1, ligne.jour);
        
        // Mapper le type
        let type = 'CP_N';
        const natureLower = ligne.nature.toLowerCase();
        if (natureLower.includes('maladie') || natureLower.includes('arrêt') || natureLower.includes('arret')) type = 'MALADIE';
        else if (natureLower.includes('recup')) type = 'RECUP';
        else if (natureLower.includes('rtt')) type = 'RTT';
        else if (natureLower.includes('anticipé')) type = 'CP_N';
        else if (natureLower.includes('cp')) type = 'CP_N';
        
        if (!absenceCourante) {
            // Première absence
            absenceCourante = {
                type,
                date_debut: formatDateISO(dateJour),
                date_fin: formatDateISO(dateJour),
                duree_jours: ligne.duree,
                duree_heures: ligne.duree * 7
            };
        } else {
            // Vérifier si c'est le jour suivant et même type
            const dateFinCourante = new Date(absenceCourante.date_fin);
            const jourSuivant = new Date(dateFinCourante);
            jourSuivant.setDate(jourSuivant.getDate() + 1);
            
            // Ignorer les weekends
            while (jourSuivant.getDay() === 0 || jourSuivant.getDay() === 6) {
                jourSuivant.setDate(jourSuivant.getDate() + 1);
            }
            
            if (formatDateISO(dateJour) === formatDateISO(jourSuivant) && type === absenceCourante.type) {
                // Prolonger l'absence courante
                absenceCourante.date_fin = formatDateISO(dateJour);
                absenceCourante.duree_jours += ligne.duree;
                absenceCourante.duree_heures += ligne.duree * 7;
            } else {
                // Nouvelle absence
                absences.push(absenceCourante);
                absenceCourante = {
                    type,
                    date_debut: formatDateISO(dateJour),
                    date_fin: formatDateISO(dateJour),
                    duree_jours: ligne.duree,
                    duree_heures: ligne.duree * 7
                };
            }
        }
        
        // Dernière ligne
        if (index === lignes.length - 1 && absenceCourante) {
            absences.push(absenceCourante);
        }
    });
    
    return absences;
}

// Fonction pour formater une date en ISO
function formatDateISO(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

// Fonction pour créer une absence (avec détection doublons)
async function creerAbsenceImport(salarieId, absence) {
    // Vérifier si une absence identique existe déjà
    const existantes = await window.api.getAbsences(salarieId);
    const doublon = existantes.find(a =>
        a.date_debut === absence.date_debut &&
        a.date_fin === absence.date_fin &&
        a.type === absence.type
    );
    if (doublon) {
        throw new Error('Doublon détecté (absence déjà existante)');
    }

    const absenceData = {
        salarie_id: salarieId,
        type: absence.type,
        date_debut: absence.date_debut,
        date_fin: absence.date_fin,
        duree_jours: absence.duree_jours,
        duree_heures: absence.duree_heures,
        commentaire: 'Import historique',
        autoValide: true,
        skipNotification: true
    };

    return await window.api.createAbsence(absenceData);
}
// Écouter les traitements automatiques depuis le main process
if (window.api.onTraitementAutomatique) {
    window.api.onTraitementAutomatique((data) => {
        console.log('Traitement automatique reçu:', data);

        // Demande retirée par le salarié → juste refresh silencieux du bandeau
        if (data.type === 'demande_supprimee') {
            loadDemandesEnAttente();
            return;
        }

        // Absence supprimée par un admin (notif ciblée user) → pas de toast côté admin :
        // l'admin qui a fait l'action a déjà son toast custom dans flowSuppressionCp ;
        // les autres admins (multi-poste) verront le changement au prochain refresh calendrier/polling 30s.
        if (data.type === 'absence_supprimee') {
            return;
        }

        // Notifs du workflow de validation — toast direct + refresh bandeau/badge
        if (data.type === 'demande_conge' || data.type === 'demande_validee' || data.type === 'demande_refusee'
            || data.type === 'demande_recup' || data.type === 'recup_validee' || data.type === 'recup_refusee') {
            // Si la notif est ciblée vers un user spécifique, n'afficher que sur son poste
            if (data.user_id && data.user_id !== user.id) return;
            const statutToast = data.statut === 'error' ? 'error'
                              : data.statut === 'success' ? 'success'
                              : 'partial'; // info mappé à partial (bleu/orange doux)
            afficherNotificationPersistante(statutToast, data.titre || 'Notification', data.message || '', undefined, data.id);
            chargerNotificationsNonLues();
            loadDemandesEnAttente();
            return;
        }

        const typeLabel = data.type === 'CP_ANNUEL' ? 'CP Annuel'
            : data.type === 'RTT_ANNUEL' ? 'RTT Annuel'
            : (typeof data.type === 'string' && data.type.startsWith('CP_MENSUEL')) ? 'CP Mensuel'
            : data.type;

        if (data.statut === 'success') {
            afficherNotificationPersistante(
                'success',
                `Traitement ${typeLabel} effectué`,
                `${data.nbSalaries} salarié(s) traité(s) avec succès`
            );
        } else {
            afficherNotificationPersistante(
                'error',
                `Erreur traitement ${typeLabel}`,
                data.erreurs ? data.erreurs.join(', ') : 'Une erreur est survenue'
            );
        }

        // Rafraîchir le badge depuis la DB (la notif y est sauvegardée)
        chargerNotificationsNonLues();

        // Recharger l'historique
        chargerHistoriqueTraitements();
    });
}
// ========== CODE SECRET POUR EXPORT EXCEL ==========
// Séquence : Ctrl+S, Ctrl+A, Ctrl+V, Ctrl+E

let sequenceExport = [];
const secretCodeExport = ['s', 'a', 'v', 'e'];
let sequenceTimeoutExport;

document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.ctrlKey && e.key.length === 1) {
        const letter = e.key.toLowerCase();

        sequenceExport.push(letter);

        if (sequenceExport.length > 4) {
            sequenceExport.shift();
        }

        if (sequenceExport.join('') === secretCodeExport.join('')) {
            e.preventDefault();
            executerExport();
            sequenceExport = [];
            clearTimeout(sequenceTimeoutExport);
        }

        clearTimeout(sequenceTimeoutExport);
        sequenceTimeoutExport = setTimeout(() => {
            sequenceExport = [];
        }, 2000);
    }
});
// ========== FONCTION EXPORT EXCEL ==========

async function executerExport() {
    try {
        afficherNotificationPersistante('success', '📊 Export en cours...', 'Génération du fichier Excel');
        
        // Récupérer toutes les données
        const salaries = await window.api.getAllSalaries();
        const annee = new Date().getFullYear();
        
        // Créer un nouveau workbook
        const wb = XLSX.utils.book_new();
        
        // ========== ONGLET 1 : SOLDES ==========
        const dataSoldes = [
            ['Nom', 'Prénom', 'Email', 'Type Contrat', 'Arrêt maladie', 'RTT', 'Récup', 'CP N-1', 'CP N', 'RTT', 'Récup (h)']
        ];
        
        for (const salarie of salaries) {
            if (salarie.actif !== 1) continue;
            
            const soldes = await window.api.getSoldes(salarie.id, annee);
            
            dataSoldes.push([
                salarie.nom,
                salarie.prenom,
                salarie.email,
                salarie.type_contrat,
                salarie.en_arret_maladie ? 'Oui' : 'Non',
                salarie.a_droit_rtt ? 'Oui' : 'Non',
                salarie.a_droit_recup ? 'Oui' : 'Non',
                soldes ? soldes.cp_n1 : 0,
                soldes ? soldes.cp_n : 0,
                soldes ? soldes.rtt : 0,
                soldes ? soldes.recup_heures : 0
            ]);
        }
        
        const wsSoldes = XLSX.utils.aoa_to_sheet(dataSoldes);
        
        // Largeur des colonnes
        wsSoldes['!cols'] = [
            { wch: 15 }, // Nom
            { wch: 15 }, // Prénom
            { wch: 25 }, // Email
            { wch: 12 }, // Contrat
            { wch: 10 }, // CP/mois
            { wch: 8 },  // RTT
            { wch: 8 },  // Récup
            { wch: 10 }, // CP N-1
            { wch: 10 }, // CP N
            { wch: 10 }, // RTT solde
            { wch: 12 }  // Récup h
        ];
        
        XLSX.utils.book_append_sheet(wb, wsSoldes, 'Soldes');
        
        // ========== ONGLET : ARCHIVES (FORMAT EXACT IMPORT) ==========
const dataArchives = [
    ['', '', '', 'PERSONNE', 'Date d\'absence', 'Nature d\'absence', 'jour', 'mois', 'année', 'journée entiere ou demi journée', 'matin / apres-midi ou Journée']
];

// Pour chaque salarié, récupérer toutes les absences
for (const salarie of salaries) {
    const absences = await window.api.getAbsences(salarie.id);
    
    for (const absence of absences) {
        // Mapper le type vers le format import
        let natureAbsence = 'CP anticipé';
        if (absence.type === 'RTT') natureAbsence = 'RTT';
        else if (absence.type === 'RECUP') natureAbsence = 'RECUP';
        else if (absence.type === 'CP_N1') natureAbsence = 'CP anticipé';
        else if (absence.type === 'CP_N') natureAbsence = 'CP anticipé';
        else if (absence.type === 'MALADIE') natureAbsence = 'MALADIE';
        
        // Décomposer l'absence en jours individuels
        const dateDebut = new Date(absence.date_debut);
        const dateFin = new Date(absence.date_fin);
        
        // Si c'est une demi-journée unique
        if (absence.duree_jours < 1 && dateDebut.getTime() === dateFin.getTime()) {
            const jour = dateDebut.getDate();
            const mois = dateDebut.getMonth() + 1;
            const anneeAbs = dateDebut.getFullYear();
            
            // Date Excel (nombre de jours depuis 1900)
            const dateExcel = new Date(anneeAbs, mois - 1, jour);
            
            dataArchives.push([
                '', '', '', // Colonnes A, B, C vides
                `${salarie.nom} ${salarie.prenom}`,
                dateExcel,
                natureAbsence,
                jour,
                mois,
                anneeAbs,
                0.5,
                'AM'
            ]);
        } else {
            // Décomposer en jours ouvrés uniquement
            let currentDate = new Date(dateDebut);

            while (currentDate <= dateFin) {
                const dayOfWeek = currentDate.getDay();
                // Ignorer weekends (0 = dimanche, 6 = samedi)
                if (dayOfWeek !== 0 && dayOfWeek !== 6) {
                    const jour = currentDate.getDate();
                    const mois = currentDate.getMonth() + 1;
                    const anneeAbs = currentDate.getFullYear();

                    dataArchives.push([
                        '', '', '',
                        `${salarie.nom} ${salarie.prenom}`,
                        new Date(anneeAbs, mois - 1, jour),
                        natureAbsence,
                        jour,
                        mois,
                        anneeAbs,
                        1,
                        'Journée'
                    ]);
                }

                currentDate.setDate(currentDate.getDate() + 1);
            }
        }
}
}

const wsArchives = XLSX.utils.aoa_to_sheet(dataArchives);

// Largeur des colonnes
wsArchives['!cols'] = [
    { wch: 5 },  // A vide
    { wch: 5 },  // B vide
    { wch: 5 },  // C vide
    { wch: 25 }, // D PERSONNE
    { wch: 15 }, // E Date
    { wch: 20 }, // F Nature
    { wch: 8 },  // G jour
    { wch: 8 },  // H mois
    { wch: 8 },  // I année
    { wch: 12 }, // J durée
    { wch: 30 }  // K période
];

// Formater les dates en format date Excel
const range = XLSX.utils.decode_range(wsArchives['!ref']);
for (let R = range.s.r + 1; R <= range.e.r; ++R) {
    const cellAddress = XLSX.utils.encode_cell({ r: R, c: 4 }); // Colonne E
    if (wsArchives[cellAddress] && wsArchives[cellAddress].v instanceof Date) {
        wsArchives[cellAddress].t = 'd';
        wsArchives[cellAddress].z = 'dd/mm/yyyy';
    }
}

XLSX.utils.book_append_sheet(wb, wsArchives, 'Archives');
        
        // ========== GÉNÉRATION ET TÉLÉCHARGEMENT ==========
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbout], { type: 'application/octet-stream' });
        
        // Créer un lien de téléchargement
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Export_Conges_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        afficherNotificationPersistante('success', '✅ Export réussi !', 'Le fichier a été téléchargé');
        
    } catch (error) {
        console.error('Erreur export:', error);
        afficherNotificationPersistante('error', '❌ Erreur export', error.message);
    }
}
// ========== CHARGEMENT DES NOTIFICATIONS NON LUES ==========

async function chargerNotificationsNonLues() {
    try {
        const notifications = await window.api.getNotificationsNonLues(user.id);
        console.log('📬 Notifications non lues:', notifications.length);
        window._notificationsEnAttente = notifications;
        mettreAJourBadge(notifications.length);
    } catch (error) {
        console.error('Erreur chargement notifications:', error);
    }
}

// Au démarrage du dashboard, affiche un toast par notification non lue.
// Pour les notifications de traitement (type 'traitement'), on dédupli­que par catégorie
// pour ne pas spammer l'admin qui ne s'est pas connecté pendant plusieurs mois :
// une seule entrée garde la plus récente de chaque groupe (CP mensuel / CP annuel / RTT annuel).
function afficherToastsAuDemarrage(notifications) {
    if (!notifications || notifications.length === 0) return;

    // notifications est déjà triée par date_creation DESC côté handler
    const groupesVus = new Set();
    const aAfficher = [];

    for (const notif of notifications) {
        const titre = notif.titre || '';
        let groupe = null;
        if (notif.type === 'traitement') {
            if (/^Traitement CP mensuel/i.test(titre)) groupe = 'cp_mensuel';
            else if (/^Basculement CP/i.test(titre)) groupe = 'cp_annuel';
            else if (/RTT Annuel|Traitement RTT/i.test(titre)) groupe = 'rtt_annuel';
        }

        if (groupe) {
            if (groupesVus.has(groupe)) continue; // une plus récente est déjà gardée
            groupesVus.add(groupe);
        }
        aAfficher.push(notif);
    }

    // Réafficher dans l'ordre chronologique (plus ancien en premier, plus récent en dernier
    // pour que la dernière notif vue par l'admin soit la plus récente).
    aAfficher.reverse();

    for (const notif of aAfficher) {
        const statut = notif.statut === 'error' ? 'error'
                     : notif.statut === 'partial' ? 'partial'
                     : notif.statut === 'info' ? 'partial'
                     : 'success';
        afficherNotificationPersistante(statut, notif.titre, notif.message, undefined, notif.id);
    }
}

function mettreAJourBadge(count) {
    const badge = document.getElementById('notifBadge');
    if (!badge) return;
    if (count > 0) {
        badge.textContent = count;
        badge.style.display = 'flex';
    } else {
        badge.style.display = 'none';
    }
}

function renderNotifDropdown(notifications) {
    const list = document.getElementById('notifList');
    if (!list) return;

    if (!notifications || notifications.length === 0) {
        list.innerHTML = '<p class="notif-vide">Aucune notification</p>';
        return;
    }

    list.innerHTML = notifications.map(notif => {
        const statut = notif.statut;
        const type = notif.type || '';
        // Icône par type pour les notifs workflow, sinon par statut
        const icon = type === 'demande_conge' ? 'fa-clock'
                   : type === 'demande_validee' ? 'fa-circle-check'
                   : type === 'demande_refusee' ? 'fa-circle-xmark'
                   : statut === 'success' ? 'fa-check-circle'
                   : statut === 'info' ? 'fa-circle-info'
                   : 'fa-exclamation-circle';
        const cssClass = statut === 'success' ? 'success'
                       : statut === 'partial' ? 'partial'
                       : statut === 'info' ? 'partial'
                       : 'error';

        let dateFormatee = '';
        if (notif.date_creation) {
            const dateStr = notif.date_creation.includes('Z') ? notif.date_creation : notif.date_creation + 'Z';
            const date = new Date(dateStr);
            dateFormatee = date.toLocaleString('fr-FR', {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'
            });
        }

        return `
            <div class="notif-item ${cssClass}" data-notif-id="${notif.id}">
                <div class="notif-item-icon">
                    <i class="fa-solid ${icon}"></i>
                </div>
                <div class="notif-item-content">
                    <strong>${notif.titre}</strong>
                    <p>${notif.message}</p>
                    ${dateFormatee ? `<small>${dateFormatee}</small>` : ''}
                </div>
                <button class="notif-item-close" data-notif-id="${notif.id}" title="Marquer comme lu">
                    <i class="fa-solid fa-times"></i>
                </button>
            </div>
        `;
    }).join('');

    // Listeners fermeture individuelle
    list.querySelectorAll('.notif-item-close').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const id = parseInt(btn.dataset.notifId);
            try {
                await window.api.marquerNotificationLue(id);
            } catch (err) {
                console.error('Erreur marquage notification:', err);
            }
            window._notificationsEnAttente = (window._notificationsEnAttente || []).filter(n => n.id !== id);
            renderNotifDropdown(window._notificationsEnAttente);
            mettreAJourBadge(window._notificationsEnAttente.length);
        });
    });
}

function initNotifDropdown() {
    const btn = document.getElementById('btnNotifications');
    const dropdown = document.getElementById('notifDropdown');
    const btnToutLire = document.getElementById('btnToutMarquerLu');
    if (!btn || !dropdown) return;

    let dropdownOuvert = false;

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        dropdownOuvert = !dropdownOuvert;
        dropdown.style.display = dropdownOuvert ? 'block' : 'none';
        if (dropdownOuvert) {
            renderNotifDropdown(window._notificationsEnAttente || []);
        }
    });

    document.addEventListener('click', (e) => {
        if (dropdownOuvert && !btn.closest('.notif-wrapper').contains(e.target)) {
            dropdownOuvert = false;
            dropdown.style.display = 'none';
        }
    });

    if (btnToutLire) {
        btnToutLire.addEventListener('click', async () => {
            const notifs = window._notificationsEnAttente || [];
            for (const notif of notifs) {
                try {
                    await window.api.marquerNotificationLue(notif.id);
                } catch (err) {
                    console.error('Erreur marquage:', err);
                }
            }
            window._notificationsEnAttente = [];
            renderNotifDropdown([]);
            mettreAJourBadge(0);
        });
    }
}

// Fonction modifiée pour inclure l'ID de la notification
function afficherNotificationPersistanteAvecId(notificationId, type, titre, message, dateCreation) {
    const notification = document.createElement('div');
    notification.className = `notification-persistante ${type}`;
    notification.dataset.notificationId = notificationId;
    
    const icon = type === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle';
    
    // Formater la date si fournie
    let dateFormatee = '';
    if (dateCreation) {
        const dateStr = dateCreation.includes('Z') ? dateCreation : dateCreation + 'Z';
        const date = new Date(dateStr);
        dateFormatee = date.toLocaleString('fr-FR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/Paris'
        });
    }
    
    notification.innerHTML = `
        <div class="notification-icon">
            <i class="fa-solid ${icon}"></i>
        </div>
        <div class="notification-content">
            <h4>${titre}</h4>
            <p>${message}</p>
            ${dateFormatee ? `<small style="color: grey; font-size: 0.85em;">fait le ${dateFormatee}</small>` : ''}
        </div>
        <button class="notification-close">
            <i class="fa-solid fa-times"></i>
        </button>
    `;
    
    document.body.appendChild(notification);
    
    // Fermer au clic et marquer comme lue
    notification.querySelector('.notification-close').addEventListener('click', async () => {
        try {
            await window.api.marquerNotificationLue(notificationId);
            notification.remove();
            console.log('✅ Notification marquée comme lue:', notificationId);
        } catch (error) {
            console.error('Erreur marquage notification:', error);
            notification.remove();
        }
    });
}

// ========== INITIALISATION ==========

async function init() {
    await initMesConges();

    // Charger le badge "demandes à valider" dès le démarrage (visible sur toutes les sections)
    await loadDemandesEnAttente();

    // Initialiser le header et year-nav selon la section active au chargement
    updateYearNavDisplay();

    // Initialiser le dropdown de notifications
    initNotifDropdown();

    // Charger les notifications non lues
    await chargerNotificationsNonLues();
    afficherToastsAuDemarrage(window._notificationsEnAttente || []);

    // Toast cliquable si des demandes sont en attente : redirige vers la section Validation
    const nbAbsAttente = (_demandesEnAttenteCache || []).length;
    const nbHsupAttente = (_heuresSupEnAttenteCache || []).length;
    const totalAttente = nbAbsAttente + nbHsupAttente;
    if (totalAttente > 0) {
        const titre = `${totalAttente} demande${totalAttente > 1 ? 's' : ''} de validation en attente`;
        const message = "Cliquez ici pour y accéder";
        afficherNotificationPersistante('partial', titre, message, undefined, undefined, () => {
            const btnHisto = document.querySelector('.nav-btn[data-section="historique"]');
            if (btnHisto) btnHisto.click();
        }, false, 'demandes-pending');
    }

    // Polling toutes les 30s pour détecter les changements depuis d'autres postes
    let _dernierNbNotifs = (window._notificationsEnAttente || []).length;
    // Polling suspendu quand la fenêtre est réduite / masquée (document.hidden) : aucune
    // requête Turso pour un poste laissé ouvert en arrière-plan. Rafraîchissement immédiat
    // au retour. Garde anti-chevauchement si un tick dure plus longtemps que prévu.
    let _pollingEnCours = false;
    const tickPolling = async () => {
        if (document.hidden || _pollingEnCours) return;
        _pollingEnCours = true;
        try {
            const anciennes = _dernierNbNotifs;
            const notifications = await window.api.getNotificationsNonLues(user.id);
            const nouvelles = notifications.length;
            _dernierNbNotifs = nouvelles;

            // Mettre à jour le badge et le cache
            window._notificationsEnAttente = notifications;
            mettreAJourBadge(nouvelles);

            // Afficher un toast pour chaque nouvelle notification
            if (nouvelles > anciennes) {
                const nouvellesNotifs = notifications.slice(0, nouvelles - anciennes);
                for (const notif of nouvellesNotifs) {
                    const statut = notif.statut === 'error' ? 'error'
                                 : notif.statut === 'partial' ? 'partial'
                                 : notif.statut === 'info' ? 'partial'
                                 : 'success';
                    afficherNotificationPersistante(statut, notif.titre, notif.message, undefined, notif.id);
                }
            }

            // Rafraîchir le calendrier global si la section est active
            const calGlobal = document.getElementById('calendrier-global-section');
            if (calGlobal && calGlobal.classList.contains('active')) {
                await chargerCalendrierGlobal();
            }

            // Rafraîchir les demandes en attente (badge nav + bandeau si Mes Congés actif)
            await loadDemandesEnAttente();
        } catch (e) {
            console.error('[POLLING] Erreur:', e);
        } finally {
            _pollingEnCours = false;
        }
    };
    window._pollingIntervalId = setInterval(tickPolling, 30000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) tickPolling();
    });
}
// ========== SECTION HISTORIQUE COMPLET ==========

let toutesLesAbsences = [];
let tousSalaries = [];

// ========== SECTION HISTORIQUE - CALENDRIER ==========
let salarieHistoriqueSelectionne = null;
let absencesHistorique = [];
let heuresRecupPoseesHistorique = []; // saisies hsup négatives du salarié sélectionné
let joursFeriesHistorique = [];
let absenceCliquee = null;
let jourClique = null;
let evenementsHistoriqueAttaches = false;

async function chargerHistoriqueComplet() {
    try {
        // Rafraîchir la liste des demandes à valider (bandeau + badge nav)
        await loadDemandesEnAttente();

        // Charger tous les salariés
        const salaries = await window.api.getAllSalaries();
        const select = document.getElementById('selectSalarieHistorique');

        select.innerHTML = '<option value="">Sélectionnez un salarié</option>';
        salaries
            .filter(s => s.actif === 1)
            .sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`))
            .forEach(sal => {
                select.innerHTML += `<option value="${sal.id}">${sal.prenom} ${sal.nom}</option>`;
            });

        // Restaurer la sélection si un salarié était déjà choisi
        if (salarieHistoriqueSelectionne) {
            select.value = salarieHistoriqueSelectionne;
        }

        // Navigation année gérée par changerAnneeAdmin() dans la topbar

        // Listener select salarié attaché une seule fois
        if (!evenementsHistoriqueAttaches) {
            evenementsHistoriqueAttaches = true;

            select.addEventListener('change', (e) => {
                salarieHistoriqueSelectionne = e.target.value ? parseInt(e.target.value) : null;
                chargerCalendrierHistorique();
            });
        }

    } catch (error) {
        console.error('Erreur chargement historique:', error);
    }
}

async function chargerCalendrierHistorique() {
    const messageDiv = document.getElementById('messageSelectionneSalarie');
    const soldesDiv = document.getElementById('soldesHistorique');
    const calendrierDiv = document.getElementById('calendrierHistorique');
    
    if (!salarieHistoriqueSelectionne) {
        messageDiv.style.display = 'block';
        soldesDiv.style.display = 'none';
        calendrierDiv.style.display = 'none';
        return;
    }
    
    messageDiv.style.display = 'none';
    
    try {
        // Charger les données
        const salarie = await window.api.getSalarie(salarieHistoriqueSelectionne);
        
        // MODIFICATION ICI : Toujours afficher les soldes de l'année en cours
        const anneeEnCours = new Date().getFullYear();
        const soldes = await window.api.getSoldes(salarieHistoriqueSelectionne, anneeEnCours);
        
        absencesHistorique = await window.api.getAbsences(salarieHistoriqueSelectionne);
        joursFeriesHistorique = await window.api.getJoursFeries(anneeHistorique);

        // Heures de récup posées du salarié (saisies hsup négatives, statut != refuse)
        try {
            const allHsup = await window.api.getHeuresSup(salarieHistoriqueSelectionne);
            heuresRecupPoseesHistorique = allHsup.filter(h => Number(h.heures) < 0);
        } catch (e) { heuresRecupPoseesHistorique = []; }

        // Filtrer les absences pour l'année sélectionnée (pour le calendrier)
        absencesHistorique = absencesHistorique.filter(abs => {
            const anneeDebut = new Date(abs.date_debut).getFullYear();
            const anneeFin = new Date(abs.date_fin).getFullYear();
            return anneeDebut === anneeHistorique || anneeFin === anneeHistorique;
        });
        
        // Afficher les soldes (toujours année en cours)
        document.getElementById('nomSalarieHistorique').textContent = `${salarie.prenom} ${salarie.nom}`;

        const cpCards   = document.querySelectorAll('#soldesHistorique .solde-card.sh-cp');
        const cardCPN1  = cpCards[0];
        const cardCPN   = cpCards[1];
        const cardRTT   = document.querySelector('#soldesHistorique .solde-card.sh-rtt');
        const cardRecup = document.querySelector('#soldesHistorique .solde-card.sh-recup');

        const cpN1Val   = soldes ? soldes.cp_n1 : 0;
        const cpNVal    = soldes ? soldes.cp_n   : 0;
        const rttVal    = soldes ? soldes.rtt    : 0;
        const recupVal  = soldes ? soldes.recup_heures : 0;

        // Récupérer les engagements en attente de validation pour les afficher
        let pending = { cp: 0, rtt: 0, recup_heures: 0 };
        try {
            pending = await window.api.getEnAttenteParSalarie(salarieHistoriqueSelectionne, anneeEnCours);
        } catch (e) { /* fallback à 0 */ }

        function afficherPendingHisto(elId, valeur, unite = 'j') {
            const el = document.getElementById(elId);
            if (!el) return;
            if (valeur > 0) {
                const txt = valeur % 1 === 0 ? valeur : valeur.toFixed(2);
                el.textContent = `(-${txt}${unite} en attente)`;
                el.classList.add('has-pending');
            } else {
                el.textContent = '';
                el.classList.remove('has-pending');
            }
        }

        // CP N-1 (toujours avec droits)
        document.getElementById('soldeCPN1Historique').textContent = `${cpN1Val.toFixed(2)}j`;
        cardCPN1.classList.remove('sans-droit');
        cardCPN1.classList.toggle('solde-vide', cpN1Val === 0);

        // CP N (toujours avec droits)
        document.getElementById('soldeCPNHistorique').textContent = `${cpNVal.toFixed(2)}j`;
        cardCPN.classList.remove('sans-droit');
        cardCPN.classList.toggle('solde-vide', cpNVal === 0);

        // Pending CP : on répartit comme debiterSoldes (N-1 d'abord, puis N)
        const cpPending = pending.cp || 0;
        const cpN1Pending = Math.min(Math.max(cpN1Val, 0), cpPending);
        const cpNPending = Math.max(0, cpPending - cpN1Pending);
        afficherPendingHisto('soldeCPN1HistoriquePending', cpN1Pending);
        afficherPendingHisto('soldeCPNHistoriquePending', cpNPending);

        // RTT
        if (salarie.a_droit_rtt) {
            document.getElementById('soldeRTTHistorique').textContent = `${rttVal.toFixed(2)}j`;
            cardRTT.classList.remove('sans-droit');
            cardRTT.classList.toggle('solde-vide', rttVal === 0);
            afficherPendingHisto('soldeRTTHistoriquePending', pending.rtt || 0);
        } else {
            document.getElementById('soldeRTTHistorique').textContent = 'N/A';
            cardRTT.classList.add('sans-droit');
            cardRTT.classList.remove('solde-vide');
            afficherPendingHisto('soldeRTTHistoriquePending', 0);
        }

        // Récupération
        if (salarie.a_droit_recup) {
            document.getElementById('soldeRecupHistorique').textContent = `${recupVal.toFixed(2)}h`;
            cardRecup.classList.remove('sans-droit');
            cardRecup.classList.toggle('solde-vide', recupVal === 0);
            afficherPendingHisto('soldeRecupHistoriquePending', pending.recup_heures || 0, 'h');
        } else {
            document.getElementById('soldeRecupHistorique').textContent = 'N/A';
            cardRecup.classList.add('sans-droit');
            cardRecup.classList.remove('solde-vide');
            afficherPendingHisto('soldeRecupHistoriquePending', 0, 'h');
        }

        // Bouton historique heures de récup : visible uniquement si droit récup
        const btnHistoRecup = document.getElementById('btnHistoriqueRecup');
        if (btnHistoRecup) {
            btnHistoRecup.style.display = salarie.a_droit_recup ? 'inline-flex' : 'none';
        }
        
        soldesDiv.style.display = 'block';
        
        // Générer le calendrier
        genererCalendrierHistorique();
        calendrierDiv.style.display = 'grid';
        
    } catch (error) {
        console.error('Erreur chargement calendrier historique:', error);
    }
}

function genererCalendrierHistorique() {
    const calendrierDiv = document.getElementById('calendrierHistorique');
    calendrierDiv.innerHTML = '';
    
    const nomsMois = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 
                      'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
    const nomsJoursCourts = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
    
    for (let mois = 0; mois < 12; mois++) {
        const moisDiv = document.createElement('div');
        moisDiv.className = 'mois-historique';
        
        // Header du mois
        const headerDiv = document.createElement('div');
        headerDiv.className = 'mois-header-historique';
        headerDiv.textContent = nomsMois[mois];
        moisDiv.appendChild(headerDiv);
        
        // Jours de la semaine
        const joursSemaineDiv = document.createElement('div');
        joursSemaineDiv.className = 'jours-semaine-historique';
        nomsJoursCourts.forEach(jour => {
            const jourDiv = document.createElement('div');
            jourDiv.className = 'jour-semaine-historique';
            jourDiv.textContent = jour;
            joursSemaineDiv.appendChild(jourDiv);
        });
        moisDiv.appendChild(joursSemaineDiv);
        
        // Jours du mois
        const joursMoisDiv = document.createElement('div');
        joursMoisDiv.className = 'jours-mois-historique';
        
        const premierJour = new Date(anneeHistorique, mois, 1);
        const dernierJour = new Date(anneeHistorique, mois + 1, 0);
        const nbJours = dernierJour.getDate();
        
        let premierJourSemaine = premierJour.getDay() - 1;
        if (premierJourSemaine === -1) premierJourSemaine = 6;
        
        // Jours vides au début
        for (let i = 0; i < premierJourSemaine; i++) {
            const jourVide = document.createElement('div');
            jourVide.className = 'jour-historique vide';
            joursMoisDiv.appendChild(jourVide);
        }
        
        // Jours du mois
        for (let jour = 1; jour <= nbJours; jour++) {
            const dateISO = `${anneeHistorique}-${String(mois + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
            const date = new Date(anneeHistorique, mois, jour);
            const dayOfWeek = date.getDay();
            
            const jourDiv = document.createElement('div');
            jourDiv.className = 'jour-historique';
            jourDiv.textContent = jour;
            
            // Weekend
            if (dayOfWeek === 0 || dayOfWeek === 6) {
                jourDiv.classList.add('weekend');
            }
            
            // Jour férié
            const ferie = joursFeriesHistorique.find(f => f.date === dateISO);
            if (ferie) {
                jourDiv.classList.add('ferie');
                jourDiv.setAttribute('data-tooltip', ferie.libelle);
            }
            
            // Absence
            const absence = absencesHistorique.find(abs => {
                return dateISO >= abs.date_debut && dateISO <= abs.date_fin;
            });
            
            if (absence && dayOfWeek !== 0 && dayOfWeek !== 6 && !ferie) {
                const type = absence.type.toUpperCase();
                let tooltipLabel = '';
                if (type === 'CP' || type === 'CP_N' || type === 'CP_N1') {
                    jourDiv.classList.add('cp');
                    tooltipLabel = 'Congés payés';
                } else if (type === 'RTT') {
                    jourDiv.classList.add('rtt');
                    tooltipLabel = 'RTT';
                } else if (type === 'RECUP') {
                    jourDiv.classList.add('recup');
                    tooltipLabel = 'Récup.';
                } else if (type === 'MALADIE') {
                    jourDiv.classList.add('maladie');
                    tooltipLabel = 'Arrêt maladie';
                }

                if (absence.statut === 'en_attente') {
                    jourDiv.classList.add('en-attente');
                    tooltipLabel += ' — En attente de validation';
                }

                // Demi-journées : dégradé horizontal (matin = gauche, après-midi = droite)
                const estPremier = dateISO === absence.date_debut;
                const estDernier = dateISO === absence.date_fin;
                if (estPremier && absence.debut_periode === 'apres-midi') {
                    jourDiv.classList.add('demi-pm');
                    tooltipLabel += ' (après-midi)';
                }
                if (estDernier && absence.fin_periode === 'midi') {
                    jourDiv.classList.add('demi-am');
                    tooltipLabel += ' (matin)';
                }

                if (tooltipLabel) {
                    const tip = absence.commentaire
                        ? `${tooltipLabel}\n${absence.commentaire}`
                        : tooltipLabel;
                    jourDiv.setAttribute('data-tooltip', tip);
                }

                // Événement clic
                jourDiv.addEventListener('click', () => {
                    // Si en attente de validation, on remonte sur la card du bandeau plutôt
                    // que d'ouvrir la modale de suppression — l'admin doit valider/refuser.
                    if (absence.statut === 'en_attente') {
                        const card = document.querySelector(`.demande-card[data-kind="absence"][data-absence-id="${absence.id}"]`);
                        if (card) {
                            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            card.classList.add('demande-card-highlight');
                            setTimeout(() => card.classList.remove('demande-card-highlight'), 2000);
                        }
                        return;
                    }
                    ouvrirModalSuppression(absence, dateISO);
                });
            }

            // Heures de récup posées (saisies hsup négatives) — superposable à une demi-journée d'absence
            if (dayOfWeek !== 0 && dayOfWeek !== 6 && !ferie) {
                const saisiesJour = heuresRecupPoseesHistorique.filter(h => h.date === dateISO);
                if (saisiesJour.length > 0) {
                    const totalHeures = saisiesJour.reduce((s, h) => s + Math.abs(Number(h.heures)), 0);
                    const enAttente = saisiesJour.some(h => h.statut === 'en_attente');
                    jourDiv.classList.add('hsup-pose');
                    if (enAttente) jourDiv.classList.add('en-attente');
                    const coin = document.createElement('span');
                    coin.className = 'hsup-coin';
                    jourDiv.appendChild(coin);
                    const badge = document.createElement('span');
                    badge.className = 'hsup-badge';
                    badge.textContent = `${totalHeures}h`;
                    jourDiv.appendChild(badge);
                    const commentaireGenerique = /^(Récupération d'heures|Heures supplémentaires) du \d{4}-\d{2}-\d{2}$/;
                    const lignes = saisiesJour.map(h => {
                        const hAbs = Math.abs(Number(h.heures));
                        const att = h.statut === 'en_attente' ? ' (en attente)' : '';
                        const com = h.commentaire && !commentaireGenerique.test(h.commentaire) ? h.commentaire : null;
                        return com ? `${hAbs}h · ${com}${att}` : `${hAbs}h${att}`;
                    });
                    const tooltipHsup = `Récup.\n${lignes.join('\n')}`;
                    const existing = jourDiv.getAttribute('data-tooltip');
                    jourDiv.setAttribute('data-tooltip', existing ? `${existing}\n${tooltipHsup}` : tooltipHsup);

                    // Clic : si en_attente, remonter sur la card hsup ; sinon rien (pas de suppression depuis le calendrier)
                    if (enAttente) {
                        const hsupId = saisiesJour.find(h => h.statut === 'en_attente').id;
                        jourDiv.addEventListener('click', () => {
                            const card = document.querySelector(`.demande-card[data-kind="hsup"][data-hsup-id="${hsupId}"]`);
                            if (card) {
                                card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                card.classList.add('demande-card-highlight');
                                setTimeout(() => card.classList.remove('demande-card-highlight'), 2000);
                            }
                        });
                    }
                }
            }

            joursMoisDiv.appendChild(jourDiv);
        }
        
        moisDiv.appendChild(joursMoisDiv);
        calendrierDiv.appendChild(moisDiv);
    }
}

// ========== MODAL AJOUT ARRÊT MALADIE ==========

document.getElementById('btnAjouterMaladie').addEventListener('click', async () => {
    if (!salarieHistoriqueSelectionne) return;
    const salarie = await window.api.getSalarie(salarieHistoriqueSelectionne);
    document.getElementById('maladieSalarieName').textContent = `${salarie.prenom} ${salarie.nom}`;
    document.getElementById('maladieDateDebut').value = '';
    document.getElementById('maladieDateFin').value = '';
    document.getElementById('maladieCommentaire').value = '';
    document.getElementById('maladieDureeInfo').textContent = '';
    document.getElementById('maladieErreur').textContent = '';
    document.getElementById('maladieErreur').classList.remove('show');
    document.getElementById('modalAjoutMaladie').style.display = 'flex';
});

// Calcul durée en temps réel
['maladieDateDebut', 'maladieDateFin'].forEach(id => {
    document.getElementById(id).addEventListener('change', async () => {
        const debut = document.getElementById('maladieDateDebut').value;
        const fin = document.getElementById('maladieDateFin').value;
        const info = document.getElementById('maladieDureeInfo');
        if (debut && fin && fin >= debut) {
            try {
                const result = await window.api.calculerDuree(debut, fin, 'matin', 'fin-journee');
                info.textContent = `Durée : ${result.dureeJours} jour(s) ouvré(s)`;
            } catch { info.textContent = ''; }
        } else {
            info.textContent = '';
        }
    });
});

// Fermer
document.getElementById('closeModalMaladie').addEventListener('click', () => {
    document.getElementById('modalAjoutMaladie').style.display = 'none';
});
document.getElementById('btnAnnulerMaladie').addEventListener('click', () => {
    document.getElementById('modalAjoutMaladie').style.display = 'none';
});

// Enregistrer
document.getElementById('btnConfirmerMaladie').addEventListener('click', async () => {
    const debut = document.getElementById('maladieDateDebut').value;
    const fin = document.getElementById('maladieDateFin').value;
    const commentaire = document.getElementById('maladieCommentaire').value;
    const erreur = document.getElementById('maladieErreur');

    if (!debut || !fin) {
        erreur.textContent = 'Veuillez renseigner les dates';
        erreur.classList.add('show');
        return;
    }
    if (fin < debut) {
        erreur.textContent = 'La date de fin doit être postérieure au début';
        erreur.classList.add('show');
        return;
    }

    try {
        const duree = await window.api.calculerDuree(debut, fin, 'matin', 'fin-journee');

        await window.api.createAbsence({
            salarie_id: salarieHistoriqueSelectionne,
            type: 'MALADIE',
            date_debut: debut,
            date_fin: fin,
            duree_jours: duree.dureeJours,
            duree_heures: duree.dureeHeures,
            commentaire: commentaire || null,
            debut_periode: 'matin',
            fin_periode: 'fin-journee',
            autoValide: true,
            skipNotification: true
        });

        document.getElementById('modalAjoutMaladie').style.display = 'none';
        await chargerCalendrierHistorique();

    } catch (error) {
        console.error('Erreur ajout maladie:', error);
        erreur.textContent = 'Erreur lors de l\'enregistrement';
        erreur.classList.add('show');
    }
});

// ========== MODAL HISTORIQUE HEURES RÉCUP ==========

let heuresRecupListe = [];
let heuresRecupSalarie = null;
let heureRecupASupprimer = null;
let heureRecupEnEdition = null;
let anneeFiltreRecup = 'all';
let moisFiltreRecup = 'all';

const NOMS_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

function formatDateFR(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('fr-FR');
}

async function rafraichirSoldesHistoriqueAvecModaleOuverte() {
    if (!salarieHistoriqueSelectionne) return;
    try {
        const salarie = await window.api.getSalarie(salarieHistoriqueSelectionne);
        const anneeEnCours = new Date().getFullYear();
        const soldes = await window.api.getSoldes(salarieHistoriqueSelectionne, anneeEnCours);
        const recupVal = soldes ? soldes.recup_heures : 0;
        if (salarie.a_droit_recup) {
            document.getElementById('soldeRecupHistorique').textContent = `${recupVal.toFixed(2)}h`;
            const cardRecup = document.querySelector('#soldesHistorique .solde-card.sh-recup');
            cardRecup.classList.remove('sans-droit');
            cardRecup.classList.toggle('solde-vide', recupVal === 0);
        }
    } catch (e) { console.error('[REFRESH SOLDES RECUP]', e); }
}

document.getElementById('btnHistoriqueRecup').addEventListener('click', async () => {
    if (!salarieHistoriqueSelectionne) return;
    heuresRecupSalarie = await window.api.getSalarie(salarieHistoriqueSelectionne);
    heureRecupEnEdition = null;
    anneeFiltreRecup = 'all';
    moisFiltreRecup = 'all';
    document.getElementById('histoRecupSalarieName').textContent = `${heuresRecupSalarie.prenom} ${heuresRecupSalarie.nom}`;
    await chargerListeHeuresRecup();
    document.getElementById('modalHistoriqueRecup').style.display = 'flex';
});

// Ouvre la même modale historique mais pour l'admin lui-même (depuis section "Mes Congés")
async function ouvrirHistoriqueRecupAdminSelf() {
    // Bascule temporairement le contexte sur l'admin connecté, restoration au close
    const previousSalarieId = salarieHistoriqueSelectionne;
    salarieHistoriqueSelectionne = user.id;
    heuresRecupSalarie = await window.api.getSalarie(user.id);
    heureRecupEnEdition = null;
    anneeFiltreRecup = 'all';
    moisFiltreRecup = 'all';
    document.getElementById('histoRecupSalarieName').textContent = `${heuresRecupSalarie.prenom} ${heuresRecupSalarie.nom}`;
    await chargerListeHeuresRecup();
    document.getElementById('modalHistoriqueRecup').style.display = 'flex';

    const restore = () => {
        salarieHistoriqueSelectionne = previousSalarieId;
        document.getElementById('closeModalHistoriqueRecup').removeEventListener('click', restore);
        const fermer = document.getElementById('btnFermerHistoRecup');
        if (fermer) fermer.removeEventListener('click', restore);
    };
    document.getElementById('closeModalHistoriqueRecup').addEventListener('click', restore);
    const btnFermer = document.getElementById('btnFermerHistoRecup');
    if (btnFermer) btnFermer.addEventListener('click', restore);
}

async function chargerListeHeuresRecup() {
    heuresRecupListe = await window.api.getHistoriqueRecupComplet(salarieHistoriqueSelectionne);
    renderTableauHeuresRecup();
}

function renderTableauHeuresRecup() {
    const container = document.getElementById('histoRecupContenu');
    if (!heuresRecupListe.length) {
        container.innerHTML = '<p style="text-align:center; padding: 20px; color: var(--text-secondary);">Aucune heure de récupération saisie pour ce salarié.</p>';
        return;
    }

    // Années distinctes triées desc
    const annees = [...new Set(heuresRecupListe.map(h => new Date(h.date).getFullYear()))].sort((a, b) => b - a);

    // Reset si l'année filtrée n'existe plus
    if (anneeFiltreRecup !== 'all' && !annees.includes(parseInt(anneeFiltreRecup))) {
        anneeFiltreRecup = 'all';
        moisFiltreRecup = 'all';
    }

    // Filtre étape 1 : par année
    const apresAnnee = anneeFiltreRecup === 'all'
        ? heuresRecupListe
        : heuresRecupListe.filter(h => new Date(h.date).getFullYear() === parseInt(anneeFiltreRecup));

    // Mois distincts dans l'année filtrée (1-12), pour alimenter le select mois
    const moisDispos = [...new Set(apresAnnee.map(h => new Date(h.date).getMonth() + 1))].sort((a, b) => a - b);

    // Reset mois si plus disponible
    if (moisFiltreRecup !== 'all' && !moisDispos.includes(parseInt(moisFiltreRecup))) {
        moisFiltreRecup = 'all';
    }

    // Filtre étape 2 : par mois
    const liste = moisFiltreRecup === 'all'
        ? apresAnnee
        : apresAnnee.filter(h => (new Date(h.date).getMonth() + 1) === parseInt(moisFiltreRecup));

    let html = `
        <div class="filtre-recup-row">
            <label for="filtreAnneeRecup">Année :</label>
            <select id="filtreAnneeRecup">
                <option value="all" ${anneeFiltreRecup === 'all' ? 'selected' : ''}>Toutes (${heuresRecupListe.length})</option>
                ${annees.map(a => {
                    const nb = heuresRecupListe.filter(h => new Date(h.date).getFullYear() === a).length;
                    return `<option value="${a}" ${parseInt(anneeFiltreRecup) === a ? 'selected' : ''}>${a} (${nb})</option>`;
                }).join('')}
            </select>
            <label for="filtreMoisRecup">Mois :</label>
            <select id="filtreMoisRecup">
                <option value="all" ${moisFiltreRecup === 'all' ? 'selected' : ''}>Tous (${apresAnnee.length})</option>
                ${moisDispos.map(m => {
                    const nb = apresAnnee.filter(h => (new Date(h.date).getMonth() + 1) === m).length;
                    return `<option value="${m}" ${parseInt(moisFiltreRecup) === m ? 'selected' : ''}>${NOMS_MOIS[m - 1]} (${nb})</option>`;
                }).join('')}
            </select>
        </div>
        <table class="tableau-heures-recup">
            <thead>
                <tr>
                    <th>Date</th>
                    <th>Heures</th>
                    <th>Commentaire</th>
                    <th>Saisie le</th>
                    <th class="col-actions">Actions</th>
                </tr>
            </thead>
            <tbody>
    `;

    for (const h of liste) {
        const enEdition = heureRecupEnEdition === h.id;
        const isReadOnly = h._origine === 'absence_recup';
        const dateSaisieRaw = h.date_creation ? formatDateFR(h.date_creation) : '—';
        let badge = '';
        if (h.source === 'import_excel') badge = ' <span class="badge-import">(import excel)</span>';
        else if (h.source === 'pose_conge') badge = ' <span class="badge-pose-conge">(congé posé)</span>';
        const dateSaisie = `${dateSaisieRaw}${badge}`;
        const heuresNum = Number(h.heures);
        const isPose = heuresNum < 0;
        const classes = [];
        if (enEdition) classes.push('ligne-edition');
        if (isPose && !enEdition) classes.push('ligne-pose');
        if (isReadOnly) classes.push('ligne-readonly');
        const heuresAffichage = isPose
            ? `<span class="heures-pose">${heuresNum.toFixed(2)}h</span>`
            : `<span class="heures-credit">+${heuresNum.toFixed(2)}h</span>`;

        const tooltipReadOnly = "Cette ligne provient d'un congé posé. Pour la modifier ou la supprimer, double-cliquez sur le jour correspondant dans le calendrier ci-dessous.";

        if (enEdition && !isReadOnly) {
            html += `
                <tr data-id="${h.id}" class="${classes.join(' ')}">
                    <td><input type="date" class="edit-date" value="${h.date}"></td>
                    <td><input type="number" class="edit-heures" step="0.5" value="${h.heures}"></td>
                    <td><input type="text" class="edit-commentaire" value="${h.commentaire ? h.commentaire.replace(/"/g, '&quot;') : ''}" placeholder="(optionnel)"></td>
                    <td class="cellule-saisie">${dateSaisie}</td>
                    <td class="col-actions">
                        <button class="btn-icone btn-icone-valider" data-action="save" data-id="${h.id}" title="Valider"><i class="fa-solid fa-check"></i></button>
                        <button class="btn-icone btn-icone-annuler" data-action="cancel" data-id="${h.id}" title="Annuler"><i class="fa-solid fa-xmark"></i></button>
                    </td>
                </tr>
            `;
        } else {
            const actionsHTML = isReadOnly
                ? `
                    <button class="btn-icone btn-icone-edit" disabled title="${escapeHtml(tooltipReadOnly)}"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn-icone btn-icone-delete" disabled title="${escapeHtml(tooltipReadOnly)}"><i class="fa-solid fa-trash"></i></button>
                `
                : `
                    <button class="btn-icone btn-icone-edit" data-action="edit" data-id="${h.id}" title="Modifier"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn-icone btn-icone-delete" data-action="delete" data-id="${h.id}" title="Supprimer"><i class="fa-solid fa-trash"></i></button>
                `;
            html += `
                <tr data-id="${h.id}" class="${classes.join(' ')}"${isReadOnly ? ` title="${escapeHtml(tooltipReadOnly)}"` : ''}>
                    <td>${formatDateFR(h.date)}</td>
                    <td>${heuresAffichage}</td>
                    <td class="cellule-commentaire">${h.commentaire ? escapeHtml(h.commentaire) : '<span class="vide">—</span>'}</td>
                    <td class="cellule-saisie">${dateSaisie}</td>
                    <td class="col-actions">${actionsHTML}</td>
                </tr>
            `;
        }
    }

    html += '</tbody></table>';
    container.innerHTML = html;

    container.querySelectorAll('button[data-action]').forEach(btn => {
        btn.addEventListener('click', () => handleActionRecup(btn.dataset.action, parseInt(btn.dataset.id)));
    });

    const selectAnnee = document.getElementById('filtreAnneeRecup');
    if (selectAnnee) {
        selectAnnee.addEventListener('change', () => {
            anneeFiltreRecup = selectAnnee.value;
            moisFiltreRecup = 'all';
            heureRecupEnEdition = null;
            renderTableauHeuresRecup();
        });
    }
    const selectMois = document.getElementById('filtreMoisRecup');
    if (selectMois) {
        selectMois.addEventListener('change', () => {
            moisFiltreRecup = selectMois.value;
            heureRecupEnEdition = null;
            renderTableauHeuresRecup();
        });
    }
}

async function handleActionRecup(action, id) {
    // Garde-fou : les lignes provenant d'absences RECUP ne sont pas éditables ici
    const ligne = heuresRecupListe.find(x => x.id === id);
    if (ligne && ligne._origine === 'absence_recup') return;

    if (action === 'edit') {
        heureRecupEnEdition = id;
        renderTableauHeuresRecup();
    } else if (action === 'cancel') {
        heureRecupEnEdition = null;
        renderTableauHeuresRecup();
    } else if (action === 'save') {
        await sauverEditionRecup(id);
    } else if (action === 'delete') {
        ouvrirModalSuppressionRecup(id);
    }
}

async function sauverEditionRecup(id) {
    const ligne = document.querySelector(`#histoRecupContenu tr[data-id="${id}"]`);
    const date = ligne.querySelector('.edit-date').value;
    const heures = parseFloat(ligne.querySelector('.edit-heures').value);
    const commentaire = ligne.querySelector('.edit-commentaire').value.trim();

    if (!date || isNaN(heures) || heures === 0) {
        afficherNotificationPersistante('error', 'Saisie invalide', 'La date est obligatoire et le nombre d\'heures ne peut pas être 0.');
        return;
    }

    try {
        await window.api.updateHeureSup({ id, date, heures, commentaire, actorId: user.id });
        heureRecupEnEdition = null;
        await chargerListeHeuresRecup();
        await rafraichirSoldesHistoriqueAvecModaleOuverte();
        await loadSoldesAdmin();
        await chargerCalendrierUser();
        if (salarieHistoriqueSelectionne) await chargerCalendrierHistorique();
        afficherNotificationPersistante('success', 'Modification enregistrée', `Saisie mise à jour : ${heures}h du ${formatDateFR(date)}.`, 3000);
    } catch (error) {
        console.error('Erreur modification heure récup:', error);
        afficherNotificationPersistante('error', 'Erreur', "La modification n'a pas pu être enregistrée.");
    }
}

function ouvrirModalSuppressionRecup(id) {
    const h = heuresRecupListe.find(x => x.id === id);
    if (!h) return;
    heureRecupASupprimer = h;

    document.getElementById('infoSuppressionRecup').innerHTML = `
        <p><strong>Date :</strong> ${formatDateFR(h.date)}</p>
        <p><strong>Heures :</strong> ${Number(h.heures).toFixed(2)}h</p>
        ${h.commentaire ? `<p><strong>Commentaire :</strong> ${escapeHtml(h.commentaire)}</p>` : ''}
    `;

    const anneeSaisie = new Date(h.date).getFullYear();
    const anneeEnCours = new Date().getFullYear();
    const soldeAffiche = parseFloat(document.getElementById('soldeRecupHistorique').textContent) || 0;
    const warning = document.getElementById('warningSoldeRecup');
    const warningTexte = document.getElementById('warningSoldeRecupTexte');

    if (anneeSaisie === anneeEnCours && (soldeAffiche - Number(h.heures)) < 0) {
        const futurSolde = (soldeAffiche - Number(h.heures)).toFixed(2);
        warningTexte.textContent = `Attention : le solde de récupération deviendra négatif (${futurSolde}h). La suppression est tout de même autorisée.`;
        warning.style.display = 'flex';
    } else {
        warning.style.display = 'none';
    }

    document.getElementById('modalSuppressionRecup').style.display = 'flex';
}

document.getElementById('closeModalHistoriqueRecup').addEventListener('click', () => {
    document.getElementById('modalHistoriqueRecup').style.display = 'none';
    heureRecupEnEdition = null;
});
document.getElementById('btnFermerHistoRecup').addEventListener('click', () => {
    document.getElementById('modalHistoriqueRecup').style.display = 'none';
    heureRecupEnEdition = null;
});

document.getElementById('closeModalSuppressionRecup').addEventListener('click', () => {
    document.getElementById('modalSuppressionRecup').style.display = 'none';
    heureRecupASupprimer = null;
});
document.getElementById('btnAnnulerSuppressionRecup').addEventListener('click', () => {
    document.getElementById('modalSuppressionRecup').style.display = 'none';
    heureRecupASupprimer = null;
});

document.getElementById('btnConfirmerSuppressionRecup').addEventListener('click', async () => {
    if (!heureRecupASupprimer) return;
    try {
        await window.api.deleteHeureSup({ id: heureRecupASupprimer.id, actorId: user.id });
        const heuresSuppr = Number(heureRecupASupprimer.heures);
        const dateSuppr = formatDateFR(heureRecupASupprimer.date);
        document.getElementById('modalSuppressionRecup').style.display = 'none';
        heureRecupASupprimer = null;
        await chargerListeHeuresRecup();
        await rafraichirSoldesHistoriqueAvecModaleOuverte();
        await loadSoldesAdmin();
        await chargerCalendrierUser();
        if (salarieHistoriqueSelectionne) await chargerCalendrierHistorique();
        afficherNotificationPersistante('success', 'Saisie supprimée', `${heuresSuppr.toFixed(2)}h du ${dateSuppr} retirées du solde.`, 3000);
    } catch (error) {
        console.error('Erreur suppression heure récup:', error);
        afficherNotificationPersistante('error', 'Erreur', "La suppression n'a pas pu être effectuée.");
    }
});

// ========== MODAL SUPPRESSION ==========

// Sync calendrier Outlook lors d'une suppression (checkbox modale).
// CANCEL doit être appelé AVANT deleteAbsence (l'absence doit encore exister en DB).
// PUBLISH appelé APRÈS recréation des sous-absences (cas suppression jour seul).
async function envoyerCancelOutlookSiDemande(absenceId) {
    const cb = document.getElementById('supprimerCalendrierOutlook');
    if (!cb || !cb.checked) return;
    try {
        await window.api.genererIcsAbsence(absenceId, { method: 'CANCEL', sequence: 1, includeName: true });
    } catch (e) { console.error('[ICS CANCEL]', e); }
}

async function envoyerPublishOutlookSiDemande(absenceIds) {
    const cb = document.getElementById('supprimerCalendrierOutlook');
    if (!cb || !cb.checked) return;
    for (const id of absenceIds || []) {
        try {
            await window.api.genererIcsAbsence(id, { includeName: true });
        } catch (e) { console.error('[ICS PUBLISH]', e); }
    }
}

async function ouvrirModalSuppression(absence, dateISO) {
    absenceCliquee = absence;
    jourClique = dateISO;
    
    const modal = document.getElementById('modalSuppressionAbsence');
    const infoDiv = document.getElementById('infoAbsenceSuppression');
    
    const dateDebut = new Date(absence.date_debut).toLocaleDateString('fr-FR');
    const dateFin = new Date(absence.date_fin).toLocaleDateString('fr-FR');
    const dateCliquee = new Date(dateISO).toLocaleDateString('fr-FR');
    const duree = absence.duree_jours ? `${absence.duree_jours.toFixed(2)} jour(s)` : `${absence.duree_heures.toFixed(2)} heure(s)`;
    
    const typeLabels = {
        'CP_N': 'CP N',
        'CP_N1': 'CP N-1',
        'RTT': 'RTT',
        'RECUP': 'Récupération',
        'MALADIE': 'Arrêt maladie'
    };
    
    infoDiv.innerHTML = `
        <p><strong>Type :</strong> ${typeLabels[absence.type]}</p>
        <p><strong>Période :</strong> ${dateDebut} → ${dateFin}</p>
        <p><strong>Durée :</strong> ${duree}</p>
        ${absence.commentaire ? `<p><strong>Commentaire :</strong> ${absence.commentaire}</p>` : ''}
    `;
    
    document.getElementById('jourSelectionne').textContent = dateCliquee;

    // Reset la checkbox PDF d'annulation à chaque ouverture
    const cbPdf = document.getElementById('genererPdfAnnulation');
    if (cbPdf) cbPdf.checked = false;

    // Reset la checkbox "retirer du calendrier Outlook" et l'affiche si sync activée
    const cbCal = document.getElementById('supprimerCalendrierOutlook');
    const wrapperCal = document.getElementById('optionSupprimerCalendrierWrapper');
    if (cbCal) cbCal.checked = false;
    if (wrapperCal) {
        wrapperCal.style.display = 'none';
        try {
            const cfg = await window.api.getConfigApp();
            if (cfg && (cfg.sync_outlook_admin === '1' || cfg.sync_outlook_admin === 1)) {
                wrapperCal.style.display = 'flex';
            }
        } catch (e) { /* sync désactivée ou indisponible : checkbox reste masquée */ }
    }

    // Afficher/masquer l'option "jour seul"
    const optionJour = document.querySelector('input[value="jour"]').parentElement;
    if (absence.date_debut === absence.date_fin) {
        // Absence d'un seul jour : cacher l'option
        optionJour.style.display = 'none';
        document.querySelector('input[value="complete"]').checked = true;
    } else {
        optionJour.style.display = 'flex';
    }

    modal.style.display = 'flex';
}

// Fermer la modal
document.getElementById('closeModalSuppression').addEventListener('click', () => {
    document.getElementById('modalSuppressionAbsence').style.display = 'none';
});

document.getElementById('btnAnnulerSuppression').addEventListener('click', () => {
    document.getElementById('modalSuppressionAbsence').style.display = 'none';
});

// Confirmer la suppression
document.getElementById('btnConfirmerSuppression').addEventListener('click', async () => {
    const typeSuppression = document.querySelector('input[name="typeSuppression"]:checked').value;
    const genererPdf = document.getElementById('genererPdfAnnulation').checked;
    const estCp = absenceCliquee.type === 'CP' || absenceCliquee.type === 'CP_N' || absenceCliquee.type === 'CP_N1';
    const estValide = absenceCliquee.statut === 'valide';

    // Pour les CP validés, on bascule sur le workflow modale 2 (DELETE skipRecredit + réaffectation manuelle).
    if (estCp && estValide) {
        try {
            const result = await flowSuppressionCp(typeSuppression, genererPdf);
            // Ne fermer la modale 1 que si la suppression a effectivement eu lieu.
            // Si l'admin a annulé la modale 2, on revient sur la modale 1 (toujours ouverte).
            if (!result || !result.cancelled) {
                document.getElementById('modalSuppressionAbsence').style.display = 'none';
            }
        } catch (error) {
            console.error('Erreur suppression CP:', error);
            afficherNotificationPersistante('error', 'Erreur lors de la suppression', error.message, 6000, null, null, true);
        }
        return;
    }

    try {
        if (typeSuppression === 'complete') {
            // Capturer les infos salarié AVANT la suppression si PDF demandé
            let salarieInfo = null;
            if (genererPdf) {
                try {
                    salarieInfo = await window.api.getSalarie(absenceCliquee.salarie_id);
                } catch (e) {
                    console.error('Impossible de récupérer le salarié pour le PDF d\'annulation:', e);
                }
            }

            // ICS CANCEL avant DELETE (l'absence doit encore exister en DB)
            await envoyerCancelOutlookSiDemande(absenceCliquee.id);

            // Supprimer toute l'absence (recalcule les soldes en interne — recrédit auto à l'identique)
            await window.api.deleteAbsence(absenceCliquee.id, { adminId: user.id });

            // Générer le PDF d'annulation après recalcul des soldes
            if (genererPdf && salarieInfo) {
                try {
                    const annee = new Date(absenceCliquee.date_debut).getFullYear();
                    const soldesApres = await window.api.getSoldes(absenceCliquee.salarie_id, annee);
                    const pdfResult = await window.api.genererPDF({
                        salarie: { nom: salarieInfo.nom, prenom: salarieInfo.prenom, role: salarieInfo.role || 'user' },
                        absence: {
                            type: absenceCliquee.type,
                            date_debut: absenceCliquee.date_debut,
                            date_fin: absenceCliquee.date_fin,
                            duree_jours: absenceCliquee.duree_jours,
                            duree_heures: absenceCliquee.duree_heures,
                            commentaire: absenceCliquee.commentaire || null
                        },
                        soldes: {
                            cp_n1: soldesApres ? soldesApres.cp_n1 : 0,
                            cp_n: soldesApres ? soldesApres.cp_n : 0,
                            rtt: soldesApres ? soldesApres.rtt : 0,
                            recup_heures: soldesApres ? soldesApres.recup_heures : 0
                        },
                        valideur: { nom: user.nom, prenom: user.prenom },
                        annulation: true,
                        mode: 'auto'
                    });
                    if (pdfResult && pdfResult.savedPath) {
                        afficherNotificationPersistante('success', 'PDF d\'annulation enregistré', pdfResult.fileName, 4000);
                    }
                } catch (pdfErr) {
                    console.error('Erreur génération PDF d\'annulation:', pdfErr);
                }
            }

            afficherNotificationPersistante('success', 'Absence supprimée', 'Soldes mis à jour.', 4000, null, null, true);
        } else {
            // Suppression d'un jour seul. Capture salarié AVANT pour le PDF si demandé.
            let salarieInfo = null;
            if (genererPdf) {
                try {
                    salarieInfo = await window.api.getSalarie(absenceCliquee.salarie_id);
                } catch (e) {
                    console.error('Impossible de récupérer le salarié pour le PDF d\'annulation:', e);
                }
            }

            // ICS CANCEL avant DELETE (l'absence doit encore exister en DB)
            await envoyerCancelOutlookSiDemande(absenceCliquee.id);

            const newIds = await supprimerUnJour(absenceCliquee, jourClique);
            // PUBLISH des sous-absences créées dans Outlook (l'event original a déjà été CANCEL)
            await envoyerPublishOutlookSiDemande(newIds);

            // PDF d'annulation du jour supprimé (1 journée)
            if (genererPdf && salarieInfo) {
                try {
                    const annee = new Date(jourClique).getFullYear();
                    const soldesApres = await window.api.getSoldes(absenceCliquee.salarie_id, annee);
                    const pdfResult = await window.api.genererPDF({
                        salarie: { nom: salarieInfo.nom, prenom: salarieInfo.prenom, role: salarieInfo.role || 'user' },
                        absence: {
                            type: absenceCliquee.type,
                            date_debut: jourClique,
                            date_fin: jourClique,
                            duree_jours: 1,
                            duree_heures: 7,
                            commentaire: absenceCliquee.commentaire || null
                        },
                        soldes: {
                            cp_n1: soldesApres ? soldesApres.cp_n1 : 0,
                            cp_n: soldesApres ? soldesApres.cp_n : 0,
                            rtt: soldesApres ? soldesApres.rtt : 0,
                            recup_heures: soldesApres ? soldesApres.recup_heures : 0
                        },
                        valideur: { nom: user.nom, prenom: user.prenom },
                        annulation: true,
                        mode: 'auto'
                    });
                    if (pdfResult && pdfResult.savedPath) {
                        afficherNotificationPersistante('success', 'PDF d\'annulation enregistré', pdfResult.fileName, 4000);
                    }
                } catch (pdfErr) {
                    console.error('Erreur génération PDF d\'annulation (jour seul):', pdfErr);
                }
            }
        }

        // Fermer la modal et recharger
        document.getElementById('modalSuppressionAbsence').style.display = 'none';
        await chargerCalendrierHistorique();

    } catch (error) {
        console.error('Erreur suppression:', error);
        afficherNotificationPersistante('error', 'Erreur lors de la suppression', error.message, 6000, null, null, true);
    }
});

// ========== FLOW SUPPRESSION CP (avec modale 2 de réaffectation) ==========

// Ajuste la décomposition (cp_n1, cp_n) après recrédit, en clampant les négatifs
// et en transférant l'excédent sur l'autre compteur pour préserver la somme.
function ajusterDecompositionApresRecredit(ancienN1, ancienN, recreditN1, recreditN) {
    let n1 = ancienN1 - recreditN1;
    let n = ancienN - recreditN;
    if (n1 < 0) { n += n1; n1 = 0; }
    if (n < 0)  { n1 += n; n = 0; }
    // Sécurité finale : pas de négatif
    return { debiteN1: Math.max(0, n1), debiteN: Math.max(0, n) };
}

async function flowSuppressionCp(typeSuppression, genererPdf) {
    const absence = absenceCliquee;
    const annee = new Date(absence.date_debut).getFullYear();
    const ancienDebiteN1 = Number(absence.debite_cp_n1) || 0;
    const ancienDebiteN = Number(absence.debite_cp_n) || 0;
    const cible = (typeSuppression === 'complete') ? absence.duree_jours : 1;

    // 1. Modale 2 : choix de la répartition. Aucune écriture en DB tant que pas confirmé.
    const choix = await ouvrirModalReaffectationCp({
        cible,
        ancienDebiteN1,
        ancienDebiteN,
        messageOrigine: construireMessageOrigine(ancienDebiteN1, ancienDebiteN, absence.duree_jours)
    });

    // Si l'admin annule, on ne fait rien (DELETE pas encore exécuté).
    // On retourne le flag pour que la modale 1 reste ouverte (l'admin reprend son choix).
    if (choix.cancelled) return { cancelled: true };

    // 2. Capturer les infos salarié si PDF demandé (avant DELETE pour éviter perdre la fiche)
    let salarieInfo = null;
    if (genererPdf) {
        try {
            salarieInfo = await window.api.getSalarie(absence.salarie_id);
        } catch (e) {
            console.error('Impossible de récupérer le salarié pour le PDF:', e);
        }
    }

    // 3. ICS CANCEL avant DELETE (l'absence doit encore exister en DB)
    await envoyerCancelOutlookSiDemande(absence.id);

    // 4. DELETE skipRecredit + recrédit selon choix
    await window.api.deleteAbsence(absence.id, { skipRecredit: true, adminId: user.id });
    await window.api.appliquerRecreditCp(absence.salarie_id, annee, choix.recreditN1, choix.recreditN);

    // Helper local pour générer le PDF d'annulation (même structure pour complete et jour seul)
    async function genererPdfAnnulationLocal(absencePourPdf) {
        if (!genererPdf || !salarieInfo) return;
        try {
            const soldesApres = await window.api.getSoldes(absence.salarie_id, annee);
            const pdfResult = await window.api.genererPDF({
                salarie: { nom: salarieInfo.nom, prenom: salarieInfo.prenom, role: salarieInfo.role || 'user' },
                absence: absencePourPdf,
                soldes: {
                    cp_n1: soldesApres ? soldesApres.cp_n1 : 0,
                    cp_n: soldesApres ? soldesApres.cp_n : 0,
                    rtt: soldesApres ? soldesApres.rtt : 0,
                    recup_heures: soldesApres ? soldesApres.recup_heures : 0
                },
                valideur: { nom: user.nom, prenom: user.prenom },
                annulation: true,
                mode: 'auto'
            });
            if (pdfResult && pdfResult.savedPath) {
                afficherNotificationPersistante('success', 'PDF d\'annulation enregistré', pdfResult.fileName, 4000);
            }
        } catch (pdfErr) {
            console.error('Erreur génération PDF d\'annulation:', pdfErr);
        }
    }

    if (typeSuppression === 'complete') {
        // 4a. PDF d'annulation pour la période complète
        await genererPdfAnnulationLocal({
            type: absence.type,
            date_debut: absence.date_debut,
            date_fin: absence.date_fin,
            duree_jours: absence.duree_jours,
            duree_heures: absence.duree_heures,
            commentaire: absence.commentaire || null
        });
        afficherNotificationPersistante('success', 'Absence supprimée', 'Soldes mis à jour.', 4000, null, null, true);
    } else {
        // 4b. Suppression jour seul : recréer les sous-absences avec décomposition ajustée
        const decomp = ajusterDecompositionApresRecredit(ancienDebiteN1, ancienDebiteN, choix.recreditN1, choix.recreditN);
        const newIds = await recreerSousAbsencesCp(absence, jourClique, decomp);
        // PUBLISH des sous-absences créées dans Outlook (l'event original a déjà été CANCEL)
        await envoyerPublishOutlookSiDemande(newIds);
        // PDF d'annulation pour le jour cliqué uniquement (1j)
        await genererPdfAnnulationLocal({
            type: absence.type,
            date_debut: jourClique,
            date_fin: jourClique,
            duree_jours: 1,
            duree_heures: 7,
            commentaire: absence.commentaire || null
        });
        afficherNotificationPersistante('success', 'Jour supprimé', 'Solde mis à jour.', 4000, null, null, true);
    }

    await chargerCalendrierHistorique();
}

function construireMessageOrigine(debiteN1, debiteN, dureeJours) {
    const total = debiteN1 + debiteN;
    if (total > 0) {
        if (debiteN1 > 0 && debiteN > 0) {
            return `Cette période avait été décomptée sur les deux soldes : <strong>${debiteN1.toFixed(2)} jour(s) sur CP N-1</strong> et <strong>${debiteN.toFixed(2)} jour(s) sur CP N</strong>.`;
        } else if (debiteN1 > 0) {
            return `Cette période avait été décomptée intégralement sur <strong>CP N-1</strong> (${debiteN1.toFixed(2)} jour(s)).`;
        } else {
            return `Cette période avait été décomptée intégralement sur <strong>CP N</strong> (${debiteN.toFixed(2)} jour(s)).`;
        }
    } else {
        return `Cette période faisait <strong>${dureeJours.toFixed(2)} jour(s)</strong>. <em>Décomposition d'origine non mémorisée.</em>`;
    }
}

// Recrée la/les sous-absence(s) après suppression d'un jour seul, sans débiter le solde.
async function recreerSousAbsencesCp(absence, dateISO, decompositionGlobale) {
    const dateDebut = new Date(absence.date_debut);
    const dateFin = new Date(absence.date_fin);
    const dateASupprimer = new Date(dateISO);

    // Cas 1 : premier jour supprimé
    if (dateISO === absence.date_debut) {
        const nouvelleDateDebut = new Date(dateASupprimer);
        nouvelleDateDebut.setDate(nouvelleDateDebut.getDate() + 1);
        const newAbs = await window.api.createAbsence({
            salarie_id:   absence.salarie_id,
            type:         absence.type,
            date_debut:   formatDateISO(nouvelleDateDebut),
            date_fin:     absence.date_fin,
            duree_jours:  absence.duree_jours - 1,
            duree_heures: absence.duree_heures - 7,
            commentaire:  absence.commentaire,
            autoValide:   true,
            skipNotification: true
        });
        await window.api.setDecompositionAbsence(newAbs.id, decompositionGlobale.debiteN1, decompositionGlobale.debiteN);
        return [newAbs.id];
    }

    // Cas 2 : dernier jour supprimé
    if (dateISO === absence.date_fin) {
        const nouvelleDateFin = new Date(dateASupprimer);
        nouvelleDateFin.setDate(nouvelleDateFin.getDate() - 1);
        const newAbs = await window.api.createAbsence({
            salarie_id:   absence.salarie_id,
            type:         absence.type,
            date_debut:   absence.date_debut,
            date_fin:     formatDateISO(nouvelleDateFin),
            duree_jours:  absence.duree_jours - 1,
            duree_heures: absence.duree_heures - 7,
            commentaire:  absence.commentaire,
            autoValide:   true,
            skipNotification: true
        });
        await window.api.setDecompositionAbsence(newAbs.id, decompositionGlobale.debiteN1, decompositionGlobale.debiteN);
        return [newAbs.id];
    }

    // Cas 3 : milieu (split en 2). On répartit la décomposition globale entre les 2 morceaux :
    // CP_N-1 priority sur la 1re absence, le reste sur la 2e.
    const jourAvant = new Date(dateASupprimer); jourAvant.setDate(jourAvant.getDate() - 1);
    const jourApres = new Date(dateASupprimer); jourApres.setDate(jourApres.getDate() + 1);
    const joursPartie1 = Math.ceil((jourAvant - dateDebut) / (1000 * 60 * 60 * 24)) + 1;
    const joursPartie2 = absence.duree_jours - joursPartie1 - 1;

    const newAbs1 = await window.api.createAbsence({
        salarie_id:   absence.salarie_id,
        type:         absence.type,
        date_debut:   absence.date_debut,
        date_fin:     formatDateISO(jourAvant),
        duree_jours:  joursPartie1,
        duree_heures: joursPartie1 * 7,
        commentaire:  absence.commentaire,
        autoValide:   true,
        skipNotification: true
    });
    const newAbs2 = await window.api.createAbsence({
        salarie_id:   absence.salarie_id,
        type:         absence.type,
        date_debut:   formatDateISO(jourApres),
        date_fin:     absence.date_fin,
        duree_jours:  joursPartie2,
        duree_heures: joursPartie2 * 7,
        commentaire:  absence.commentaire,
        autoValide:   true,
        skipNotification: true
    });

    // Répartition de la décomposition globale entre les 2 morceaux (CP_N-1 priority sur le 1er)
    const totalN1 = decompositionGlobale.debiteN1;
    const totalN = decompositionGlobale.debiteN;
    const p1N1 = Math.min(totalN1, joursPartie1);
    const p1N = joursPartie1 - p1N1;
    const p2N1 = totalN1 - p1N1;
    const p2N = totalN - p1N;
    await window.api.setDecompositionAbsence(newAbs1.id, p1N1, p1N);
    await window.api.setDecompositionAbsence(newAbs2.id, Math.max(0, p2N1), Math.max(0, p2N));
    return [newAbs1.id, newAbs2.id];
}

// ========== MODALE 2 : RÉAFFECTATION CP ==========
// Retourne { recreditN1, recreditN } si confirme, ou { cancelled: true } si annule.
function ouvrirModalReaffectationCp({ cible, ancienDebiteN1, ancienDebiteN, messageOrigine }) {
    return new Promise((resolve) => {
        const modal = document.getElementById('modalReaffectationCp');
        const infoEl = document.getElementById('reaffectationInfoOrigine');
        const montantEl = document.getElementById('reaffectationMontant');
        const cibleEl = document.getElementById('reaffectationCible');
        const inputN1 = document.getElementById('reaffecterCpN1');
        const inputN = document.getElementById('reaffecterCpN');
        const totalEl = document.getElementById('reaffectationTotal');
        const checkEl = document.getElementById('reaffectationCheck');
        const btnConfirmer = document.getElementById('btnConfirmerReaffectation');
        const btnAnnuler = document.getElementById('btnAnnulerReaffectation');

        infoEl.innerHTML = messageOrigine;
        montantEl.textContent = cible.toFixed(2);
        cibleEl.textContent = cible.toFixed(2);

        // Cacher l'aide « Choisis la répartition... » pour les suppressions d'un jour seul (cible = 1)
        // — la phrase n'apporte rien quand il n'y a qu'un jour à placer.
        const aideEl = document.getElementById('reaffectationAide');
        if (aideEl) aideEl.style.display = (cible <= 1) ? 'none' : 'flex';

        // Pré-remplissage : suit la décomposition d'origine, plafonné à la cible.
        let preN1, preN;
        const totalAncien = ancienDebiteN1 + ancienDebiteN;
        if (totalAncien > 0) {
            preN1 = Math.min(ancienDebiteN1, cible);
            preN = cible - preN1;
        } else {
            preN1 = 0;
            preN = cible;
        }
        inputN1.value = preN1.toFixed(2);
        inputN.value = preN.toFixed(2);

        function rafraichir() {
            const v1 = parseFloat(inputN1.value) || 0;
            const v = parseFloat(inputN.value) || 0;
            const total = v1 + v;
            totalEl.textContent = total.toFixed(2);
            const ok = Math.abs(total - cible) < 0.001 && v1 >= 0 && v >= 0;
            if (ok) {
                checkEl.innerHTML = '<i class="fa-solid fa-circle-check"></i>';
                checkEl.className = 'reaffectation-check ok';
                btnConfirmer.disabled = false;
            } else {
                checkEl.innerHTML = '<i class="fa-solid fa-circle-xmark"></i>';
                checkEl.className = 'reaffectation-check ko';
                btnConfirmer.disabled = true;
            }
        }

        inputN1.oninput = rafraichir;
        inputN.oninput = rafraichir;
        rafraichir();

        btnConfirmer.onclick = () => {
            const recreditN1 = parseFloat(inputN1.value) || 0;
            const recreditN = parseFloat(inputN.value) || 0;
            modal.style.display = 'none';
            resolve({ recreditN1, recreditN });
        };

        btnAnnuler.onclick = () => {
            modal.style.display = 'none';
            resolve({ cancelled: true });
        };

        modal.style.display = 'flex';
    });
}

// Fonction pour supprimer un seul jour
async function supprimerUnJour(absence, dateISO) {
    const dateDebut = new Date(absence.date_debut);
    const dateFin = new Date(absence.date_fin);
    const dateASupprimer = new Date(dateISO);
    const anneeEnCours = new Date().getFullYear();

    // Stratégie : deleteAbsence recrédite le solde complet, puis on recrée
    // la/les partie(s) restante(s) et on redéduit leur durée.

    // Cas 1 : Supprimer le premier jour
    if (dateISO === absence.date_debut) {
        const nouvelleDateDebut = new Date(dateASupprimer);
        nouvelleDateDebut.setDate(nouvelleDateDebut.getDate() + 1);

        const nouvelleDureeJours  = absence.duree_jours  - 1;
        const nouvelleDureeHeures = absence.duree_heures - 7;

        await window.api.deleteAbsence(absence.id, { adminId: user.id });
        const newAbs1 = await window.api.createAbsence({
            salarie_id:   absence.salarie_id,
            type:         absence.type,
            date_debut:   formatDateISO(nouvelleDateDebut),
            date_fin:     absence.date_fin,
            duree_jours:  nouvelleDureeJours,
            duree_heures: nouvelleDureeHeures,
            commentaire:  absence.commentaire,
            autoValide:   true,
            skipNotification: true
        });
        await window.api.updateSoldesAfterAbsence(
            absence.salarie_id, anneeEnCours, absence.type,
            nouvelleDureeJours, nouvelleDureeHeures, newAbs1.id
        );

        afficherNotificationPersistante('success', 'Premier jour supprimé', 'Soldes mis à jour.', 4000, null, null, true);
        return [newAbs1.id];
    }

    // Cas 2 : Supprimer le dernier jour
    if (dateISO === absence.date_fin) {
        const nouvelleDateFin = new Date(dateASupprimer);
        nouvelleDateFin.setDate(nouvelleDateFin.getDate() - 1);

        const nouvelleDureeJours  = absence.duree_jours  - 1;
        const nouvelleDureeHeures = absence.duree_heures - 7;

        await window.api.deleteAbsence(absence.id, { adminId: user.id });
        const newAbs2 = await window.api.createAbsence({
            salarie_id:   absence.salarie_id,
            type:         absence.type,
            date_debut:   absence.date_debut,
            date_fin:     formatDateISO(nouvelleDateFin),
            duree_jours:  nouvelleDureeJours,
            duree_heures: nouvelleDureeHeures,
            commentaire:  absence.commentaire,
            autoValide:   true,
            skipNotification: true
        });
        await window.api.updateSoldesAfterAbsence(
            absence.salarie_id, anneeEnCours, absence.type,
            nouvelleDureeJours, nouvelleDureeHeures, newAbs2.id
        );

        afficherNotificationPersistante('success', 'Dernier jour supprimé', 'Soldes mis à jour.', 4000, null, null, true);
        return [newAbs2.id];
    }

    // Cas 3 : Supprimer un jour au milieu (couper en 2)
    const jourAvant = new Date(dateASupprimer);
    jourAvant.setDate(jourAvant.getDate() - 1);

    const jourApres = new Date(dateASupprimer);
    jourApres.setDate(jourApres.getDate() + 1);

    // joursPartie1 calculé par différence calendaire (approximation acceptable)
    // joursPartie2 déduit de la durée originale pour rester cohérent (évite le bug jours calendaires)
    const joursPartie1 = Math.ceil((jourAvant - dateDebut) / (1000 * 60 * 60 * 24)) + 1;
    const joursPartie2 = absence.duree_jours - joursPartie1 - 1;

    await window.api.deleteAbsence(absence.id, { adminId: user.id });

    // Partie 1
    const newAbsP1 = await window.api.createAbsence({
        salarie_id:   absence.salarie_id,
        type:         absence.type,
        date_debut:   absence.date_debut,
        date_fin:     formatDateISO(jourAvant),
        duree_jours:  joursPartie1,
        duree_heures: joursPartie1 * 7,
        commentaire:  absence.commentaire,
        autoValide:   true,
        skipNotification: true
    });
    await window.api.updateSoldesAfterAbsence(
        absence.salarie_id, anneeEnCours, absence.type, joursPartie1, joursPartie1 * 7, newAbsP1.id
    );

    // Partie 2
    const newAbsP2 = await window.api.createAbsence({
        salarie_id:   absence.salarie_id,
        type:         absence.type,
        date_debut:   formatDateISO(jourApres),
        date_fin:     absence.date_fin,
        duree_jours:  joursPartie2,
        duree_heures: joursPartie2 * 7,
        commentaire:  absence.commentaire,
        autoValide:   true,
        skipNotification: true
    });
    await window.api.updateSoldesAfterAbsence(
        absence.salarie_id, anneeEnCours, absence.type, joursPartie2, joursPartie2 * 7, newAbsP2.id
    );

    afficherNotificationPersistante('success', 'Jour supprimé', 'Absence coupée en 2 périodes. Soldes mis à jour.', 4000, null, null, true);
    return [newAbsP1.id, newAbsP2.id];
}

function formatDateISO(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
init();

// ========== SOUMISSION DU FORMULAIRE ADMIN "MES CONGÉS" ==========

const formAbsenceUser = document.getElementById('formAbsenceUser');

if (formAbsenceUser) {
    formAbsenceUser.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const errorMsg = document.getElementById('errorMessageUser');
        const successMsg = document.getElementById('successMessageUser');
        
        errorMsg.textContent = '';
        errorMsg.classList.remove('show');
        successMsg.textContent = '';
        successMsg.classList.remove('show');
        
        const typeAbsence = document.getElementById('typeAbsenceUser').value;
        const dateDebut = document.getElementById('dateDebutUser').value;
        const dateFin = document.getElementById('dateFinUser').value;
        const debutPeriode = document.getElementById('debutApremUser').value === 'pm' ? 'apres-midi' : 'matin';
        const finPeriode = document.getElementById('finMidiUser').value === 'am' ? 'midi' : 'fin-journee';
        const commentaire = document.getElementById('commentaireUser').value;
        const recupType = document.getElementById('recupTypeUser')?.value;
        const recupHeures = document.getElementById('recupHeuresUser')?.value;
        
        if (!typeAbsence || !dateDebut || !dateFin) {
            errorMsg.textContent = 'Veuillez remplir tous les champs obligatoires';
            errorMsg.classList.add('show');
            return;
        }
        
        try {
            // Calculer la durée
            let dureeJours = 0;
            let dureeHeures = 0;
            
            if (typeAbsence === 'RECUP' && recupType === 'heures') {
                if (parseFloat(recupHeures) > 2.5) {
                    errorMsg.textContent = 'Au-delà de 2h30, posez une demi-journée au lieu d\'heures.';
                    errorMsg.classList.add('show');
                    return;
                }
                dureeHeures = parseFloat(recupHeures);
                dureeJours = dureeHeures / 7;
            } else {
                const result = await window.api.calculerDuree(dateDebut, dateFin, debutPeriode, finPeriode);
                dureeJours = result.dureeJours;
                dureeHeures = result.dureeHeures;
            }

            // Mapper le type CP vers CP_N (la base n'accepte que CP_N ou CP_N1)
            let typeAbsenceFinal = typeAbsence;
            if (typeAbsence === 'CP') {
                typeAbsenceFinal = 'CP_N';
            }

            // Préparer les données
            const isRecupHoraire = typeAbsence === 'RECUP' && recupType === 'heures';
            const absenceData = {
                salarie_id: user.id,
                type: typeAbsenceFinal,
                date_debut: dateDebut,
                date_fin: dateFin,
                duree_jours: isRecupHoraire ? null : dureeJours,
                duree_heures: typeAbsence === 'RECUP' ? dureeHeures : null,
                commentaire: commentaire || null,
                debut_periode: debutPeriode,
                fin_periode: finPeriode,
                autoValide: true,
                skipNotification: true
            };

            // Créer l'absence
            const result = await window.api.createAbsence(absenceData);
            
            if (result.success) {
                // Mettre à jour les soldes
                if (typeAbsence !== 'MALADIE') {
                    await window.api.updateSoldesAfterAbsence(
                        user.id,
                        anneeActuelle,
                        typeAbsenceFinal,
                        dureeJours,
                        dureeHeures,
                        result.id
                    );
                }
                
                // Récupérer les infos complètes du salarié pour le PDF
                const salarieInfo = await window.api.getSalarie(user.id);

                // Récupérer les soldes mis à jour
                const soldesApres = await window.api.getSoldes(user.id, anneeActuelle);

                // Générer le PDF avec la structure attendue par main.js (impression directe)
                const pdfData = {
                    salarie: {
                        nom: salarieInfo.nom,
                        prenom: salarieInfo.prenom,
                        role: 'admin'
                    },
                    absence: {
                        type: typeAbsenceFinal,
                        date_debut: dateDebut,
                        date_fin: dateFin,
                        duree_jours: dureeJours,
                        duree_heures: dureeHeures,
                        commentaire: commentaire || ''
                    },
                    soldes: {
                        cp_n1: soldesApres.cp_n1,
                        cp_n: soldesApres.cp_n,
                        rtt: soldesApres.rtt,
                        recup_heures: soldesApres.recup_heures
                    },
                    mode: 'print'
                };

                const pdfResult = await window.api.genererPDF(pdfData);

                // Sync calendrier Outlook (opt-in admin via Paramètres).
                // includeName: true → admin = calendrier équipe, affiche le nom du salarié.
                try {
                    const cfg = await window.api.getConfigApp();
                    if (cfg && (cfg.sync_outlook_admin === '1' || cfg.sync_outlook_admin === 1)) {
                        await window.api.genererIcsAbsence(result.id, { includeName: true });
                    }
                } catch (errIcs) {
                    console.error('[ICS] Erreur génération:', errIcs);
                }

                // Afficher succès (adapté selon impression réussie ou pas)
                if (pdfResult && pdfResult.printed) {
                    successMsg.textContent = `✅ Absence enregistrée ! Document envoyé à l'imprimante (${pdfResult.printer}).`;
                } else if (pdfResult && pdfResult.savedPath) {
                    successMsg.textContent = '✅ Absence enregistrée ! PDF sauvegardé.';
                } else {
                    successMsg.textContent = '✅ Absence enregistrée avec succès !';
                }
                successMsg.classList.add('show');
                setTimeout(() => { successMsg.classList.remove('show'); }, 3000);

                // Réinitialiser le formulaire
                formAbsenceUser.reset();
                document.getElementById('resumeAbsenceUser').style.display = 'none';
                const recupFieldsUserEl = document.getElementById('recupFieldsUser');
                if (recupFieldsUserEl) recupFieldsUserEl.style.display = 'none';
                
                // Rafraîchir les données
                await loadSoldesAdmin();
                await chargerCalendrierUser();
                await afficherHistoriqueAdmin();
                
                // Enlever le surlignage
                document.querySelectorAll('.jour.preview').forEach(j => j.classList.remove('preview'));
                
            } else {
                throw new Error('Erreur lors de la création');
            }

        } catch (error) {
            console.error('Erreur:', error);
            errorMsg.textContent = 'Erreur lors de l\'enregistrement de l\'absence';
            errorMsg.classList.add('show');
        }
    });
}

// ========== MODAL HEURES SUPPLÉMENTAIRES (ADMIN) ==========

function initModalHeuresSupAdmin() {
    const modal = document.getElementById('modalHeuresSupAdmin');
    if (!modal) return;

    document.getElementById('heuresSupDateAdmin').value = new Date().toISOString().split('T')[0];

    const toggle = document.getElementById('hsupTypeToggleAdmin');
    const headerHsup = document.getElementById('hsupModalHeaderAdmin');
    const titreHsup = document.getElementById('hsupModalTitreAdmin');
    function appliquerHabillageHsupAdmin(type) {
        if (!headerHsup || !titreHsup) return;
        const btnEnreg = document.getElementById('btnEnregistrerHeuresSupAdmin');
        if (type === 'retrait') {
            headerHsup.classList.add('hsup-retrait');
            titreHsup.textContent = 'Déclarer une absence (en heures)';
            if (btnEnreg) btnEnreg.classList.add('hsup-retrait');
        } else {
            headerHsup.classList.remove('hsup-retrait');
            titreHsup.textContent = 'Déclarer des heures supp. faites';
            if (btnEnreg) btnEnreg.classList.remove('hsup-retrait');
        }
        verifierLimiteHsupAdmin();
    }
    async function verifierLimiteHsupAdmin() {
        const input = document.getElementById('heuresSupNbAdmin');
        const dateInput = document.getElementById('heuresSupDateAdmin');
        const msg = document.getElementById('heuresSupMsgAdmin');
        const btnEnreg = document.getElementById('btnEnregistrerHeuresSupAdmin');
        if (!input || !msg) return;
        const type = (toggle && toggle.dataset.activeType) || 'credit';
        const val = parseFloat(input.value);

        if (type === 'retrait' && !isNaN(val) && val > 2.5) {
            msg.textContent = "Au-delà de 2h30, posez une demi-journée (formulaire d'absence) au lieu d'heures.";
            msg.className = 'form-error';
            msg.style.display = 'block';
            if (btnEnreg) btnEnreg.disabled = true;
            return;
        }

        if (type === 'retrait' && dateInput && dateInput.value) {
            const [y, m, d] = dateInput.value.split('-').map(Number);
            const dayOfWeek = new Date(y, m - 1, d).getDay();
            if (dayOfWeek === 0 || dayOfWeek === 6) {
                msg.textContent = "Impossible de poser une absence un week-end.";
                msg.className = 'form-error';
                msg.style.display = 'block';
                if (btnEnreg) btnEnreg.disabled = true;
                return;
            }
            try {
                const feries = await window.api.getJoursFeries(y);
                const ferie = feries.find(f => f.date === dateInput.value);
                if (ferie) {
                    msg.textContent = `Impossible de poser une absence un jour férié (${ferie.libelle}).`;
                    msg.className = 'form-error';
                    msg.style.display = 'block';
                    if (btnEnreg) btnEnreg.disabled = true;
                    return;
                }
            } catch (e) { /* ignorer */ }
            try {
                const absencesUser = await window.api.getAbsences(user.id);
                const d = dateInput.value;
                const conflit = absencesUser.find(a => {
                    if (d < a.date_debut || d > a.date_fin) return false;
                    if (d > a.date_debut && d < a.date_fin) return true;
                    if (d === a.date_debut && a.debut_periode === 'apres-midi') return false;
                    if (d === a.date_fin && a.fin_periode === 'midi') return false;
                    return true;
                });
                if (conflit) {
                    msg.textContent = "Une absence couvre déjà toute la journée.";
                    msg.className = 'form-error';
                    msg.style.display = 'block';
                    if (btnEnreg) btnEnreg.disabled = true;
                    return;
                }
            } catch (e) { /* ignorer */ }
        }

        if (msg.classList.contains('form-error')) msg.style.display = 'none';
        if (btnEnreg) btnEnreg.disabled = false;
    }
    if (toggle) {
        toggle.querySelectorAll('.hsup-type-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                toggle.dataset.activeType = btn.dataset.type;
                toggle.querySelectorAll('.hsup-type-btn').forEach(b => b.classList.toggle('active', b === btn));
                appliquerHabillageHsupAdmin(btn.dataset.type);
            });
        });
    }
    const heuresInputAdmin = document.getElementById('heuresSupNbAdmin');
    if (heuresInputAdmin) heuresInputAdmin.addEventListener('input', verifierLimiteHsupAdmin);
    const dateHsupInputAdmin = document.getElementById('heuresSupDateAdmin');
    if (dateHsupInputAdmin) dateHsupInputAdmin.addEventListener('change', verifierLimiteHsupAdmin);

    // Fonction réutilisable d'ouverture de la modale de saisie (toggle reset à crédit)
    function ouvrirSaisieHeuresSupAdmin() {
        document.getElementById('heuresSupMsgAdmin').style.display = 'none';
        if (toggle) {
            toggle.dataset.activeType = 'credit';
            toggle.querySelectorAll('.hsup-type-btn').forEach(b => b.classList.toggle('active', b.dataset.type === 'credit'));
        }
        appliquerHabillageHsupAdmin('credit');
        modal.style.display = 'flex';
    }

    // Bouton principal "Heures sup" → modale de choix (voir / saisir)
    document.getElementById('btnAjouterHeuresSup').addEventListener('click', () => {
        document.getElementById('modalChoixHeuresSupAdmin').style.display = 'flex';
    });

    // Boutons de la modale de choix
    const fermerChoixAdmin = () => { document.getElementById('modalChoixHeuresSupAdmin').style.display = 'none'; };
    document.getElementById('closeModalChoixHeuresSupAdmin').addEventListener('click', fermerChoixAdmin);
    document.getElementById('btnChoixNouvelleSaisieAdmin').addEventListener('click', () => {
        fermerChoixAdmin();
        ouvrirSaisieHeuresSupAdmin();
    });
    document.getElementById('btnChoixVoirSaisiesAdmin').addEventListener('click', async () => {
        fermerChoixAdmin();
        await ouvrirHistoriqueRecupAdminSelf();
    });

    document.getElementById('closeModalHeuresSupAdmin').addEventListener('click', () => {
        modal.style.display = 'none';
    });

    document.getElementById('btnAnnulerHeuresSupAdmin').addEventListener('click', () => {
        modal.style.display = 'none';
    });

    document.getElementById('btnEnregistrerHeuresSupAdmin').addEventListener('click', async () => {
        const heuresAbs = parseFloat(document.getElementById('heuresSupNbAdmin').value);
        const date = document.getElementById('heuresSupDateAdmin').value;
        const commentaire = document.getElementById('heuresSupCommentaireAdmin').value.trim();
        const msg = document.getElementById('heuresSupMsgAdmin');
        const type = (toggle && toggle.dataset.activeType) || 'credit';

        if (!heuresAbs || heuresAbs <= 0 || !date) {
            msg.textContent = "Veuillez renseigner le nombre d'heures et la date.";
            msg.className = 'form-error';
            msg.style.display = 'block';
            return;
        }

        if (type === 'retrait' && heuresAbs > 2.5) {
            msg.textContent = "Au-delà de 2h30, posez une demi-journée (formulaire d'absence) au lieu d'heures.";
            msg.className = 'form-error';
            msg.style.display = 'block';
            return;
        }

        if (type === 'retrait') {
            const [y, m, d] = date.split('-').map(Number);
            const dayOfWeek = new Date(y, m - 1, d).getDay();
            if (dayOfWeek === 0 || dayOfWeek === 6) {
                msg.textContent = "Impossible de poser une absence un week-end.";
                msg.className = 'form-error';
                msg.style.display = 'block';
                return;
            }
            try {
                const feries = await window.api.getJoursFeries(y);
                const ferie = feries.find(f => f.date === date);
                if (ferie) {
                    msg.textContent = `Impossible de poser une absence un jour férié (${ferie.libelle}).`;
                    msg.className = 'form-error';
                    msg.style.display = 'block';
                    return;
                }
            } catch (e) { /* ignorer */ }
            try {
                const absencesUser = await window.api.getAbsences(user.id);
                const conflit = absencesUser.find(a => {
                    if (date < a.date_debut || date > a.date_fin) return false;
                    if (date > a.date_debut && date < a.date_fin) return true;
                    if (date === a.date_debut && a.debut_periode === 'apres-midi') return false;
                    if (date === a.date_fin && a.fin_periode === 'midi') return false;
                    return true;
                });
                if (conflit) {
                    msg.textContent = "Une absence couvre déjà toute la journée.";
                    msg.className = 'form-error';
                    msg.style.display = 'block';
                    return;
                }
            } catch (e) { /* ignorer */ }
        }

        const heures = type === 'retrait' ? -heuresAbs : heuresAbs;

        try {
            // L'admin valide pour soi-même → autoValide=true (court-circuite le workflow)
            await window.api.ajouterRecup({
                salarie_id: user.id,
                annee: new Date(date).getFullYear(),
                heures,
                date,
                commentaire: commentaire || null,
                autoValide: true
            });

            msg.textContent = type === 'retrait'
                ? `${heuresAbs}h retirées du solde.`
                : `${heuresAbs}h ajoutées au solde.`;
            msg.className = 'form-success';
            msg.style.display = 'block';

            await loadSoldesAdmin();
            await chargerCalendrierUser();

            setTimeout(() => {
                modal.style.display = 'none';
                document.getElementById('heuresSupNbAdmin').value = '';
                document.getElementById('heuresSupCommentaireAdmin').value = '';
                msg.style.display = 'none';
            }, 1500);
        } catch (error) {
            console.error('Erreur ajout heures sup:', error);
            msg.textContent = "Erreur lors de l'enregistrement.";
            msg.className = 'form-error';
            msg.style.display = 'block';
        }
    });
}

// ========== TEST TOASTS MULTIPLES — décommenter pour tester ("reactive le test des notifs") ==========
// setTimeout(() => {
//     afficherNotificationPersistante('success', 'Absence posée — Marie Martin', 'RTT · du 10/03 au 10/03 (1j) · Solde restant : 4j');
//     setTimeout(() => afficherNotificationPersistante('success', 'Absence posée — Paul Lemaire', 'CP · du 15/03 au 19/03 (5j) · Solde restant : 8j'), 800);
//     setTimeout(() => afficherNotificationPersistante('error', 'Absence posée — Sophie Bernard', 'MALADIE · du 12/03 au 14/03 (3j)'), 1600);
// }, 3000);
// ========== FIN TEST ==========

initModalHeuresSupAdmin();

// ========== SECTION PARAMETRES ==========

async function chargerParametres() {
    try {
        const config = await window.api.getConfigApp();
        document.getElementById('tauxCpNormal').value = config.taux_cp_normal || '2.08333';
        document.getElementById('tauxCpArret').value = config.taux_cp_arret || '1.66333';
        const syncCheckbox = document.getElementById('syncOutlookAdmin');
        if (syncCheckbox) syncCheckbox.checked = config.sync_outlook_admin === '1' || config.sync_outlook_admin === 1;
    } catch (error) {
        console.error('Erreur chargement paramètres:', error);
    }
}

document.getElementById('syncOutlookAdmin')?.addEventListener('change', async (e) => {
    const msg = document.getElementById('syncOutlookAdminMsg');
    const valeur = e.target.checked ? '1' : '0';
    try {
        await window.api.updateConfigApp('sync_outlook_admin', valeur);
        msg.textContent = e.target.checked ? '✓ Synchronisation activée' : '✓ Synchronisation désactivée';
        msg.className = 'param-msg success';
        setTimeout(() => { msg.textContent = ''; msg.className = 'param-msg'; }, 2500);
    } catch (error) {
        console.error('Erreur sauvegarde sync_outlook_admin:', error);
        msg.textContent = 'Erreur';
        msg.className = 'param-msg error';
        e.target.checked = !e.target.checked; // revert visuel
    }
});

document.getElementById('btnSaveParamTaux')?.addEventListener('click', async () => {
    const tauxNormal = document.getElementById('tauxCpNormal').value;
    const tauxArret = document.getElementById('tauxCpArret').value;
    const msg = document.getElementById('paramTauxMsg');

    try {
        await window.api.updateConfigApp('taux_cp_normal', tauxNormal);
        await window.api.updateConfigApp('taux_cp_arret', tauxArret);
        msg.textContent = 'Paramètres enregistrés !';
        msg.className = 'param-msg success';
        setTimeout(() => { msg.textContent = ''; msg.className = 'param-msg'; }, 3000);
    } catch (error) {
        console.error('Erreur sauvegarde paramètres:', error);
        msg.textContent = 'Erreur lors de la sauvegarde';
        msg.className = 'param-msg error';
    }
});