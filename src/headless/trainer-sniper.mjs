// Motor puro para Treinador Automático (Exp. Share 70050 e Casas) e Sniper do Mercado da Comunidade (Gold/Gemas).
import { taxaOrbDaVenda, findBestBikeUpgrade, CASA_XP_SHARE } from './pvp-meta.mjs';
import { notaOf } from './economy-advisor.mjs';

export const XP_SHARE_HELD_ID = 70050;
export const XP_SHARE_HELD_COOLDOWN_MS = 60_000;
export const HOUSE_SWAP_COOLDOWN_MS = 5_000;
export const TAXA_GOLD_MERCADO = 0.15;
export const MAX_CASAS_ATIVAS = 5;
const SIX_HOURS_MS = 6 * 3600_000;

/**
 * Calcula a taxa efetiva de venda no mercado: progressiva em Orbs para Pokemon (13% / 10% / 7.5%),
 * 15% em Orbs para itens e 15% em gold.
 * @param {number} price Preco unitario/total da venda.
 * @param {'gold'|'orb'} [moeda='gold'] Moeda do anuncio.
 * @param {'pokemon'|'item'} [tipo='pokemon'] Tipo do anuncio.
 * @returns {number} Aliquota decimal (ex.: 0.15, 0.13, 0.10, 0.075).
 */
export function getMarketFeeRate(price, moeda = 'gold', tipo = 'pokemon') {
    const p = Number(price) || 0;
    if (moeda === 'orb' && p > 0) {
        if (typeof taxaOrbDaVenda === 'function') {
            const feeOrbs = Number(taxaOrbDaVenda(p, tipo));
            if (Number.isFinite(feeOrbs) && feeOrbs >= 0) {
                return feeOrbs / p;
            }
        }
        if (tipo === 'pokemon') {
            if (p <= 500) return 0.13;
            if (p <= 5000) return 0.10;
            return 0.075;
        }
        return 0.15;
    }
    return TAXA_GOLD_MERCADO;
}

/**
 * Resolve o local atual de um Pokémon no formato oficial do PokeIdle.
 * @param {object|null} pk Objeto do Pokémon em state.pokemons.
 * @param {object|null} [state] Estado do jogador contendo automation.pokemonTravado.
 * @returns {'equipe'|'colecao'|'depot'} Localização do Pokémon.
 */
export function getPokemonLocation(pk, state = null) {
    if (!pk || typeof pk !== 'object') return 'depot';
    if (pk.slot != null) return 'equipe';
    const travados = Array.isArray(state?.automation?.pokemonTravado)
        ? state.automation.pokemonTravado.map(Number)
        : [];
    if (travados.includes(Number(pk.id))) return 'colecao';
    return 'depot';
}

/**
 * Lista as casas ativas e disponíveis para treino (não anunciadas e em uso).
 * @param {object|null} state Estado atual do jogador.
 * @returns {Array<object>} Casas em uso.
 */
export function getActiveHouses(state = null) {
    const list = state?.casa?.lista;
    if (!Array.isArray(list)) return [];
    return list.filter((c) => c && !c.anunciada && c.emUso !== false);
}

function getHouseSlots(casa, state) {
    if (Array.isArray(casa?.postos)) return casa.postos;
    if (state?.xpShare && state.xpShare.casaId === casa?.id && Array.isArray(state.xpShare.slots)) {
        return state.xpShare.slots.map((s) => s?.id ?? null);
    }
    const cap = Math.max(0, Number(casa?.slots ?? casa?.postosQtd ?? 0) || 0);
    return Array.from({ length: cap }, () => null);
}

/**
 * Avalia o plano de treino automático para Exp. Share (70050) e Casas de XP.
 * Sempre retorna resumo completo para a HUD; só gera ações quando config.trainerEnabled === true.
 * @param {object} params Contexto contendo state, config, tracker, nowMs e catalog.
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, summary: object }}
 */
