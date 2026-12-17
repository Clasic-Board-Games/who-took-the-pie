import { BOT_BLURB, GAME_TITLE, MAX_PLAYERS, MIN_PLAYERS, OFFICIAL, LADDERS, RULE_FIELDS, RULE_SETS, isOfficial, ladderFor, rulesSummary, sanitizeTable, type BotLevel, type Rules, type TableSettings } from '@pie/rules';
import { joinRoom } from './lobby.js';
import { net } from './net.js';
import { app, setSetting } from './state.js';
import { $, esc, toast } from './ui.js';

let S: TableSettings = sanitizeTable({ ...OFFICIAL, name: '', players: LADDERS[Object.keys(LADDERS)[0] as keyof typeof LADDERS].quick });
let wantRanked = true;

function set(patch: Partial<TableSettings>) {
  S = sanitizeTable({ ...S, ...patch });
  render();
}

function pickSet(id: string) {
  const r = RULE_SETS.find(x => x.id === id);
  if (!r) return;
  S = sanitizeTable({ ...r.rules, name: S.name, players: S.players });
  render();
}

const ruleKeys = () => Object.keys(OFFICIAL) as (keyof Rules)[];

function render() {
  const cur = RULE_SETS.find(x => ruleKeys().every(k => x.rules[k] === S[k]))?.id ?? 'custom';
  $('#modeCards').innerHTML = RULE_SETS.map(x => `<button type="button" class="mode${x.id === cur ? ' on' : ''}" data-set="${x.id}" role="radio" aria-checked="${x.id === cur}" style="--mc:${x.color}"><b>${esc(x.label)}</b><small>${esc(x.blurb)}</small><span class="meta">${isOfficial(x.rules) ? 'Ranked or casual' : 'Casual'}</span></button>`).join('');
  const f: string[] = [];
  if (MAX_PLAYERS > MIN_PLAYERS) f.push(`<label class="field"><span>Seats</span><select data-k="players" data-num="1">${Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS).map(n => `<option ${n === S.players ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`);
  f.push(`<label class="field"><span>Bots fill empty seats at</span><select id="setDiff">${([0, 1, 2, 3] as BotLevel[]).map(l => `<option value="${l}" ${l === 1 ? 'selected' : ''}>${esc(BOT_BLURB[l])}</option>`).join('')}<option value="mix">Mixed table</option></select></label>`);
  for (const fd of RULE_FIELDS.filter(x => x.opts)) {
    const val = (S as any)[fd.k];
    f.push(`<label class="field"><span>${esc(fd.label)}</span><select data-k="${fd.k}" data-num="${typeof fd.opts![0][0] === 'number' ? 1 : ''}">${fd.opts!.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`);
  }
  f.push(`<label class="field"><span>Table name</span><input data-k="name" maxlength="40" value="${esc(S.name)}" placeholder="${esc(GAME_TITLE)} table"></label>`);
  const checks = RULE_FIELDS.filter(x => !x.opts);
  if (checks.length) f.push(`<div class="field" style="grid-column:1/-1"><span>Options</span>${checks.map(h => `<label class="chk"><input type="checkbox" data-k="${h.k}" ${(S as any)[h.k] ? 'checked' : ''}> ${esc(h.label)}</label>`).join('')}</div>`);
  f.push(`<label class="chk" style="grid-column:1/-1"><input type="checkbox" id="setRanked" ${wantRanked ? 'checked' : ''}> Ranked (only with the official rules)</label>`);
  $('#form').innerHTML = f.join('');
  const lad = ladderFor(S);
  const ranked = wantRanked && !!lad;
  $('#sumStatus').innerHTML = ranked ? `<span class="tag rk">Ranked · ${esc(LADDERS[lad!].label)} ladder</span>` : `<span class="tag">Casual</span> <span class="note">${wantRanked && !isOfficial(S) ? 'House rules play casual. ' : wantRanked && isOfficial(S) ? 'No ladder for this table. ' : ''}Wins count, ratings don't move.</span>`;
  $('#sumList').innerHTML = rulesSummary(S).map(x => `<li>${esc(x)}</li>`).join('');
  const saved = app.settings.game.savedPresets ?? [];
  $('#saved').innerHTML = saved.length ? saved.map((p, i) => `<button data-saved="${i}">${esc(p.name)}</button>`).join('') : '';
}

export function renderPresets() { render(); }

export function initSetup() {
  $('#modeCards').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-set]'); if (b) pickSet(b.dataset.set!); });
  $('#form').addEventListener('change', e => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'setRanked') { wantRanked = t.checked; return render(); }
    const k = t.dataset.k as keyof TableSettings | undefined;
    if (!k) return;
    if (t.type === 'checkbox') return set({ [k]: t.checked } as any);
    set({ [k]: t.dataset.num ? +t.value : t.value } as any);
  });
  $('#create').addEventListener('click', () => {
    const lvl = ($('#setDiff') as HTMLSelectElement | null)?.value ?? '1';
    const settings = { ...S, name: S.name || `${GAME_TITLE} table`, ranked: wantRanked && !!ladderFor(S) };
    void joinRoom(net.createTable(settings, (lvl === 'mix' ? 'mix' : +lvl) as BotLevel | 'mix'));
  });
  $('#saveForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $<HTMLInputElement>('#presetName').value.trim();
    if (!name) return;
    const list = [...(app.settings.game.savedPresets ?? []).filter(p => p.name !== name), { name, rules: { ...S } }].slice(-8);
    setSetting('game', 'savedPresets', list);
    $<HTMLInputElement>('#presetName').value = '';
    toast(`Saved "${name}"`);
    render();
  });
  $('#saved').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-saved]');
    const p = b && app.settings.game.savedPresets?.[+b.dataset.saved!];
    if (p) { S = sanitizeTable(p.rules); render(); }
  });
  render();
}
