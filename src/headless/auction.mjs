const POLL_MS = 15_000;
const REPLY_MS = 10_000;
const MIN_BID = 2;
const OUTCOMES = {
    leilaoSuperado: 'Lance coberto.',
    leilaoCancelado: 'Lote cancelado.',
    leilaoInvalidado: 'Lance invalidado.',
    leilaoGanho: 'Lote ganho.',
};

function integer(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function currentMinimum(lot) {
    const quote = integer(lot.minimo);
    if (quote >= MIN_BID) return quote;
    const bid = integer(lot.lanceAtual);
    if (bid === null || bid === Number.MAX_SAFE_INTEGER) return null;
    return Math.max(MIN_BID, bid + 1);
}

export function createAuctionMonitor({ send, account, now = Date.now, log }) {
    let lots = [];
    let owner = '';
    let plan = null;
    let pending = null;
    let request = null;
    let timer = null;
    let note = '';

    const syncOwner = () => {
        const nick = account()?.nick || '';
        if (nick && owner && nick !== owner) {
            stop();
            lots = [];
            pending = null;
        }
        if (nick) owner = nick;
        return nick;
    };

    function stop(message = '') {
        if (plan && !message) note = 'Lances automáticos desligados após desconexão ou pausa.';
        clearInterval(timer);
        timer = null;
        request = null;
        plan = null;
        if (message) {
            note = message;
            log('info', message);
        }
    }

    const tick = () => {
        if (!syncOwner() || !plan) return;
        if (pending && now() < pending.until) return;
        if (pending) {
            pending = null;
            stop('Leilão: lance sem confirmação. Confira Meus lances antes de reativar.');
            return;
        }
        if (now() >= plan.endsAt) {
            stop('Leilão: prazo do lote encerrado.');
            return;
        }
        if (send({ t: 'leilao.lote', id: plan.id })) {
            request = { until: now() + REPLY_MS };
        }
    };

    const list = ({ search = '', mine = false, page = 0 } = {}) => {
        if (!syncOwner()) return false;
        return send({ t: 'leilao.listar', pagina: integer(page) ?? 0,
            ordem: 'termina', busca: String(search ?? '').trim().slice(0, 40), meus: mine === true });
    };

    const arm = ({ id, cap } = {}) => {
        if (!syncOwner() || plan || (pending && now() < pending.until)) return false;
        const lot = lots.find((entry) => entry.id === integer(id));
        const ceiling = integer(cap);
        if (!lot || lot.endsAt <= now() || ceiling === null || ceiling < MIN_BID) return false;
        pending = null;
        plan = { id: lot.id, cap: ceiling, endsAt: lot.endsAt };
        note = 'Aguardando cotação atual do lote.';
        timer = setInterval(tick, POLL_MS);
        timer.unref?.();
        tick();
        return true;
    };

    const onMarket = (message) => {
        if (message.aba !== 'leilao' && message.aba !== 'leilaoLote') return false;
        if (!syncOwner()) return true;
        if (message.aba === 'leilao') {
            lots = (Array.isArray(message.linhas) ? message.linhas : []).flatMap((lot) => {
                const id = integer(lot?.id);
                const endsAt = integer(lot?.fechaEm);
                return id && endsAt && lot?.ficha ? [{
                    id, endsAt,
                    name: String(lot.ficha.nome || lot.ficha.name || `Lote #${id}`),
                    shiny: lot.ficha.shiny === true,
                    minimum: currentMinimum(lot),
                    leading: lot.souLider === true,
                }] : [];
            });
            return true;
        }
        if (!plan || !request || now() >= request.until || pending) return true;
        const lot = message.lote;
        if (integer(lot?.id ?? message.id) !== plan.id) return true;
        request = null;
        const endsAt = integer(lot?.fechaEm);
        if (!endsAt || endsAt <= now() || endsAt !== plan.endsAt) {
            stop('Leilão: lote encerrou ou o prazo mudou.');
            return true;
        }
        const minimum = currentMinimum(lot);
        lots = lots.map((entry) => entry.id === plan.id
            ? { ...entry, minimum, leading: lot.souLider === true }
            : entry);
        if (lot.souLider === true) {
            note = 'Você está liderando este lote.';
            return true;
        }
        const leadershipKnown = lot.souLider === false || integer(lot.lanceAtual) === 0;
        if (!minimum || !leadershipKnown) {
            stop('Leilão: cotação sem mínimo ou posição verificável.');
            return true;
        }
        if (minimum > plan.cap) {
            stop(`Leilão: mínimo de ${minimum} Gemas acima do teto de ${plan.cap}.`);
            return true;
        }
        if (minimum <= (plan.lastConfirmed ?? 0)) return true;
        const balance = integer(account()?.orbs);
        if (balance === null || minimum > balance) {
            note = 'Saldo insuficiente para o lance mínimo atual.';
            return true;
        }
        if (send({ t: 'leilao.lance', id: plan.id, valor: minimum })) {
            pending = { id: plan.id, value: minimum, until: now() + REPLY_MS };
            note = `Lance de ${minimum} Gemas enviado. Aguardando confirmação.`;
        }
        return true;
    };

    const onEvent = (kind, event) => {
        const result = Object.hasOwn(OUTCOMES, kind) ? OUTCOMES[kind] : null;
        if (!result && !(pending && (kind === 'leilaoLance' || kind === 'erro'))) return;
        if (!syncOwner()) return;
        if (kind === 'leilaoLance' && pending && integer(event.id) === pending.id && integer(event.valor) === pending.value) {
            if (plan?.id === pending.id) plan.lastConfirmed = pending.value;
            pending = null;
            note = 'Lance confirmado pelo jogo.';
            log('info', note);
            return;
        }
        if (kind === 'erro' && pending && String(event.msg || event.chave || '').startsWith('leilao.')) {
            pending = null;
            stop(`Leilão: o jogo recusou o lance (${event.msg || event.chave}).`);
            return;
        }
        if (!result) return;
        log('info', `Leilão: ${result} ${String(event.nome || '')}`.trim());
        if (plan && integer(event.loteId ?? event.id) === plan.id) {
            if (kind === 'leilaoSuperado') note = 'Lance coberto. Aguardando nova cotação.';
            else stop(`Leilão: ${result}`);
        }
    };

    return { list, arm, stop, tick, onMarket, onEvent,
        snapshot: () => ({ lots, plan, note, pending: Boolean(pending && now() < pending.until) }) };
}