export function evaluateTrainerPlan({
    state = null,
    config = {},
    tracker = {},
    nowMs = Date.now(),
    catalog = {},
} = {}) {
    tracker.houseSlotAt ??= {};

    const actions = [];
    const logs = [];
    const pokemons = Array.isArray(state?.pokemons) ? state.pokemons : [];
    const byId = new Map();
    for (const pk of pokemons) {
        if (pk && pk.id != null) byId.set(String(pk.id), pk);
    }

    const expShareBag = Math.max(
        0,
        Number(state?.items?.[XP_SHARE_HELD_ID] ?? state?.items?.[String(XP_SHARE_HELD_ID)] ?? 0) || 0
    );
    const equippedExpShare = pokemons.filter((p) => Number(p?.heldItemId) === XP_SHARE_HELD_ID);
    const houses = getActiveHouses(state);

    const houseSlots = [];
    const inHouseIds = new Set();
    const houseByPokemonId = new Map();
    for (const casa of houses) {
        const postos = getHouseSlots(casa, state);
        for (let slotIdx = 0; slotIdx < postos.length; slotIdx++) {
            const rawOccupant = postos[slotIdx];
            const occupantId = rawOccupant != null && typeof rawOccupant === 'object' ? rawOccupant.id : rawOccupant;
            const occupantStr = occupantId != null ? String(occupantId) : null;
            if (occupantStr) {
                inHouseIds.add(occupantStr);
                houseByPokemonId.set(occupantStr, { casaId: casa.id, slot: slotIdx });
            }
            houseSlots.push({
                casaId: casa.id,
                rarity: casa.rar || 'comum',
                slot: slotIdx,
                occupantId: occupantId ?? null,
            });
        }
    }

    const rawQueue = Array.isArray(config?.trainerQueue) ? config.trainerQueue : [];
    const mode = config?.trainerMode === 'sequential' ? 'sequential' : 'step';
    const stepLevels = Math.max(5, Math.min(1000, Math.floor(Number(config?.trainerStepLevels || 50) || 50)));
    const activeIdStr = state?.activeId != null ? String(state.activeId) : null;

    const queueItems = [];
    for (let idx = 0; idx < rawQueue.length; idx++) {
        const raw = rawQueue[idx];
        if (!raw || raw.pokemonId == null) continue;
        const idStr = String(raw.pokemonId);
        const pk = byId.get(idStr) || null;
        const speciesId = pk?.speciesId ?? raw.speciesId ?? null;
        const resolvedName = pk?.apelido || pk?.nome || pk?.name || raw.name || (speciesId != null ? catalog?.pokemonNames?.[speciesId] : '') || `#${idStr}`;
        const level = pk ? Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1) : null;
        const targetLevel = Math.max(2, Math.min(10000, Math.floor(Number(raw.targetLevel || 200) || 200)));
        const hasExpShare = pk ? Number(pk.heldItemId) === XP_SHARE_HELD_ID : false;
        const inHouse = Boolean(pk && inHouseIds.has(idStr));
        const isActive = Boolean(pk && activeIdStr === idStr);
        const done = pk ? level >= targetLevel : false;
        const location = pk ? getPokemonLocation(pk, state) : 'missing';

        queueItems.push({
            order: idx,
            pokemonId: pk ? pk.id : raw.pokemonId,
            idStr,
            name: resolvedName,
            speciesId,
            shiny: Boolean(pk?.shiny),
            level,
            targetLevel,
            location,
            hasExpShare,
            inHouse,
            houseSlot: houseByPokemonId.get(idStr) || null,
            isActive,
            done,
            missing: !pk,
            eligible: Boolean(pk && !isActive && !done),
            stepGoal: targetLevel,
        });
    }

    const queueById = new Map(queueItems.map((q) => [q.idStr, q]));
    const pendingEligible = queueItems.filter((q) => q.eligible);

    let currentStepCeiling = null;
    if (mode === 'step' && pendingEligible.length > 0) {
        const minLvl = Math.min(...pendingEligible.map((q) => q.level));
        currentStepCeiling = (Math.floor(minLvl / stepLevels) + 1) * stepLevels;
        for (const q of pendingEligible) {
            q.stepGoal = Math.min(q.targetLevel, currentStepCeiling);
        }
    }

    const prioritizedPending = [...pendingEligible].sort((a, b) => {
        if (mode === 'step') {
            const aBehind = a.level < a.stepGoal ? 0 : 1;
            const bBehind = b.level < b.stepGoal ? 0 : 1;
            if (aBehind !== bBehind) return aBehind - bBehind;
        }
        return a.order - b.order;
    });

    const assignFreeHouseIds = new Set();
    if (config?.trainerEnabled === true && state) {
        // 1) Alocacao nas Casas (somente Equipe e Colecao, sem Exp. Share Held)
        if (config?.trainerUseHouses !== false && houseSlots.length > 0) {
            const houseEligible = () =>
                prioritizedPending.filter(
                    (q) => q.location !== 'depot' && !q.hasExpShare && !q.inHouse && !assignFreeHouseIds.has(q.idStr)
                );

            for (const slotInfo of houseSlots) {
                const slotKey = `${slotInfo.casaId}:${slotInfo.slot}`;
                if (nowMs - (tracker.houseSlotAt[slotKey] || 0) < HOUSE_SWAP_COOLDOWN_MS) continue;

                const occStr = slotInfo.occupantId != null ? String(slotInfo.occupantId) : null;
                if (occStr != null) {
                    const occQueue = queueById.get(occStr);
                    // Nunca remove Pokemon que nao pertence a fila gerenciada
                    if (!occQueue) continue;

                    const behindCandidates = houseEligible().filter((q) => mode !== 'step' || q.level < q.stepGoal);
                    const hitStep = mode === 'step' && occQueue.level >= occQueue.stepGoal && behindCandidates.length > 0;
                    const shouldVacate = occQueue.done || occQueue.isActive || hitStep;
                    if (!shouldVacate) continue;

                    const replacement = behindCandidates[0] || houseEligible()[0] || null;
                    tracker.houseSlotAt[slotKey] = nowMs;
                    actions.push({
                        t: 'xpshare.escolher',
                        casaId: slotInfo.casaId,
                        slot: slotInfo.slot,
                        pokemonId: replacement ? replacement.pokemonId : null,
                    });
                    if (replacement) {
                        assignFreeHouseIds.add(replacement.idStr);
                        logs.push({
                            kind: 'ok',
                            text: `Treinador: Casa #${slotInfo.casaId} trocou ${occQueue.name} (Nv ${occQueue.level}) por ${replacement.name} (Nv ${replacement.level} -> alvo Nv ${replacement.targetLevel}).`,
                        });
                    } else {
                        logs.push({
                            kind: 'ok',
                            text: `Treinador: ${occQueue.name} atingiu Nv ${occQueue.level}, liberando posto na Casa #${slotInfo.casaId}.`,
                        });
                    }
                    occQueue.inHouse = false;
                } else {
                    const candidate = houseEligible()[0] || null;
                    if (!candidate) continue;
                    tracker.houseSlotAt[slotKey] = nowMs;
                    assignFreeHouseIds.add(candidate.idStr);
                    candidate.inHouse = true;
                    actions.push({
                        t: 'xpshare.escolher',
                        casaId: slotInfo.casaId,
                        slot: slotInfo.slot,
                        pokemonId: candidate.pokemonId,
                    });
                    logs.push({
                        kind: 'ok',
                        text: `Treinador: ${candidate.name} entrou na Casa #${slotInfo.casaId} (Nv ${candidate.level} -> alvo Nv ${candidate.targetLevel}).`,
                    });
                }
            }
        }

        // 2) Alocacao de Exp. Share (70050) com cooldown oficial de 60s
        const expShareReady = nowMs - (tracker.lastExpShareAt || 0) >= XP_SHARE_HELD_COOLDOWN_MS;
        if (config?.trainerUseExpShare !== false && expShareReady) {
            const expEligible = prioritizedPending.filter(
                (q) => !q.hasExpShare && !q.inHouse && !assignFreeHouseIds.has(q.idStr)
            );
            const behindExpEligible = expEligible.filter((q) => mode !== 'step' || q.level < q.stepGoal);

            let swappedOrRemoved = false;
            for (const pk of equippedExpShare) {
                const q = queueById.get(String(pk.id));
                if (!q) continue;
                const hitStepWait = mode === 'step' && q.level >= q.stepGoal && expShareBag === 0 && behindExpEligible.length > 0;
                if (q.done || q.isActive || hitStepWait) {
                    tracker.lastExpShareAt = nowMs;
                    actions.push({ t: 'xpshareheld.remover', pokemonId: pk.id });
                    logs.push({
                        kind: 'ok',
                        text: q.done
                            ? `Treinador: ${q.name} atingiu o alvo Nv ${q.targetLevel}, removendo Exp. Share.`
                            : `Treinador: ${q.name} concluiu o degrau Nv ${q.level}, removendo Exp. Share para revezamento.`,
                    });
                    swappedOrRemoved = true;
                    break;
                }
            }

            if (!swappedOrRemoved && expShareBag >= 1 && expEligible.length > 0) {
                const next = behindExpEligible[0] || expEligible[0];
                tracker.lastExpShareAt = nowMs;
                actions.push({ t: 'xpshareheld.equipar', pokemonId: next.pokemonId });
                logs.push({
                    kind: 'ok',
                    text: `Treinador: Exp. Share equipado em ${next.name} (Nv ${next.level} -> alvo Nv ${next.targetLevel}).`,
                });
            }
        }
    }

    const totalHouseSlots = houseSlots.length;
    const occupiedHouseSlots = houseSlots.filter((s) => s.occupantId != null).length;
    const summary = {
        enabled: Boolean(config?.trainerEnabled),
        mode,
        stepLevels,
        currentStepCeiling,
        expShareBag,
        expShareEquipped: equippedExpShare.length,
        expShareTotal: expShareBag + equippedExpShare.length,
        houseCount: houses.length,
        houseSlotsTotal: totalHouseSlots,
        houseSlotsOccupied: occupiedHouseSlots,
        pendingCount: pendingEligible.length,
        doneCount: queueItems.filter((q) => q.done).length,
        queue: queueItems,
    };

    return { actions, logs, summary };
}

