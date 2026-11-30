// Sino de notificações: carrega o HTML real + hub-ui.js em jsdom com stubs mínimos do renderer.
// Cobre o bug em que uma pendência sem "actions" (voto diário) derrubava a lista e deixava só o número.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('../src/electron/', import.meta.url));
const html = readFileSync(root + 'renderer.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
const hubSrc = readFileSync(root + 'hub-ui.js', 'utf8');
const iconsSrc = readFileSync(root + 'icons.js', 'utf8');

const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'file:///x/renderer.html', pretendToBeVisual: true });
const w = dom.window;
const errors = [];
w.addEventListener('error', (e) => errors.push(`window error: ${e.message}`));
w.console.error = (...a) => errors.push(`console.error: ${a.join(' ')}`);

const sent = [];
let bellCb = null;
let cfgCb = null;
const soundCfg = { events: {} };
w.pokeHub = {
  getSoundConfig: () => Promise.resolve({ events: { capture: { bell: true }, routine: { bell: false }, shinyMiss: { bell: true } } }),
  setSoundConfig: (p) => { sent.push(p); return Promise.resolve({}); },
  onBellEvent: (cb) => { bellCb = cb; },
  onSoundConfigChanged: (cb) => { cfgCb = cb; },
};
w.eval(`
  var ACCOUNTS=[1,2,3,4]; var snapshots={}; var viewMode='split'; var activeAccount=1; var webviews=new Map();
  var currentUpdateState=null; var $=(id)=>document.getElementById(id);
  var escapeHtml=(t)=>String(t??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  var selectAccount=(a)=>{window.__sel=a}; var setSubtab=(t)=>{window.__tab=t}; var setViewMode=()=>{};
  var applyConfigTo=()=>{}; var sendAction=()=>{}; var claimTwitchChest=()=>{};
  var STATUS_LABELS={}; var flashUntil={};
`);
try { w.eval(iconsSrc); } catch (e) { errors.push('icons: ' + e.message); }
try { w.eval(hubSrc); } catch (e) { errors.push('hub-ui load: ' + e.stack.split('\n').slice(0, 3).join(' | ')); }


const $ = (id) => w.document.getElementById(id);
const pass = [];
const check = (name, cond, extra = '') => { pass.push([name, !!cond, extra]); };


