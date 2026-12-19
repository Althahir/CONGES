// ========== UTILITAIRES DB — robustesse réseau Turso ==========
//
// Contexte (déc. 2026) : l'admin LCE voyait parfois « Erreur » en cliquant sur Valider,
// puis ça passait en recliquant. Cause probable : la connexion vers Turso est morte
// (sortie de veille, changement de Wi-Fi, box qui coupe une connexion inactive) et la
// 1re requête échoue avant d'en rouvrir une neuve.
//
// Règle de sécurité : on ne retente AUTOMATIQUEMENT que les LECTURES (aucun effet de bord).
// Une écriture qui échoue côté réseau a peut-être été appliquée côté serveur (réponse perdue) :
// la rejouer à l'aveugle pourrait doubler un INSERT. Les écritures qui doivent être retentées
// le font explicitement via avecRetry() dans un handler conçu pour être idempotent
// (ex. validerAbsence : transaction + relecture du statut avant de rejouer).

const CODES_RESEAU = new Set([
    'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ETIMEDOUT', 'EPIPE',
    'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH',
    'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_CLOSED',
    'HRANA_WEBSOCKET_ERROR', 'HRANA_CLOSED_ERROR', 'STREAM_EXPIRED', 'SERVER_ERROR'
]);

const MOTIFS_RESEAU = /fetch failed|socket hang up|other side closed|network|terminated|websocket|stream.*(expired|closed)|HTTP status 5\d\d/i;

/** true si l'erreur (ou une de ses causes) ressemble à un incident réseau transitoire. */
function estErreurReseau(err) {
    let e = err;
    for (let i = 0; e && i < 5; i++) {
        if (e.code && CODES_RESEAU.has(e.code)) return true;
        if (e.message && MOTIFS_RESEAU.test(e.message)) return true;
        e = e.cause;
    }
    return false;
}

const pause = ms => new Promise(r => setTimeout(r, ms));

/**
 * Exécute fn() et la rejoue sur erreur réseau (3 tentatives, pauses 500 ms puis 1 s).
 * fn DOIT être sûre à rejouer. Après épuisement, lève une erreur au message lisible
 * (préfixe [RESEAU]) pour que le renderer affiche un texte clair plutôt que « Erreur ».
 */
async function avecRetry(fn, { tentatives = 3, label = 'db' } = {}) {
    const pauses = [500, 1000, 2000];
    for (let i = 1; ; i++) {
        try {
            return await fn(i);
        } catch (err) {
            if (!estErreurReseau(err)) throw err;
            if (i >= tentatives) {
                console.error(`[DB RETRY] ${label} : échec réseau après ${i} tentatives`, err);
                const e = new Error('[RESEAU] Connexion à la base impossible. Vérifiez votre connexion internet et réessayez.');
                e.cause = err;
                throw e;
            }
            console.warn(`[DB RETRY] ${label} : erreur réseau (tentative ${i}/${tentatives}), nouvel essai…`, err.message);
            await pause(pauses[i - 1] || 2000);
        }
    }
}

function estLecture(stmt) {
    const sql = typeof stmt === 'string' ? stmt : (stmt && stmt.sql) || '';
    return /^\s*(SELECT|PRAGMA|EXPLAIN)\b/i.test(sql);
}

/**
 * Enveloppe un client @libsql/client : execute() est retentée automatiquement pour les
 * lectures. Tout le reste (écritures, batch, transaction, close…) est transmis tel quel.
 */
function clientAvecRetry(client) {
    return new Proxy(client, {
        get(target, prop) {
            if (prop === 'execute') {
                return (stmt, ...rest) => estLecture(stmt)
                    ? avecRetry(() => target.execute(stmt, ...rest), { label: 'lecture' })
                    : target.execute(stmt, ...rest);
            }
            // receiver = target (et non le proxy) : les getters de classe à champs privés restent valides
            const val = Reflect.get(target, prop, target);
            return typeof val === 'function' ? val.bind(target) : val;
        }
    });
}

module.exports = { estErreurReseau, avecRetry, clientAvecRetry };