/**
 * Verifica no resumo de mercado (aba 'itens') quais regras de sniper tiveram menor preco <= alvo
 * e retorna comandos market.item respeitando cooldown de consulta por par item/moeda.
 * @param {object} params Contexto com resumo, rules, nowMs e tracker.
 * @returns {Array<{ t: 'market.item', itemId: number, moeda: 'gold'|'orb' }>} Comandos de consulta.
 */
export function evaluateSniperSummary({
    resumo = {},
    rules = [],
    nowMs = Date.now(),
    tracker = {},
} = {}) {
    tracker.itemQueryAt ??= {};
    if (!resumo || typeof resumo !== 'object' || !Array.isArray(rules) || rules.length === 0) {
        return [];
    }

    const commands = [];
    const seenPair = new Set();

    for (const rule of rules) {
        if (!rule || rule.enabled === false || rule.kind === 'pokemon') continue;
        const itemId = Number(rule.itemId);
        if (!Number.isInteger(itemId) || itemId <= 0) continue;
        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty || 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(rule.boughtQty || 0) || 0));
        if (maxQty > 0 && boughtQty >= maxQty) continue;

        const moeda = rule.currency === 'orb' ? 'orb' : 'gold';
        const pairKey = `${itemId}:${moeda}`;
        if (seenPair.has(pairKey)) continue;

        const entry = resumo[itemId] || resumo[String(itemId)] || null;
        if (!entry || !entry.anuncios) continue;

        const minPrice = moeda === 'orb' ? entry.minOrb : entry.minGold;
        if (typeof minPrice !== 'number' || minPrice <= 0 || minPrice > Number(rule.maxPrice || 0)) {
            continue;
        }

        if (nowMs - (tracker.itemQueryAt[pairKey] || 0) < 5_000) continue;
        tracker.itemQueryAt[pairKey] = nowMs;
        seenPair.add(pairKey);
        commands.push({ t: 'market.item', itemId, moeda });
    }

    return commands;
}

/**
 * Avalia os anuncios detalhados de um item no Mercado da Comunidade e decide alertas/compras
 * respeitando preco maximo, saldo disponivel acima das reservas, retencao e posse do anuncio.
 * @param {object} params Contexto com itemId, moeda, linhas, rules, state, config, tracker, syncedNowMs.
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, hits: Array<object>, purchases: Array<object>, recheckAtMs: number|null }}
 */