test('sino: pendências, notificações por conta e configuração', async () => {
await new Promise((r) => setTimeout(r, 50));
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const txt = (id) => $(id).textContent.replace(/\s+/g, ' ').trim();

// 1) Caso do bug: voto liberado (item sem "actions") + conta com erro
w.eval(`snapshots[1]={status:'connected',vote:{available:true},trainer:{nick:'Ash'},stats:{}}; snapshots[2]={status:'error',lastError:'boom',session:{nick:'Gary'},trainer:{nick:'Gary'},stats:{}};`);
click($('btnBell'));
check('popover abriu', !$('bellPopover').classList.contains('hidden'));
const items = [...$('bellList').querySelectorAll('.bell-item')];
check('lista de pendências tem 2 itens (voto + erro)', items.length === 2, `itens=${items.length}`);
check('item de voto aparece com botão', /Voto diário liberado/.test($('bellList').textContent) && $('bellList').querySelector('[data-bell-act]'));
check('badge do sino = 2', $('bellCount').textContent === '2', $('bellCount').textContent);
check('título explica o número', /2 pendências/.test($('btnBell').title), $('btnBell').title);
check('aba mostra 2 pendências', $('bellTabNeedN').textContent === '2');
click($('btnBell')); // fecha

// 2) Eventos do processo principal
bellCb({ event: 'capture', account: 1, count: 3 });
bellCb({ event: 'capture', account: 1, count: 4 });
bellCb({ event: 'capture', account: 2, count: 1 });
bellCb({ event: 'shinyMiss', account: 2, text: 'Gary viu Pikachu (Nv 5) e não capturou.' });
bellCb({ event: 'routine', account: 1, text: 'troca de hunt' }); // routine desligado no sound cfg
check('badge = 2 pendências + 3 notificações = 5', $('bellCount').textContent === '5', $('bellCount').textContent);
check('tab da conta 1 mostra 1 (capturas agrupadas)', w.document.querySelector('.acc-tab[data-acc="1"] .acc-notif')?.textContent === '1');
check('tab da conta 2 mostra 2', w.document.querySelector('.acc-tab[data-acc="2"] .acc-notif')?.textContent === '2');
check('título do sino resume', /2 pendências e 3 notificações novas/.test($('btnBell').title), $('btnBell').title);

// 3) Abrir: pendências existem, então abre em "Precisa de você"; trocar para Notificações
click($('btnBell'));
check('abre na aba de pendências', $('bellTabNeed').getAttribute('aria-selected') === 'true');
click($('bellTabFeed'));
const rows = [...$('bellList').querySelectorAll('.bell-item.feed')];
check('feed tem 3 linhas', rows.length === 3, `linhas=${rows.length}`);
check('capturas somadas "+7 capturas"', /\+7 capturas/.test($('bellList').textContent), $('bellList').textContent.replace(/\s+/g, ' ').slice(0, 200));
check('rotina não entrou', !/troca de hunt/.test($('bellList').textContent));
check('chips por conta com contagem', /Conta 1\s*1/.test(txt('bellAccs')) && /Conta 2\s*2/.test(txt('bellAccs')), txt('bellAccs'));
// filtro por conta
click([...$('bellAccs').querySelectorAll('.bell-chip')].find((b) => b.dataset.bellAcc === '2'));
check('filtro conta 2 mostra 2 linhas', $('bellList').querySelectorAll('.bell-item.feed').length === 2);
// clicar numa linha leva para a conta
click($('bellList').querySelector('.bell-item.feed'));
check('clicar na linha abre a conta e a aba Atividade', w.__sel === 2 && w.__tab === 'activity', `${w.__sel}/${w.__tab}`);

// 4) Configuração pelo sino
click($('btnBell'));
click($('btnBellCfg'));
check('painel de configuração aparece', !$('bellCfg').classList.contains('hidden') && $('bellCfg').querySelectorAll('input[data-bell-ev]').length === 14);
const box = $('bellCfg').querySelector('input[data-bell-ev="capture"]');
box.checked = false; box.dispatchEvent(new w.Event('change', { bubbles: true }));
check('desligar Capturas grava canal bell no config de sons', sent.some((p) => p.event === 'capture' && p.channel === 'bell' && p.value === false), JSON.stringify(sent));
bellCb({ event: 'capture', account: 3, count: 5 });
click($('btnBellCfg')); click($('bellTabFeed'));
check('captura nova da conta 3 não entra após desligar', !w.document.querySelector('.acc-tab[data-acc="3"] .acc-notif') || w.document.querySelector('.acc-tab[data-acc="3"] .acc-notif').classList.contains('hidden'));
// desligar tipo de pendência
click($('btnBellCfg'));
const nb = $('bellCfg').querySelector('input[data-bell-need="vote"]');
nb.checked = false; nb.dispatchEvent(new w.Event('change', { bubbles: true }));
click($('btnBellCfg')); click($('bellTabNeed'));
check('pendência de voto some quando desligada', !/Voto diário/.test($('bellList').textContent));

click($('btnBellCfg'));
const setWarningBell = (enabled) => {
    const input = $('bellCfg').querySelector('input[data-bell-ev="accWarn"]');
    input.checked = enabled;
    input.dispatchEvent(new w.Event('change', { bubbles: true }));
};
setWarningBell(false);
w.hubUi.bellFromToast({ event: 'accWarn', account: 2, text: 'Aviso local bloqueado' });
setWarningBell(true);
w.hubUi.bellFromToast({ event: 'accWarn', account: 2, text: 'Aviso local liberado' });
click($('btnBellCfg')); click($('bellTabFeed'));
assert.doesNotMatch(txt('bellList'), /Aviso local bloqueado/);
assert.match(txt('bellList'), /Aviso local liberado/);

console.log(pass.map(([n, ok, x]) => `${ok ? 'OK  ' : 'FALHOU'} ${n}${!ok && x ? ' -> ' + x : ''}`).join('\n'));
console.log('erros capturados:', errors.length ? '\n' + errors.join('\n') : 'nenhum');
process.exit(pass.every(([, ok]) => ok) ? 0 : 1);

w.close();
});
