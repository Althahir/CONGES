const { app, BrowserWindow, ipcMain, dialog, powerMonitor } = require('electron');
const { createClient } = require('@libsql/client');
const { clientAvecRetry } = require('./handlers/utils-db');
const fs = require('fs');
const path = require('path');
if (require('electron-squirrel-startup')) {
  app.quit();
  return;
}

// Forcer le dossier userData à "conges-lce" quel que soit le productName
app.setPath('userData', path.join(app.getPath('appData'), 'conges-lce'));

// ========== SENTRY (suivi des erreurs prod) ==========
// Init AVANT l'ouverture de la fenêtre pour capturer les erreurs précoces.
// Skip en dev (npm start) — on ne pollue pas le quota Sentry pendant le dev.
//
// DSN hardcodé : un DSN Sentry n'est PAS un secret (cf. doc Sentry — il ne permet que
// d'ingérer des events, pas de lire ou modifier quoi que ce soit). Le mettre dans le code
// évite de devoir éditer config.json sur chaque poste prod. Surcharge possible via
// config.json (champ `sentryDsn`) si besoin de switcher de projet sans rebuild.
const SENTRY_DSN_DEFAULT = 'https://9971861dcef5da1acd0b1e8c07ff2324@o4511349559066624.ingest.de.sentry.io/4511354115981392c'; // ← Coller ici le DSN du projet Sentry "conges-lce"

if (app.isPackaged) {
    try {
        const Sentry = require('@sentry/electron/main');

        // Surcharge possible via config.json (sinon valeur hardcodée)
        const _configPath = path.join(app.getPath('userData'), 'config.json');
        let _sentryDsn = SENTRY_DSN_DEFAULT;
        try {
            if (fs.existsSync(_configPath)) {
                const _conf = JSON.parse(fs.readFileSync(_configPath, 'utf8'));
                if (_conf.sentryDsn) _sentryDsn = _conf.sentryDsn;
            }
        } catch (_) { /* on garde le DSN par défaut */ }

        if (_sentryDsn) {
            // Scrubber strict : retire emails, JWT (tokens Turso), URLs DB des messages, traces et breadcrumbs.
            const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
            const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
            const DB_URL_RE = /libsql:\/\/[^\s'"]+/g;
            const scrub = (s) => typeof s === 'string'
                ? s.replace(EMAIL_RE, '[EMAIL]').replace(JWT_RE, '[JWT]').replace(DB_URL_RE, '[DB_URL]')
                : s;

            Sentry.init({
                dsn: _sentryDsn,
                release: app.getVersion(),
                environment: app.isPackaged ? 'production' : 'development',
                sampleRate: 0.5,             // n'envoie que 50% des erreurs (filet contre les boucles)
                maxBreadcrumbs: 30,
                beforeSend: (event) => {
                    if (event.message) event.message = scrub(event.message);
                    if (event.exception && event.exception.values) {
                        event.exception.values.forEach(ex => { if (ex.value) ex.value = scrub(ex.value); });
                    }
                    if (event.breadcrumbs) {
                        event.breadcrumbs.forEach(b => {
                            if (b.message) b.message = scrub(b.message);
                            if (b.data) Object.keys(b.data).forEach(k => {
                                if (typeof b.data[k] === 'string') b.data[k] = scrub(b.data[k]);
                            });
                        });
                    }
                    delete event.user;                          // jamais d'identité
                    if (event.request) delete event.request.data; // pas de payload IPC
                    return event;
                },
            });
            console.log('[Sentry] init OK — release', app.getVersion());
        }
    } catch (e) {
        console.error('[Sentry] init failed (non bloquant) :', e.message);
    }
}

// Mises à jour automatiques via update.electronjs.org (no-op en dev, skip si pas de Squirrel)
// Check toutes les heures, télécharge en background, le renderer affiche un toast custom
// quand une maj est téléchargée (pas de dialog Electron par défaut)
if (app.isPackaged) {
    try {
        const { updateElectronApp } = require('update-electron-app');
        updateElectronApp({ updateInterval: '1 hour', notifyUser: false });

        const { autoUpdater } = require('electron');
        autoUpdater.on('update-downloaded', (event, releaseNotes, releaseName) => {
            if (ctx.mainWindow && ctx.mainWindow.webContents) {
                ctx.mainWindow.webContents.send('update-downloaded', { version: releaseName || '' });
            }
        });
    } catch (e) {
        console.error('[update-electron-app] init failed:', e);
    }
}

// Handler IPC : appliquer la mise à jour (redémarre l'app)
ipcMain.handle('applyUpdate', () => {
    const { autoUpdater } = require('electron');
    autoUpdater.quitAndInstall();
});

// Contexte partagé avec les handlers
const ctx = { db: null, mainWindow: null };

// ========== CONFIGURATION TURSO ==========

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

function readConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        }
    } catch (e) {
        console.error('Erreur lecture config.json :', e);
    }
    return null;
}