export function evaluateSniperItemListings({
    itemId,
    moeda = 'gold',
    linhas = [],
    rules = [],
    state = null,
    config = {},
    tracker = {},
    syncedNowMs = Date.now(),
} = {}) {
    tracker.alertedListings ??= new Map();
    tracker.attemptedListings ??= new Map();
    tracker.retentionNotified ??= new Map();

    const cleanId = Number(itemId);
    const currency = moeda === 'orb' ? 'orb' : 'gold';
    const currencyLabel = currency === 'orb' ? 'gemas' : 'gold';

    const activeRules = (Array.isArray(rules) ? rules : []).filter((r) => {
        if (!r || r.enabled === false || r.kind === 'pokemon') return false;
        if (Number(r.itemId) !== cleanId) return false;
        if ((r.currency === 'orb' ? 'orb' : 'gold') !== currency) return false;
        const maxQty = Math.max(0, Math.floor(Number(r.maxQty || 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0));
        return maxQty === 0 || boughtQty < maxQty;
    });

    if (activeRules.length === 0 || !Array.isArray(linhas) || linhas.length === 0) {
        return { actions: [], logs: [], hits: [], purchases: [], recheckAtMs: null };
    }

    const sortedListings = [...linhas].sort((a, b) => Number(a?.preco || 0) - Number(b?.preco || 0));
    const reserve = currency === 'orb'
        ? Math.max(0, Math.floor(Number(config?.sniperMinOrbsReserve || 0) || 0))
        : Math.max(0, Math.floor(Number(config?.sniperMinGoldReserve || 0) || 0));
    const rawBalance = currency === 'orb'
        ? Math.floor(Number(state?.orbs ?? 0) || 0)
        : Math.floor(Number(state?.gold ?? 0) || 0);
    let availableBalance = Math.max(0, rawBalance - reserve);

    const actions = [];
    const logs = [];
    const hits = [];
    const purchases = [];
    let recheckAtMs = null;

    // Evita crescimento infinito dos mapas de controle
    if (tracker.alertedListings.size > 200) {
        for (const [k, ts] of tracker.alertedListings) {
            if (syncedNowMs - ts > 600_000) tracker.alertedListings.delete(k);
        }
    }
    if (tracker.attemptedListings.size > 200) {
        for (const [k, ts] of tracker.attemptedListings) {
            if (syncedNowMs - ts > 120_000) tracker.attemptedListings.delete(k);
        }
    }

    const simulatedBought = new Map(activeRules.map((r) => [r.id, Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0))]));

    // Compra em lote (market.comprarLote) quando uma regra com autoBuy precisa de qty > 1
    // e existem multiplos anuncios elegiveis disponiveis para compra imediata.
    const batchSkipIds = new Set();
    for (const rule of activeRules) {
        if (!rule.autoBuy) continue;
        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty ?? rule.qty ?? 0) || 0));
        const curBought = simulatedBought.get(rule.id) || 0;
        const wanted = maxQty > 0 ? Math.max(0, maxQty - curBought) : Infinity;
        if (wanted <= 1) continue;

        const eligibleForRule = [];
        for (const listing of sortedListings) {
            if (!listing || listing.id == null || batchSkipIds.has(listing.id)) continue;
            const price = Number(listing.preco || 0);
            const qtyAvail = Math.max(0, Math.floor(Number(listing.qtd || 0) || 0));
            if (price <= 0 || qtyAvail <= 0) continue;
            if (listing.vendedorId != null && state?.id != null && Number(listing.vendedorId) === Number(state.id)) continue;
            if (price > Number(rule.maxPrice || 0)) continue;
            if (Number(listing.compravelEm || 0) > syncedNowMs) continue;
            if (tracker.pendingListings?.has(String(listing.id))) continue;
            const prevAttempt = tracker.attemptedListings.get(listing.id) || 0;
            if (syncedNowMs - prevAttempt < 30_000) continue;
            eligibleForRule.push({ listing, price, qtyAvail });
        }

        if (eligibleForRule.length <= 1) continue;

        let tempBalance = availableBalance;
        let remNeed = wanted;
        let totalQtd = 0;
        let totalCost = 0;
        let maxPriceSeen = 0;
        const used = [];
        for (const entry of eligibleForRule) {
            if (remNeed <= 0) break;
            const maxAfford = Math.floor(tempBalance / entry.price);
            const take = Math.min(entry.qtyAvail, remNeed, maxAfford);
            if (take < 1) break;
            totalQtd += take;
            totalCost += take * entry.price;
            tempBalance -= take * entry.price;
            remNeed -= take;
            if (entry.price > maxPriceSeen) maxPriceSeen = entry.price;
            used.push({ ...entry, take });
        }

        if (used.length > 1 && totalQtd > 1) {
            availableBalance -= totalCost;
            simulatedBought.set(rule.id, curBought + totalQtd);
            for (const u of used) {
                batchSkipIds.add(u.listing.id);
                tracker.attemptedListings.set(u.listing.id, syncedNowMs);
            }
            const itemLabel = rule.itemName || `Item #${cleanId}`;
            const avgPrice = Math.round(totalCost / totalQtd);
            actions.push({
                t: 'market.comprarLote',
                tipo: 'item',
                itemId: cleanId,
                moeda: currency,
                qtd: totalQtd,
                precoMax: Number(rule.maxPrice || maxPriceSeen),
                totalMax: totalCost,
            });
            const purchase = {
                ts: syncedNowMs,
                ruleId: rule.id,
                listingId: used[0].listing.id,
                itemId: cleanId,
                itemName: itemLabel,
                qty: totalQtd,
                price: avgPrice,
                currency,
                seller: `${used.length} vendedores`,
                bought: false,
                pending: true,
                status: 'pendente',
            };
            purchases.push(purchase);
            hits.push(purchase);
            logs.push({
                kind: 'info',
                text: `Sniper pediu compra em lote: ${itemLabel} x${totalQtd} até ${Number(rule.maxPrice || maxPriceSeen).toLocaleString('pt-BR')} ${currencyLabel} (total ${totalCost.toLocaleString('pt-BR')}).`,
            });
        }
    }

    for (const listing of sortedListings) {
        if (!listing || listing.id == null || batchSkipIds.has(listing.id)) continue;
        const price = Number(listing.preco || 0);
        const qtyAvail = Math.max(0, Math.floor(Number(listing.qtd || 0) || 0));
        if (price <= 0 || qtyAvail <= 0) continue;
        if (listing.vendedorId != null && state?.id != null && Number(listing.vendedorId) === Number(state.id)) {
            continue;
        }

        const rule = activeRules.find((r) => {
            if (price > Number(r.maxPrice || 0)) return false;
            const maxQty = Math.max(0, Math.floor(Number(r.maxQty || 0) || 0));
            const curBought = simulatedBought.get(r.id) || 0;
            return maxQty === 0 || curBought < maxQty;
        });
        if (!rule) continue;

        const itemLabel = rule.itemName || `Item #${cleanId}`;
        const compravelEm = Number(listing.compravelEm || 0);
        if (compravelEm > syncedNowMs) {
            const candidateRecheck = compravelEm + 150;
            if (recheckAtMs == null || candidateRecheck < recheckAtMs) {
                recheckAtMs = candidateRecheck;
            }
            if (tracker.retentionNotified.get(listing.id) !== compravelEm) {
                tracker.retentionNotified.set(listing.id, compravelEm);
                const waitSec = Math.max(1, Math.ceil((compravelEm - syncedNowMs) / 1000));
                logs.push({
                    kind: 'info',
                    text: `Sniper: ${itemLabel} por ${price.toLocaleString('pt-BR')} ${currencyLabel} em retenção (libera em ${waitSec}s).`,
                });
            }
            continue;
        }

        if (!rule.autoBuy) {
            const prevAlertTs = tracker.alertedListings.get(listing.id) || 0;
            if (syncedNowMs - prevAlertTs >= 120_000) {
                tracker.alertedListings.set(listing.id, syncedNowMs);
                const hit = {
                    ts: syncedNowMs,
                    listingId: listing.id,
                    itemId: cleanId,
                    itemName: itemLabel,
                    qty: qtyAvail,
                    price,
                    currency,
                    seller: listing.vendedor || 'Desconhecido',
                    bought: false,
                };
                hits.push(hit);
                logs.push({
                    kind: 'reward',
                    text: `Sniper encontrou: ${itemLabel} x${qtyAvail} por ${price.toLocaleString('pt-BR')} ${currencyLabel} (${hit.seller}).`,
                });
            }
            continue;
        }

        if (tracker.pendingListings?.has(String(listing.id))) continue;
        const prevAttempt = tracker.attemptedListings.get(listing.id) || 0;
        if (syncedNowMs - prevAttempt < 30_000) continue;

        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty || 0) || 0));
        const curBought = simulatedBought.get(rule.id) || 0;
        const remNeed = maxQty > 0 ? Math.max(0, maxQty - curBought) : qtyAvail;
        const maxAfford = Math.floor(availableBalance / price);
        const buyQty = Math.min(qtyAvail, remNeed, maxAfford);

        if (buyQty >= 1) {
            availableBalance -= buyQty * price;
            simulatedBought.set(rule.id, curBought + buyQty);
            tracker.attemptedListings.set(listing.id, syncedNowMs);

            actions.push({
                t: 'market.comprar',
                id: listing.id,
                qtd: buyQty,
                preco: price,
                moeda: currency,
            });
            const purchase = {
                ts: syncedNowMs,
                ruleId: rule.id,
                listingId: listing.id,
                itemId: cleanId,
                itemName: itemLabel,
                qty: buyQty,
                price,
                currency,
                seller: listing.vendedor || 'Desconhecido',
                bought: false,
                pending: true,
                status: 'pendente',
            };
            purchases.push(purchase);
            hits.push(purchase);
            logs.push({
                kind: 'info',
                text: `Sniper pediu a compra: ${itemLabel} x${buyQty} por ${price.toLocaleString('pt-BR')} ${currencyLabel} (${purchase.seller}). Aguardando o resultado.`,
            });
        }
    }

    return { actions, logs, hits, purchases, recheckAtMs };
}

/**
 * Monta o payload oficial `market.listar` para consultar uma regra de snipe de Pokémon.
 * @param {object} rule Regra de Pokémon configurada na HUD.
 * @returns {object} Payload pronto para envio no WebSocket.
 */
export function buildPokemonListingFrame(rule) {
    const speciesId = Math.max(0, Math.floor(Number(rule?.speciesId || 0) || 0));
    const speciesName = typeof rule?.speciesName === 'string' ? rule.speciesName.trim() : '';
    const minLevel = Math.max(1, Math.floor(Number(rule?.minLevel || 1) || 1));
    const maxLevel = Math.max(0, Math.floor(Number(rule?.maxLevel || 0) || 0));
    const maxPrice = Math.max(1, Math.floor(Number(rule?.maxPrice || 1) || 1));
    return {
        t: 'market.listar',
        tipo: 'pokemon',
        moeda: rule?.currency === 'orb' ? 'orb' : 'gold',
        busca: speciesId === 0 && speciesName ? speciesName : '',
        ordem: 'baratos',
        criterios: [],
        elementos: [],
        tiposUnidos: true,
        categoria: '',
        soShiny: Boolean(rule?.onlyShiny),
        soP5: false,
        soMega: false,
        soLendario: false,
        soTmElemental: false,
        soTmAoe: false,
        semOutland: false,
        nivelMin: String(minLevel),
        nivelMax: maxLevel > 0 ? String(maxLevel) : '',
        notaMin: Number(rule?.minNota) > 0 ? String(rule.minNota) : '',
        potenciaMin: Number(rule?.minPower) > 0 ? String(rule.minPower) : '',
        precoMin: '',
        precoMax: String(maxPrice),
        pagina: 0,
        especieId: speciesId,
    };
}

/**
 * Gera comandos `market.listar` deduplicados para as regras ativas de Pokémon no Sniper.
 * @param {object} params Contexto com rules, nowMs, tracker, intervalMs e force.
 * @returns {Array<object>} Comandos `market.listar` (máximo 5 por rodada).
 */