function saveConfig(config) {
    const dir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

async function getTursoConfig() {
    // En dev (npm start) → DB locale SQLite (DOCS/conges.db)
    if (!app.isPackaged) {
        const dbLocalPath = path.resolve(__dirname, '..', 'DOCS', 'conges.db');
        if (!fs.existsSync(dbLocalPath)) {
            await dialog.showMessageBox({
                type: 'error',
                title: 'DB locale introuvable',
                message: `Mode développement : le fichier DB locale est manquant.\n\nChemin attendu : ${dbLocalPath}`,
                buttons: ['Quitter'],
            });
            app.quit();
            return null;
        }
        console.log('[DEV] Connexion DB locale SQLite :', dbLocalPath);
        return { url: `file:${dbLocalPath}`, authToken: null };
    }

    // En prod → Turso cloud (config.json dans AppData)
    const config = readConfig();
    if (config && config.tursoUrl && config.tursoToken) {
        console.log('Config Turso (config.json) :', config.tursoUrl);
        return { url: config.tursoUrl, authToken: config.tursoToken };
    }

    // Premier lancement — demander URL et token
    const { response, checkboxChecked } = await dialog.showMessageBox({
        type: 'info',
        title: 'Configuration Turso',
        message: 'La base de données Turso n\'est pas encore configurée.\n\nVeuillez renseigner l\'URL et le token dans le fichier :\n' + CONFIG_PATH + '\n\nFormat attendu :\n{\n  "tursoUrl": "libsql://votre-db.turso.io",\n  "tursoToken": "votre-token"\n}',
        buttons: ['Quitter'],
    });

    app.quit();
    return null;
}

// Wrapper IPC centralisé — try/catch + logging
function safeHandle(channel, handler) {
    ipcMain.handle(channel, async (event, ...args) => {
        try {
            return await handler(event, ...args);
        } catch (err) {
            console.error(`[IPC ERROR] ${channel}:`, err);
            throw err;
        }
    });
}

// ========== ENREGISTREMENT DES HANDLERS ==========

// Handler simple pour exposer la version de l'app (lue depuis package.json)
safeHandle('getAppVersion', async () => app.getVersion());

// Indique si l'app tourne en dev (npm start) ou en prod (installeur)
safeHandle('getIsDev', async () => !app.isPackaged);

const { verifierTraitementsAutomatiques } = require('./handlers/traitements')(ctx, safeHandle);
require('./handlers/auth')(ctx, safeHandle);
require('./handlers/salaries')(ctx, safeHandle);
require('./handlers/soldes')(ctx, safeHandle);
require('./handlers/absences')(ctx, safeHandle);
require('./handlers/heures-sup')(ctx, safeHandle);
require('./handlers/notifications')(ctx, safeHandle);
require('./handlers/jours-feries')(ctx, safeHandle);
require('./handlers/rtt')(ctx, safeHandle);
require('./handlers/calcul')(ctx, safeHandle);
require('./handlers/pdf')(ctx, safeHandle);
require('./handlers/config-app')(ctx, safeHandle);
require('./handlers/navigation')(ctx, safeHandle);
require('./handlers/db-admin')(ctx, safeHandle);
require('./handlers/credentials')(ctx, safeHandle);
require('./handlers/ics')(ctx, safeHandle);

// ========== BASE DE DONNÉES TURSO ==========

async function connectDatabase(tursoConfig) {
    const clientOpts = { url: tursoConfig.url };
    if (tursoConfig.authToken) clientOpts.authToken = tursoConfig.authToken;
    // Lectures retentées automatiquement sur erreur réseau (cf. utils-db.js)
    ctx.db = clientAvecRetry(createClient(clientOpts));
    console.log('Connecté :', tursoConfig.url);
    await runMigrations();
}

// ========== SYSTEME DE MIGRATIONS ==========

// Chaque entrée = une migration async. L'index+1 = le numéro de version cible.
const MIGRATIONS = [
    // v1 : schéma initial complet — reproduit exactement la DB de production
    async function v1(db) {
        // Tables de base
        await db.execute(`CREATE TABLE IF NOT EXISTS salaries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nom TEXT NOT NULL,
            prenom TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            mot_de_passe TEXT,
            role TEXT DEFAULT 'utilisateur',
            date_embauche DATE,
            type_contrat TEXT,
            cp_mensuel REAL DEFAULT 2.08333,
            a_droit_rtt INTEGER DEFAULT 0,
            a_droit_recup INTEGER DEFAULT 0,
            actif INTEGER DEFAULT 1,
            premiere_connexion INTEGER DEFAULT 1,
            date_creation DATETIME DEFAULT CURRENT_TIMESTAMP,
            en_arret_maladie INTEGER DEFAULT 0,
            date_arret_maladie TEXT
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS soldes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            salarie_id INTEGER REFERENCES salaries(id),
            annee INTEGER NOT NULL,
            cp_n REAL DEFAULT 0,
            cp_n1 REAL DEFAULT 0,
            rtt REAL DEFAULT 0,
            recup_heures REAL DEFAULT 0,
            derniere_maj DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS absences (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            salarie_id INTEGER REFERENCES salaries(id),
            type TEXT NOT NULL,
            date_debut DATE NOT NULL,
            date_fin DATE NOT NULL,
            duree_jours REAL,
            duree_heures REAL,
            statut TEXT DEFAULT 'valide',
            commentaire TEXT,
            date_creation DATETIME DEFAULT CURRENT_TIMESTAMP,
            debut_periode TEXT DEFAULT 'journee-complete',
            fin_periode TEXT DEFAULT 'journee-complete'
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS jours_feries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date DATE NOT NULL,
            libelle TEXT NOT NULL,
            annee INTEGER
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS config_traitements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL,
            jour INTEGER,
            mois INTEGER,
            actif INTEGER DEFAULT 1,
            derniere_maj TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);

        // Données initiales config_traitements (si table vide)
        await db.execute(`INSERT OR IGNORE INTO config_traitements (id, type, jour, mois, actif) VALUES (1, 'CP_ANNUEL', 1, 6, 1)`);
        await db.execute(`INSERT OR IGNORE INTO config_traitements (id, type, jour, mois, actif) VALUES (2, 'RTT_ANNUEL', 1, 6, 1)`);

        await db.execute(`CREATE TABLE IF NOT EXISTS historique_traitements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT,
            date_execution TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            annee INTEGER,
            nb_salaries_traites INTEGER DEFAULT 0,
            details TEXT,
            statut TEXT DEFAULT 'success',
            message_erreur TEXT
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT,
            titre TEXT,
            message TEXT,
            details TEXT,
            statut TEXT DEFAULT 'success',
            date_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            lue INTEGER DEFAULT 0,
            user_id INTEGER
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS db_version (version INTEGER NOT NULL)`);

        await db.execute(`CREATE TABLE IF NOT EXISTS rtt_annuels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            annee_debut INTEGER NOT NULL UNIQUE,
            date_debut DATE NOT NULL DEFAULT '',
            date_fin DATE NOT NULL DEFAULT '',
            nb_jours_periode INTEGER,
            nb_jours_we INTEGER,
            nb_jours_feries_hors_we INTEGER,
            nb_jours_travailles INTEGER,
            nb_cp_a_deduire INTEGER DEFAULT 25,
            nb_rtt INTEGER,
            annee INTEGER
        )`);

        await db.execute(`CREATE TABLE IF NOT EXISTS heures_supplementaires (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            salarie_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            heures REAL NOT NULL,
            commentaire TEXT,
            date_creation TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (salarie_id) REFERENCES salaries(id)
        )`);

        // Colonnes potentiellement manquantes — ignorer les erreurs si elles existent déjà
        const alterCols = [
            "ALTER TABLE absences ADD COLUMN debut_periode TEXT DEFAULT 'journee-complete'",
            "ALTER TABLE absences ADD COLUMN fin_periode TEXT DEFAULT 'journee-complete'",
            "ALTER TABLE rtt_annuels ADD COLUMN nb_jours_periode INTEGER",
            "ALTER TABLE rtt_annuels ADD COLUMN nb_jours_we INTEGER",
            "ALTER TABLE rtt_annuels ADD COLUMN nb_jours_feries_hors_we INTEGER",
            "ALTER TABLE rtt_annuels ADD COLUMN nb_rtt INTEGER",
        ];
        for (const sql of alterCols) {
            try { await db.execute(sql); } catch (e) { /* colonne existe déjà */ }
        }

        await db.execute('CREATE INDEX IF NOT EXISTS idx_absences_salarie ON absences(salarie_id)');
        await db.execute('CREATE INDEX IF NOT EXISTS idx_soldes_salarie_annee ON soldes(salarie_id, annee)');
    },

    // v2 : taux CP globaux + arrêt maladie par salarié + historique taux
    async function v2(db) {
        await db.execute(`CREATE TABLE IF NOT EXISTS config_app (
            cle TEXT PRIMARY KEY,
            valeur TEXT NOT NULL
        )`);

        await db.execute(`INSERT OR IGNORE INTO config_app (cle, valeur) VALUES ('taux_cp_normal', '2.08333')`);
        await db.execute(`INSERT OR IGNORE INTO config_app (cle, valeur) VALUES ('taux_cp_arret', '1.66333')`);

        await db.execute(`CREATE TABLE IF NOT EXISTS historique_taux (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            salarie_id INTEGER NOT NULL,
            date_effet TEXT NOT NULL,
            ancien_taux TEXT NOT NULL,
            nouveau_taux TEXT NOT NULL,
            date_creation TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (salarie_id) REFERENCES salaries(id)
        )`);

        const alterCols = [
            "ALTER TABLE salaries ADD COLUMN en_arret_maladie INTEGER DEFAULT 0",
            "ALTER TABLE salaries ADD COLUMN date_arret_maladie TEXT",
        ];
        for (const sql of alterCols) {
            try { await db.execute(sql); } catch (e) { /* colonne existe déjà */ }
        }

        await db.execute('CREATE INDEX IF NOT EXISTS idx_historique_taux_salarie ON historique_taux(salarie_id)');
    },

    // v3 : workflow de validation des congés (en_attente / valide / refuse)
    async function v3(db) {
        const alterCols = [
            "ALTER TABLE absences ADD COLUMN motif_refus TEXT",
            "ALTER TABLE absences ADD COLUMN date_validation TEXT",
            "ALTER TABLE absences ADD COLUMN validee_par INTEGER",
        ];
        for (const sql of alterCols) {
            try { await db.execute(sql); } catch (e) { /* colonne existe déjà */ }
        }

        // Backfill : toute absence existante sans statut clair est considérée validée
        await db.execute(`UPDATE absences SET statut = 'valide' WHERE statut IS NULL OR statut = ''`);

        await db.execute('CREATE INDEX IF NOT EXISTS idx_absences_statut ON absences(statut)');
    },

    // v4 : recrée la table absences pour élargir la contrainte CHECK sur statut
    //      (la DB initiale avait CHECK (statut IN ('valide', 'supprime')) qui bloque en_attente/refuse)
    async function v4(db) {
        await db.execute(`CREATE TABLE IF NOT EXISTS absences_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            salarie_id INTEGER REFERENCES salaries(id),
            type TEXT NOT NULL,
            date_debut DATE NOT NULL,
            date_fin DATE NOT NULL,
            duree_jours REAL,
            duree_heures REAL,
            statut TEXT DEFAULT 'valide' CHECK (statut IN ('valide', 'en_attente', 'refuse', 'supprime')),
            commentaire TEXT,
            date_creation DATETIME DEFAULT CURRENT_TIMESTAMP,
            debut_periode TEXT DEFAULT 'journee-complete',
            fin_periode TEXT DEFAULT 'journee-complete',
            motif_refus TEXT,
            date_validation TEXT,
            validee_par INTEGER
        )`);

        await db.execute(`INSERT INTO absences_new
            (id, salarie_id, type, date_debut, date_fin, duree_jours, duree_heures, statut, commentaire, date_creation, debut_periode, fin_periode, motif_refus, date_validation, validee_par)
            SELECT id, salarie_id, type, date_debut, date_fin, duree_jours, duree_heures, statut, commentaire, date_creation, debut_periode, fin_periode, motif_refus, date_validation, validee_par
            FROM absences`);

        await db.execute('DROP TABLE absences');
        await db.execute('ALTER TABLE absences_new RENAME TO absences');

        await db.execute('CREATE INDEX IF NOT EXISTS idx_absences_salarie ON absences(salarie_id)');
        await db.execute('CREATE INDEX IF NOT EXISTS idx_absences_statut ON absences(statut)');
    },

    // v5 : suppression de la table historique_modifs (jamais utilisée, pas de handler IPC)
    async function v5(db) {
        try { await db.execute('DROP TABLE IF EXISTS historique_modifs'); } catch (e) { /* ignorer */ }
    },

    // v6 : trace de la répartition CP_N1 / CP_N pour chaque absence (suppression correcte)
    async function v6(db) {
        const alterCols = [
            "ALTER TABLE absences ADD COLUMN debite_cp_n1 REAL DEFAULT 0",
            "ALTER TABLE absences ADD COLUMN debite_cp_n REAL DEFAULT 0",
        ];
        for (const sql of alterCols) {
            try { await db.execute(sql); } catch (e) { /* colonne existe déjà */ }
        }
    },

    // v7 : source de chaque saisie d'heures sup/récup ('manuel' ou 'import_excel')
    async function v7(db) {
        try {
            await db.execute("ALTER TABLE heures_supplementaires ADD COLUMN source TEXT DEFAULT 'manuel'");
        } catch (e) { /* colonne existe déjà */ }
    },

    // v8 : workflow de validation pour les retraits d'heures de récup
    //      (les crédits restent immédiats, seuls les retraits passent en en_attente)
    async function v8(db) {
        const alterCols = [
            "ALTER TABLE heures_supplementaires ADD COLUMN statut TEXT DEFAULT 'valide'",
            "ALTER TABLE heures_supplementaires ADD COLUMN date_validation TEXT",
            "ALTER TABLE heures_supplementaires ADD COLUMN validee_par INTEGER",
        ];
        for (const sql of alterCols) {
            try { await db.execute(sql); } catch (e) { /* colonne existe déjà */ }
        }
        // Backfill : toutes les saisies pré-existantes sont considérées validées
        await db.execute(`UPDATE heures_supplementaires SET statut = 'valide' WHERE statut IS NULL OR statut = ''`);
        await db.execute('CREATE INDEX IF NOT EXISTS idx_heures_sup_statut ON heures_supplementaires(statut)');
    },

    // v9 : opt-in synchronisation calendrier Outlook (.ics)
    //      par salarié (default 0 = désactivé) + option globale admin (default 1)
    async function v9(db) {
        try {
            await db.execute("ALTER TABLE salaries ADD COLUMN sync_calendar_outlook INTEGER DEFAULT 0");
        } catch (e) { /* colonne existe déjà */ }
        await db.execute({
            sql: "INSERT OR IGNORE INTO config_app (cle, valeur) VALUES ('sync_outlook_admin', '1')",
            args: []
        });
    },

    // v10 : index présents en prod LCE (ajoutés hors code, avant/pendant la migration Turso)
    //       mais jamais créés par une migration → une base neuve ne les aurait pas.
    //       IF NOT EXISTS : no-op chez LCE, création sur une base neuve.
    //       + idx_absences_date_fin : getAllAbsences(annee) filtre par période (calendrier
    //       global rappelé à chaque polling) — le coût ne dépend plus de l'ancienneté de l'historique.
    async function v10(db) {
        await db.execute('CREATE INDEX IF NOT EXISTS idx_historique_type_annee ON historique_traitements(type, annee)');
        await db.execute('CREATE INDEX IF NOT EXISTS idx_notifications_lue ON notifications(lue)');
        await db.execute('CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id)');
        await db.execute('CREATE INDEX IF NOT EXISTS idx_absences_date_fin ON absences(date_fin)');
    },
];

async function runMigrations() {
    const db = ctx.db;

    await db.execute('CREATE TABLE IF NOT EXISTS db_version (version INTEGER NOT NULL)');
    const result = await db.execute('SELECT version FROM db_version');
    let currentVersion = (result.rows.length > 0 && result.rows[0].version) ? result.rows[0].version : 0;

    if (currentVersion >= MIGRATIONS.length) {
        console.log(`DB version ${currentVersion} — à jour`);
        return;
    }

    console.log(`DB version ${currentVersion} — ${MIGRATIONS.length - currentVersion} migration(s) à appliquer`);

    for (let v = currentVersion; v < MIGRATIONS.length; v++) {
        console.log(`Application migration v${v + 1}...`);
        await MIGRATIONS[v](db);
    }

    const sql = currentVersion === 0
        ? 'INSERT INTO db_version VALUES (?)'
        : 'UPDATE db_version SET version = ?';
    await db.execute({ sql, args: [MIGRATIONS.length] });
    console.log(`DB migrée vers version ${MIGRATIONS.length}`);
}

// ========== FENÊTRE ==========

function createWindow() {
    ctx.mainWindow = new BrowserWindow({
        title: 'Gestionnaire de congés EXCELLIUM',
        fullscreen: false,
        minWidth: 900,
        minHeight: 600,
        icon: path.join(__dirname, 'assets/app.ico'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false  // Permet require() de packages npm dans le preload (utilisé par @sentry/electron/renderer).
                            // contextIsolation+nodeIntegration:false maintiennent l'isolation côté renderer.
        }
    });

    ctx.mainWindow.loadFile(path.join(__dirname, 'pages', 'login.html'));
    ctx.mainWindow.maximize();
}

// ========== DÉMARRAGE ==========

app.whenReady().then(async () => {
    const tursoConfig = await getTursoConfig();
    if (!tursoConfig) {
        app.quit();
        return;
    }

    try {
        await connectDatabase(tursoConfig);
    } catch (err) {
        console.error('Erreur connexion base de données :', err);
        dialog.showErrorBox(
            'Connexion à la base impossible',
            'Impossible de se connecter à la base de données.\n\n' +
            'Vérifiez votre connexion internet, puis relancez l\'application.\n\n' +
            'Détail technique : ' + (err && err.message ? err.message : String(err))
        );
        app.quit();
        return;
    }

    createWindow();

    // Vérification des traitements : au démarrage, puis périodiquement. Le tick périodique
    // couvre les postes laissés allumés en permanence, qui franchiraient sinon le 1er du
    // mois sans jamais repasser par le démarrage. La fonction est idempotente (verrou en
    // base), l'appeler souvent ne coûte que quelques SELECT.
    const INTERVALLE_VERIF_TRAITEMENTS = 6 * 60 * 60 * 1000; // 6 h

    async function lancerVerificationTraitements() {
        try {
            await verifierTraitementsAutomatiques();
        } catch (err) {
            console.error('Erreur vérification traitements auto :', err);
        }
    }

    setTimeout(lancerVerificationTraitements, 2000);
    setInterval(lancerVerificationTraitements, INTERVALLE_VERIF_TRAITEMENTS);

    // Purge des notifications lues de plus de 6 mois (la table n'était jamais vidée).
    // Lancée à chaque démarrage, sur chaque poste : idempotente et quasi gratuite.
    // L'audit des traitements reste dans historique_traitements, non concerné.
    setTimeout(async () => {
        try {
            const r = await ctx.db.execute("DELETE FROM notifications WHERE lue = 1 AND date_creation < datetime('now', '-6 months')");
            if (Number(r.rowsAffected) > 0) console.log(`[DB] ${r.rowsAffected} notification(s) lue(s) de plus de 6 mois purgée(s)`);
        } catch (err) {
            console.error('Erreur purge notifications :', err);
        }
    }, 5000);

    // Réveil de la connexion Turso : après une sortie de veille ou un retour sur la fenêtre,
    // la connexion réseau peut être morte. Un petit SELECT 1 (retenté automatiquement par
    // clientAvecRetry) la rétablit AVANT que l'utilisateur clique sur une action.
    // Throttle 60 s pour ne pas pinger à chaque alt-tab.
    let dernierReveil = 0;
    async function reveillerConnexion(origine) {
        if (Date.now() - dernierReveil < 60 * 1000) return;
        dernierReveil = Date.now();
        try {
            await ctx.db.execute('SELECT 1');
        } catch (err) {
            console.warn(`[DB] Réveil connexion (${origine}) échoué :`, err.message);
        }
    }
    powerMonitor.on('resume', () => { dernierReveil = 0; reveillerConnexion('sortie de veille'); });
    powerMonitor.on('unlock-screen', () => reveillerConnexion('déverrouillage'));
    app.on('browser-window-focus', () => reveillerConnexion('focus fenêtre'));

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
}).catch((err) => {
    console.error('Erreur fatale au démarrage :', err);
    dialog.showErrorBox(
        'Erreur au démarrage',
        'Une erreur inattendue est survenue au lancement.\n\n' +
        'Détail technique : ' + (err && err.message ? err.message : String(err))
    );
    app.quit();
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});