export function buildSniperPokemonQueries({
    rules = [],
    nowMs = Date.now(),
    tracker = {},
    intervalMs = 30_000,
    force = false,
} = {}) {
    tracker.pokeQueryAt ??= {};
    if (!Array.isArray(rules) || rules.length === 0) return [];

    const cooldownMs = Math.max(8_000, Number(intervalMs) || 30_000);
    const commands = [];
    const seen = new Set();

    for (const rule of rules) {
        if (!rule || rule.kind !== 'pokemon' || rule.enabled === false) continue;
        const maxPrice = Number(rule.maxPrice || 0);
        if (!Number.isFinite(maxPrice) || maxPrice <= 0) continue;
        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty || 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(rule.boughtQty || 0) || 0));
        if (maxQty > 0 && boughtQty >= maxQty) continue;

        const currency = rule.currency === 'orb' ? 'orb' : 'gold';
        const speciesId = Math.max(0, Math.floor(Number(rule.speciesId || 0) || 0));
        const speciesNameLow = String(rule.speciesName || '').trim().toLowerCase();
        const minLevel = Math.max(1, Math.floor(Number(rule.minLevel || 1) || 1));
        const maxLevel = Math.max(0, Math.floor(Number(rule.maxLevel || 0) || 0));
        const onlyShiny = rule.onlyShiny ? 1 : 0;
        const frame = buildPokemonListingFrame(rule);
        const key = JSON.stringify([currency, speciesId, speciesNameLow, minLevel, maxLevel, maxPrice, onlyShiny, frame.notaMin, frame.potenciaMin]);
        if (seen.has(key)) continue;

        if (!force && nowMs - (tracker.pokeQueryAt[key] || 0) < cooldownMs) continue;
        tracker.pokeQueryAt[key] = nowMs;
        seen.add(key);
        commands.push(frame);
        if (commands.length >= 5) break;
    }

    return commands;
}

function pokemonMatchesSniperRule(rule, { currency, price, level, speciesId, pokeName, isShiny, nota, power, iv }) {
    const ruleCurrency = rule.currency === 'orb' ? 'orb' : 'gold';
    if (ruleCurrency !== currency) return false;
    if (price > Number(rule.maxPrice || 0)) return false;

    const minLevel = Math.max(1, Math.floor(Number(rule.minLevel || 1) || 1));
    const maxLevel = Math.max(0, Math.floor(Number(rule.maxLevel || 0) || 0));
    if (level < minLevel) return false;
    if (maxLevel > 0 && level > maxLevel) return false;
    if (rule.onlyShiny && !isShiny) return false;
    if (Number(rule.minNota) > 0 && !(nota >= Number(rule.minNota))) return false;
    if (Number(rule.minPower) > 0 && !(power >= Number(rule.minPower))) return false;
    if (Number(rule.minIv) > 0 && !(iv >= Number(rule.minIv))) return false;

    const wantedSpeciesId = Math.max(0, Math.floor(Number(rule.speciesId || 0) || 0));
    const wantedName = String(rule.speciesName || '').trim().toLowerCase();
    if (wantedSpeciesId > 0) {
        if (speciesId > 0) {
            if (speciesId !== wantedSpeciesId) return false;
        } else if (wantedName && !pokeName.toLowerCase().includes(wantedName)) {
            return false;
        } else if (!wantedName) {
            return false;
        }
    } else if (wantedName && !pokeName.toLowerCase().includes(wantedName)) {
        return false;
    }

    return true;
}

/**
 * Avalia anúncios de Pokémon retornados na vitrine (`aba === 'vitrine'`) contra as regras
 * configuradas por nível, espécie opcional, shiny opcional, reservas e retenção.
 * @param {object} params Contexto com linhas, rules, state, config, tracker e syncedNowMs.
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, hits: Array<object>, purchases: Array<object>, recheckAtMs: number|null, recheckRule: object|null, matchedRuleStats: object }}
 */
export function evaluateSniperPokemonListings({
    linhas = [],
    rules = [],
    state = null,
    config = {},
    tracker = {},
    syncedNowMs = Date.now(),
    species = null,
} = {}) {
    tracker.alertedListings ??= new Map();
    tracker.attemptedListings ??= new Map();
    tracker.retentionNotified ??= new Map();

    const activeRules = (Array.isArray(rules) ? rules : []).filter((r) => {
        if (!r || r.kind !== 'pokemon' || r.enabled === false) return false;
        const maxQty = Math.max(0, Math.floor(Number(r.maxQty || 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0));
        return maxQty === 0 || boughtQty < maxQty;
    });

    if (activeRules.length === 0 || !Array.isArray(linhas) || linhas.length === 0) {
        return {
            actions: [],
            logs: [],
            hits: [],
            purchases: [],
            recheckAtMs: null,
            recheckRule: null,
            matchedRuleStats: {},
        };
    }

    const pokeListings = linhas
        .filter((a) => a && a.tipo === 'pokemon' && a.id != null)
        .sort((a, b) => Number(a.preco || 0) - Number(b.preco || 0));

    const goldReserve = Math.max(0, Math.floor(Number(config?.sniperMinGoldReserve || 0) || 0));
    const orbReserve = Math.max(0, Math.floor(Number(config?.sniperMinOrbsReserve || 0) || 0));
    const availableByCurrency = {
        gold: Math.max(0, Math.floor(Number(state?.gold ?? 0) || 0) - goldReserve),
        orb: Math.max(0, Math.floor(Number(state?.orbs ?? 0) || 0) - orbReserve),
    };

    if (tracker.alertedListings.size > 200) {
        for (const [k, ts] of tracker.alertedListings) {
            if (syncedNowMs - ts > 600_000) tracker.alertedListings.delete(k);
        }
    }
    if (tracker.attemptedListings.size > 200) {
        for (const [k, ts] of tracker.attemptedListings) {
            if (syncedNowMs - ts > 120_000) tracker.attemptedListings.delete(k);
        }
    }

    const actions = [];
    const logs = [];
    const hits = [];
    const purchases = [];
    const matchedRuleStats = {};
    let recheckAtMs = null;
    let recheckRule = null;

    const simulatedBought = new Map(activeRules.map((r) => [r.id, Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0))]));
    const needsNota = activeRules.some((rule) => Number(rule.minNota) > 0);

    for (const listing of pokeListings) {
        const price = Number(listing.preco || 0);
        if (!Number.isFinite(price) || price <= 0) continue;
        if (listing.vendedorId != null && state?.id != null && Number(listing.vendedorId) === Number(state.id)) {
            continue;
        }

        const ficha = listing.ficha && typeof listing.ficha === 'object' ? listing.ficha : {};
        const level = Math.max(0, Math.floor(Number(ficha.level ?? ficha.nivel ?? listing.level ?? listing.nivel ?? 0) || 0));
        const speciesId = Math.max(0, Math.floor(Number(ficha.speciesId ?? ficha.pokeId ?? listing.speciesId ?? listing.especieId ?? 0) || 0));
        const pokeName = String(ficha.nome || listing.nome || (speciesId > 0 ? `#${speciesId}` : 'Pokémon'));
        const isShiny = Boolean(ficha.shiny ?? listing.shiny);
        const power = Number(ficha.potencia ?? ficha.power);
        const ivValues = Object.values(ficha.ivs || {});
        const iv = Number(ficha.ivTotal ?? ficha.iv ??
            (ivValues.length === 6 && ivValues.every((value) => Number.isFinite(Number(value)))
                ? ivValues.reduce((sum, value) => sum + Number(value), 0) : NaN));
        const suppliedNota = ficha.nota ?? listing.nota;
        const nota = suppliedNota != null
            ? Number(suppliedNota)
            : needsNota && Number.isFinite(iv)
                ? notaOf({ ...ficha, iv }, species?.byId.get(speciesId), species?.ancestorsOf(speciesId)) ?? NaN
                : NaN;
        const currency = listing.moeda === 'orb' ? 'orb' : 'gold';
        const currencyLabel = currency === 'orb' ? 'gemas' : 'gold';

        let matchedRule = null;
        for (const r of activeRules) {
            if (!pokemonMatchesSniperRule(r, { currency, price, level, speciesId, pokeName, isShiny, nota, power, iv })) continue;
            const prevStat = matchedRuleStats[r.id];
            if (!prevStat || price < prevStat.minPrice) {
                matchedRuleStats[r.id] = { minPrice: price, bestLevel: level };
            }
            const maxQty = Math.max(0, Math.floor(Number(r.maxQty || 0) || 0));
            const curBought = simulatedBought.get(r.id) || 0;
            if (maxQty > 0 && curBought >= maxQty) continue;
            matchedRule = r;
            break;
        }
        if (!matchedRule) continue;

        const shinyTag = isShiny ? '★ ' : '';
        const compravelEm = Number(listing.compravelEm || 0);
        if (compravelEm > syncedNowMs) {
            const candidateRecheck = compravelEm + 150;
            if (recheckAtMs == null || candidateRecheck < recheckAtMs) {
                recheckAtMs = candidateRecheck;
                recheckRule = matchedRule;
            }
            if (tracker.retentionNotified.get(listing.id) !== compravelEm) {
                tracker.retentionNotified.set(listing.id, compravelEm);
                const waitSec = Math.max(1, Math.ceil((compravelEm - syncedNowMs) / 1000));
                logs.push({
                    kind: 'info',
                    text: `Sniper Pokémon: ${shinyTag}${pokeName} Nv ${level} por ${price.toLocaleString('pt-BR')} ${currencyLabel} em retenção (libera em ${waitSec}s).`,
                });
            }
            continue;
        }

        const seller = listing.vendedor || 'Desconhecido';
        if (!matchedRule.autoBuy) {
            const prevAlertTs = tracker.alertedListings.get(listing.id) || 0;
            if (syncedNowMs - prevAlertTs >= 120_000) {
                tracker.alertedListings.set(listing.id, syncedNowMs);
                const hit = {
                    ts: syncedNowMs,
                    kind: 'pokemon',
                    listingId: listing.id,
                    speciesId,
                    itemName: pokeName,
                    level,
                    shiny: isShiny,
                    qty: 1,
                    price,
                    currency,
                    seller,
                    bought: false,
                };
                hits.push(hit);
                logs.push({
                    kind: 'reward',
                    text: `Sniper Pokémon encontrou: ${shinyTag}${pokeName} Nv ${level} por ${price.toLocaleString('pt-BR')} ${currencyLabel} (${seller}).`,
                });
            }
            continue;
        }

        if (tracker.pendingListings?.has(String(listing.id))) continue;
        const prevAttempt = tracker.attemptedListings.get(listing.id) || 0;
        if (syncedNowMs - prevAttempt < 30_000) continue;
        if (availableByCurrency[currency] < price) continue;

        availableByCurrency[currency] -= price;
        const curBought = simulatedBought.get(matchedRule.id) || 0;
        simulatedBought.set(matchedRule.id, curBought + 1);
        tracker.attemptedListings.set(listing.id, syncedNowMs);

        actions.push({
            t: 'market.comprar',
            id: listing.id,
            qtd: 1,
            preco: price,
            moeda: currency,
        });
        const purchase = {
            ts: syncedNowMs,
            kind: 'pokemon',
            ruleId: matchedRule.id,
            listingId: listing.id,
            speciesId,
            itemName: pokeName,
            level,
            shiny: isShiny,
            qty: 1,
            price,
            currency,
            seller,
            bought: false,
            pending: true,
            status: 'pendente',
        };
        purchases.push(purchase);
        hits.push(purchase);
        logs.push({
            kind: 'info',
            text: `Sniper Pokémon pediu a compra: ${shinyTag}${pokeName} Nv ${level} por ${price.toLocaleString('pt-BR')} ${currencyLabel} (${seller}). Aguardando o resultado.`,
        });
    }

    return { actions, logs, hits, purchases, recheckAtMs, recheckRule, matchedRuleStats };
}

/**
 * Avalia os proprios anuncios no mercado e retorna comandos `market.estender` (1 dia)
 * para anuncios com menos de 6 horas restantes quando `autoExtend` estiver ativo.
 * @param {Array<object>} [listings=[]] Anuncios proprios no mercado.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {{ autoExtend?: boolean }} [opts={}] Opcoes de controle.
 * @returns {Array<{ t: 'market.estender', id: number|string, dias: number }>}
 */
export function evaluateOwnListingsExtension(listings = [], nowMs = Date.now(), { autoExtend = false } = {}) {
    if (!autoExtend || !Array.isArray(listings) || listings.length === 0) return [];
    const actions = [];
    for (const listing of listings) {
        if (!listing || listing.id == null) continue;
        if (listing.vendido || listing.encerrado || listing.ativo === false) continue;

        let remainingMs = null;
        const expiresAt = listing.expiraEm ?? listing.terminaEm ?? listing.fimEm ?? listing.vencimento;
        if (expiresAt != null && Number.isFinite(Number(expiresAt))) {
            remainingMs = Number(expiresAt) - Number(nowMs);
        } else if (listing.restaMs != null && Number.isFinite(Number(listing.restaMs))) {
            remainingMs = Number(listing.restaMs);
        } else if (listing.restanteMs != null && Number.isFinite(Number(listing.restanteMs))) {
            remainingMs = Number(listing.restanteMs);
        } else if (listing.horasRestantes != null && Number.isFinite(Number(listing.horasRestantes))) {
            remainingMs = Number(listing.horasRestantes) * 3600_000;
        }

        if (remainingMs != null && remainingMs > 0 && remainingMs < SIX_HOURS_MS) {
            actions.push({ t: 'market.estender', id: listing.id, dias: 1 });
        }
    }
    return actions;
}

function getHouseRankScore(casa) {
    const rar = String(casa?.rar || '').toLowerCase();
    const meta = CASA_XP_SHARE?.[rar];
    if (typeof meta === 'number') return meta;
    if (meta && typeof meta === 'object') {
        return Number(meta.xp ?? meta.bonus ?? meta.slots ?? meta.postos ?? 0) || 0;
    }
    const order = { mitica: 5, lendaria: 4, epica: 3, rara: 2, incomum: 1, comum: 0 };
    return (order[rar] ?? 0) * 100 + Number(casa?.slots ?? casa?.postosQtd ?? casa?.postos?.length ?? 0);
}

/**
 * Avalia melhoria automatica de equipamentos: equipa bicicleta superior (`bicicleta.equipar`)
 * e ativa casas vagas ate o limite de 5 casas (`casa.usar`) quando `autoOptimizeGear` estiver ativo.
 * @param {object|null} state Estado atual do jogador.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {object} [tracker={}] Rastreador de cooldowns.
 * @param {{ autoOptimizeGear?: boolean }} [options={}] Configuracao opcional.
 * @returns {Array<object>} Acoes a enviar.
 */
export function evaluateGearOptimization(state, nowMs = Date.now(), tracker = {}, options = {}) {
    if (!state || typeof state !== 'object') return [];
    const autoFlag = options?.autoOptimizeGear ?? tracker?.autoOptimizeGear ?? state?.autoOptimizeGear;
    if (autoFlag === false) return [];

    const actions = [];

    // 1) Bicicleta melhor disponivel
    const bikeList = Array.isArray(state?.bicicletas?.lista)
        ? state.bicicletas.lista
        : (Array.isArray(state?.bicicletas) ? state.bicicletas : (Array.isArray(state?.bikes) ? state.bikes : []));
    const equippedBikeId = state?.bicicletas?.equipadaId
        ?? state?.bicicleta?.id
        ?? state?.bicicletaId
        ?? bikeList.find((b) => b?.equipada)?.id
        ?? null;

    if (typeof findBestBikeUpgrade === 'function' && bikeList.length > 0 && nowMs - (tracker.lastBikeOptimizeAt || 0) >= 30_000) {
        const bestBike = findBestBikeUpgrade(bikeList, equippedBikeId);
        const nextBikeId = bestBike?.upgrade?.id ?? bestBike?.bicicletaId ?? bestBike?.id ?? bestBike?.bikeId ?? null;
        if (nextBikeId != null && String(nextBikeId) !== String(equippedBikeId)) {
            tracker.lastBikeOptimizeAt = nowMs;
            actions.push({ t: 'bicicleta.equipar', bicicletaId: nextBikeId });
        }
    }

    // 2) Casas vagas (ate 5 casas ativas)
    const casas = Array.isArray(state?.casa?.lista) ? state.casa.lista : [];
    if (casas.length > 0 && nowMs - (tracker.lastHouseOptimizeAt || 0) >= 30_000) {
        const activeHouses = casas.filter((c) => c && !c.anunciada && c.emUso !== false);
        const freeSlots = Math.max(0, MAX_CASAS_ATIVAS - activeHouses.length);
        if (freeSlots > 0) {
            const inactive = casas
                .filter((c) => c && !c.anunciada && c.emUso === false && c.id != null)
                .sort((a, b) => getHouseRankScore(b) - getHouseRankScore(a));
            const toActivate = inactive.slice(0, freeSlots);
            if (toActivate.length > 0) {
                tracker.lastHouseOptimizeAt = nowMs;
                for (const casa of toActivate) {
                    actions.push({ t: 'casa.usar', casaId: casa.id, usar: true });
                }
            }
        }
    }

    return actions;
}
