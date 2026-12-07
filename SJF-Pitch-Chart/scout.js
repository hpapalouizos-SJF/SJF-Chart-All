/* Hitter breakdown for pitch-calling: everything a hitter has done against us,
   shown before his next at-bat. */
(function () {
  'use strict';
  const E = window.Engine, Store = window.Store;
  const TS = { 1: 'FB', 2: 'CB', 3: 'SL', 4: 'CH', 5: 'OT', 0: '?' };
  const TCOL = { 1: '#C62828', 2: '#1565C0', 3: '#2E7D32', 4: '#E65100', 5: '#6A1B9A', 0: '#616161' };
  const HIT = ['1B', '2B', '3B', 'HR'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const unknown = pid => pid == null || String(pid).charAt(0) === '?';
  const cache = {}, loaded = {};

  // ---------------------------------------------------------------- team + name matching
  // "Brockport State", "SUNY Brockport" and "Brockport" are the same team; Alfred State is NOT Alfred.
  const ALIAS = {
    'BROCKPORT': 'BROCKPORT', 'BROCKPORT STATE': 'BROCKPORT', 'SUNY BROCKPORT': 'BROCKPORT', 'THE COLLEGE AT BROCKPORT': 'BROCKPORT',
    'RUSSELL SAGE': 'RUSSELL SAGE', 'RUSSELL SAGE COLLEGE': 'RUSSELL SAGE', 'SAGE': 'RUSSELL SAGE', 'RSC': 'RUSSELL SAGE',
    'ROCHESTER': 'ROCHESTER', 'UNIVERSITY OF ROCHESTER': 'ROCHESTER', 'U OF R': 'ROCHESTER', 'UOFR': 'ROCHESTER', 'UR': 'ROCHESTER',
    'RIT': 'RIT', 'R I T': 'RIT', 'ROCHESTER INSTITUTE OF TECHNOLOGY': 'RIT',
    'ALFRED': 'ALFRED', 'ALFRED UNIVERSITY': 'ALFRED', 'AU': 'ALFRED',
    'UTICA': 'UTICA', 'UTICA UNIVERSITY': 'UTICA', 'ITHACA': 'ITHACA', 'ITHACA COLLEGE': 'ITHACA',
    'ELMIRA': 'ELMIRA', 'ELMIRA COLLEGE': 'ELMIRA', 'KEUKA': 'KEUKA', 'KEUKA COLLEGE': 'KEUKA',
    'SUNY POLY': 'SUNY POLY', 'SUNY POLYTECHNIC': 'SUNY POLY', 'SUNY POLYTECHNIC INSTITUTE': 'SUNY POLY', 'POLY': 'SUNY POLY',
    'HOUGHTON': 'HOUGHTON', 'HOUGHTON UNIVERSITY': 'HOUGHTON', 'CORTLAND': 'CORTLAND', 'SUNY CORTLAND': 'CORTLAND',
    'SCRANTON': 'SCRANTON', 'UNIVERSITY OF SCRANTON': 'SCRANTON', 'MCDANIEL': 'MCDANIEL', 'MCDANIEL COLLEGE': 'MCDANIEL',
    'HAMPDEN SYDNEY': 'HAMPDEN-SYDNEY', 'HAMPDEN-SYDNEY': 'HAMPDEN-SYDNEY', 'H-SC': 'HAMPDEN-SYDNEY', 'HSC': 'HAMPDEN-SYDNEY',
    'WITTENBERG': 'WITTENBERG', 'FRANKLIN & MARSHALL': 'FRANKLIN & MARSHALL', 'FRANKLIN AND MARSHALL': 'FRANKLIN & MARSHALL', 'F&M': 'FRANKLIN & MARSHALL', 'F & M': 'FRANKLIN & MARSHALL',
    "ST. JOSEPH'S (L.I.)": "ST. JOSEPH'S (L.I.)", "ST JOSEPHS LI": "ST. JOSEPH'S (L.I.)", "ST. JOSEPH'S": "ST. JOSEPH'S (L.I.)",
    'BALDWIN WALLACE': 'BALDWIN WALLACE', 'JOHNS HOPKINS': 'JOHNS HOPKINS', 'VERMONT STATE CASTLETON': 'VERMONT STATE CASTLETON', 'CASTLETON': 'VERMONT STATE CASTLETON',
    'CLARK': 'CLARK', 'CONCORDIA CHICAGO': 'CONCORDIA CHICAGO', 'MARITIME': 'MARITIME', 'SUNY MARITIME': 'MARITIME', 'ALLEGHENY': 'ALLEGHENY',
    'DUBUQUE': 'DUBUQUE', 'OHIO NORTHERN': 'OHIO NORTHERN', 'ONU': 'OHIO NORTHERN', 'JOHN CARROLL': 'JOHN CARROLL', 'WAYNESBURG': 'WAYNESBURG'
  };
  function canonTeam(name) {
    let s = String(name || '').toUpperCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
    if (ALIAS[s]) return ALIAS[s];
    const t = s.replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
    if (ALIAS[t]) return ALIAS[t];
    const u = t.replace(/^(THE |SUNY )/, '').replace(/ (COLLEGE|UNIVERSITY)$/, '').trim();
    return ALIAS[u] || ALIAS['SUNY ' + u] || s;
  }
  function stripAcc(s) { try { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { return s; } }
  // {last:'irizarry', fi:'n'} from "Nick Irizarry", "N. Irizarry", "Irizarry, N", "Irizarry"
  function nameKey(full) {
    let s = stripAcc(String(full || '')).trim();
    if (!s) return null;
    let first = '', last = '';
    if (s.indexOf(',') >= 0) { const p = s.split(','); last = p[0]; first = p.slice(1).join(' '); }
    else {
      let parts = s.split(/\s+/);
      while (parts.length > 2 && /^(jr\.?|sr\.?|ii|iii|iv)$/i.test(parts[parts.length - 1])) parts.pop();
      if (parts.length === 1) last = parts[0]; else { first = parts[0]; last = parts.slice(1).join(' '); }
    }
    last = last.toLowerCase().replace(/[^a-z]/g, ''); first = first.toLowerCase().replace(/[^a-z]/g, '');
    return last ? { last, fi: first.charAt(0) } : null;
  }

  // ---------------------------------------------------------------- 2026 history (box scores + Synergy video log)
  const H = window.HIST2026 || null;
  let HIDX = null;
  const KIND_CODE = { GO: 'OUT', FO: 'OUT', LO: 'OUT', PO: 'OUT' };
  const OFFER = ['SW', 'F', 'FT', 'IP', 'FB', 'MB'];
  function histIndex() {
    if (HIDX || !H) return HIDX || {};
    HIDX = {};
    const gById = {}; H.games.forEach(g => (gById[g.id] = g));
    H.pas.forEach(r => {
      const g = gById[r.g]; if (!g) return;
      const team = canonTeam(g.opp), k = nameKey(r.h); if (!k) return;
      const t = (HIDX[team] = HIDX[team] || {});
      (t[k.last] = t[k.last] || []).push({ r, g, fi: k.fi });
    });
    return HIDX;
  }
  function toPA(r, g) {
    const ps = (r.ps || []).map(([type, res, b, s]) => ({ type, res, b, s, offered: OFFER.includes(res), whiff: res === 'SW' || res === 'MB', chase: false, nz: true }));
    const ip = !['K', 'BB', 'IBB', 'HBP', 'CI', '?'].includes(r.c);
    const result = { code: KIND_CODE[r.c] || r.c, kind: ip ? r.c : (r.c === 'CI' ? 'CI' : null), notation: r.n, looking: !!r.lk, bb: r.bb || null,
      fielders: r.f || [], spray: r.sp ? { xft: r.sp[0], yft: r.sp[1] } : null };
    return { complete: true, result, pitches: ps, events: [], inning: r.inn, half: g.half === 'B' ? 'bottom' : g.half === 'T' ? 'top' : null, hist: true, noPitches: !ps.length, src: r.src || '' };
  }
  // every 2026 at-bat for this hitter on this team, newest game first
  function histPAs(team, name) {
    const k = nameKey(name); if (!k) return [];
    const t = histIndex()[canonTeam(team)]; if (!t || !t[k.last]) return [];
    let rows = t[k.last];
    if (k.fi) { const exact = rows.filter(x => !x.fi || x.fi === k.fi); rows = exact; }
    else if (new Set(rows.map(x => x.fi)).size > 1) return []; // last name only and two players share it — don't guess
    return rows.map(x => ({ pa: toPA(x.r, x.g), g: { date: x.g.date }, today: false, hist: true, pname: x.r.p && x.r.p !== '?' ? x.r.p : 'unknown pitcher' }))
      .sort((a, b) => b.g.date.localeCompare(a.g.date) || (b.pa.inning - a.pa.inning));
  }
  // hitters on a team: preloaded roster + anyone with 2026 history
  function teamHitters(team) {
    const ct = canonTeam(team), out = {};
    const o = Store.findOpp ? Store.findOpp(team) : null;
    (o ? o.players : []).forEach(p => { const k = nameKey(p.name); const id = k ? k.last + '|' + k.fi : '#' + p.num; out[id] = { num: p.num, name: p.name, bats: p.bats, pos: p.pos, cl: p.cl, onRoster: true }; });
    const t = histIndex()[ct] || {};
    Object.values(t).forEach(rows => rows.forEach(x => {
      const k = nameKey(x.r.h), id = k.last + '|' + k.fi;
      if (!out[id]) out[id] = { num: '', name: x.r.h, onRoster: false };
    }));
    return Object.values(out);
  }
  function histTeams() { return H ? Array.from(new Set(H.games.map(g => g.opp))) : []; }
  // the name to look a game player up by (his own, or the roster's for his number)
  function lookupName(game, side, pid) {
    const p = E.player(game, side, pid);
    if (p.name) return p.name;
    const o = Store.findOpp ? Store.findOpp(game[side].name) : null;
    const r = o && o.players.find(x => String(x.num) === String(p.num));
    return r ? r.name : '';
  }
  function replayCached(g) {
    const k = g.updated + ':' + g.events.length;
    if (cache[g.id] && cache[g.id].k === k) return cache[g.id].S;
    const S = E.replay(g); cache[g.id] = { k, S }; return S;
  }

  // Every PA this hitter has had against us. side = his team's side in this game.
  function hitterPAs(game, S, side, pid, includeAll) {
    if (unknown(pid)) return [];
    const out = [];
    S.pas.filter(pa => pa.side === side && pa.batter === pid && (pa.complete || pa.pitches.length)).forEach(pa => out.push({ pa, g: game, today: true }));
    const dates = {}, seenCopy = {};
    dates[game.date] = 1; // a game already charted here replaces its 2026 box-score/video version
    if (includeAll) {
      const num = String(E.player(game, side, pid).num), team = canonTeam(game[side].name);
      Store.index().forEach(ix => {
        if (ix.id === game.id) return;
        let g2 = loaded[ix.id] && loaded[ix.id].u === ix.updated ? loaded[ix.id].g : null;
        if (!g2) { g2 = Store.load(ix.id); if (!g2) return; loaded[ix.id] = { u: ix.updated, g: g2 }; }
        if (g2.copyOf && g2.copyOf === game.copyOf) return; // another copy of this same game (e.g. full chart + pitch-calling chart)
        const sd = ['home', 'away'].find(x => canonTeam(g2[x].name) === team && x !== g2.sjfSide);
        if (!sd) return;
        if (g2.copyOf) { if (seenCopy[g2.copyOf]) return; seenCopy[g2.copyOf] = 1; }
        const S2 = replayCached(g2);
        let any = false;
        S2.pas.filter(pa => pa.side === sd && !unknown(pa.batter) && String(E.player(g2, sd, pa.batter).num) === num && (pa.complete || pa.pitches.length))
          .forEach(pa => { out.push({ pa, g: g2, today: false }); any = true; });
        if (any || g2.date) dates[g2.date] = 1;
      });
    }
    // most recent first: today's ABs (latest first), then earlier games by date
    const todays = out.filter(x => x.today).reverse();
    const older = out.filter(x => !x.today).sort((a, b) => (b.g.date || '').localeCompare(a.g.date || '') || (b.pa.inning - a.pa.inning));
    const hist = includeAll ? histPAs(game[side].name, lookupName(game, side, pid)).filter(x => !dates[x.g.date]) : [];
    return todays.concat(older, hist);
  }

  function summarize(list) {
    const s = { pa: 0, ab: list.length, fp: 0, fpSwing: 0, fpDetail: [], by: {}, whiffs: [], chases: [], ballsTaken: 0, twoK: { seen: 0, whiff: 0, foul: 0, take: 0, inPlay: 0 }, outPitches: [], bip: [], hits: 0, k: 0, bb: 0 };
    list.forEach(({ pa }) => {
      if (pa.complete) s.pa++;
      const ps = pa.pitches;
      if (ps.length) {
        s.fp++;
        const f = ps[0]; if (f.offered) s.fpSwing++;
        s.fpDetail.push({ type: f.type, res: f.res, chase: f.chase });
      }
      ps.forEach((p, i) => {
        const b = (s.by[p.type] = s.by[p.type] || { seen: 0, swing: 0, whiff: 0, foul: 0, take: 0, cs: 0, ip: 0, hit: 0, chase: 0 });
        b.seen++;
        if (p.chase) { b.chase++; s.chases.push({ type: p.type, count: p.b + '-' + p.s, res: p.res }); }
        if (p.res === 'B' && !p.nz) s.ballsTaken++; // 2026 history has no locations, so it can't count toward chase %
        if (p.offered) b.swing++;
        if (p.whiff) { b.whiff++; s.whiffs.push({ type: p.type, count: p.b + '-' + p.s }); }
        if (p.res === 'F' || p.res === 'FB') b.foul++;
        if (!p.offered) { b.take++; if (p.res === 'CS') b.cs++; }
        if (p.res === 'IP') { b.ip++; if (pa.result && HIT.includes(pa.result.code)) b.hit++; }
        if (p.s === 2) {
          s.twoK.seen++;
          if (p.whiff) s.twoK.whiff++; else if (p.res === 'F' || p.res === 'FB') s.twoK.foul++; else if (p.res === 'IP') s.twoK.inPlay++; else s.twoK.take++;
        }
        if (i === ps.length - 1 && pa.complete && pa.result) {
          if (pa.result.code === 'K') s.outPitches.push({ type: p.type, looking: pa.result.looking, count: p.b + '-' + p.s });
          if (p.res === 'IP') s.bip.push({ type: p.type, count: p.b + '-' + p.s, res: pa.result });
        }
      });
      if (pa.complete && pa.result) {
        if (HIT.includes(pa.result.code)) s.hits++;
        if (pa.result.code === 'K') s.k++;
        if (['BB', 'IBB', 'HBP'].includes(pa.result.code)) s.bb++;
      }
    });
    return s;
  }

  // ---- display helpers
  const resShort = { B: 'Ball', CS: 'Called', SW: 'Whiff', F: 'Foul', FT: 'Foul tip', FB: 'Foul bunt', MB: 'Miss bunt', IP: 'In play', HBP: 'HBP' };
  function resultText(pa) {
    if (!pa.complete) return pa.endedInning ? 'inning ended during AB' : 'in progress';
    const r = pa.result; if (!r) return '';
    if (r.code === 'K') return r.looking ? 'Strikeout looking' : 'Strikeout swinging';
    const bb = { GB: 'grounder', LD: 'liner', FB: 'fly ball', PU: 'pop up', BU: 'bunt' }[r.bb];
    return (r.notation || r.code) + (bb ? ' · ' + bb : '');
  }
  function chip(p, pa, isLast) {
    const col = TCOL[p.type];
    let cls = 'sc-chip';
    if (p.whiff) cls += ' wh'; else if (p.res === 'IP') cls += ' ip'; else if (p.res === 'CS') cls += ' cs'; else if (p.offered) cls += ' sw';
    let lab = resShort[p.res] || p.res;
    if (p.res === 'IP' && isLast && pa.result) lab = pa.result.notation || 'In play';
    return '<span class="' + cls + '"><span class="ct">' + p.b + '-' + p.s + '</span><b style="color:' + (p.whiff || p.res === 'IP' ? '#fff' : col) + '">' + TS[p.type] + '</b> ' + esc(lab) + (p.chase ? '<span class="chs">chase</span>' : '') + '</span>';
  }
  function pct(n, d) { return d ? Math.round(100 * n / d) + '%' : '—'; }

  // mini spray field for his balls in play (same scaled field as the sheet)
  const FPOS_FT = { 1: [0, 60.5], 2: [0, -12], 3: [67.7, 86.7], 4: [36.3, 145.5], 5: [-67.7, 86.7], 6: [-36.3, 145.5], 7: [-136, 256], 8: [0, 315], 9: [136, 256] };
  function spraySVG(list) {
    const K = 92 / 380, HX = 70, HY = 104;
    const X = x => HX + x * K, Y = y => HY - y * K, pt = (x, y) => X(x).toFixed(1) + ',' + Y(y).toFixed(1);
    let s = '<svg viewBox="0 0 140 110" class="sc-spray">';
    const fence = []; for (let a = -45; a <= 45; a += 5) { const r = a * Math.PI / 180, d = 330 + 70 * Math.cos(2 * r); fence.push(pt(d * Math.sin(r), d * Math.cos(r))); }
    s += '<polygon points="' + pt(0, 0) + ' ' + fence.join(' ') + '" fill="#e6f0e2" stroke="#9cbf94" stroke-width="0.8"/>';
    const dirt = [pt(0, 0), pt(90.2, 90.2)]; for (let a = 18; a <= 162; a += 8) { const r = a * Math.PI / 180; dirt.push(pt(95 * Math.cos(r), 60.5 + 95 * Math.sin(r))); } dirt.push(pt(-90.2, 90.2));
    s += '<polygon points="' + dirt.join(' ') + '" fill="#efe2cf" stroke="#d3bf9c" stroke-width="0.4"/>';
    s += '<polygon points="' + [pt(0, 0), pt(63.6, 63.6), pt(0, 127.3), pt(-63.6, 63.6)].join(' ') + '" fill="none" stroke="#fff" stroke-width="0.8"/>';
    let n = 0;
    list.forEach(({ pa, today }) => {
      if (!pa.complete || !pa.result || !pa.result.kind) return;
      const r = pa.result;
      let end = r.spray && r.spray.xft != null ? [r.spray.xft, r.spray.yft] : (r.fielders && r.fielders.length ? FPOS_FT[r.fielders[0]] : null);
      if (!end) return;
      n++;
      const hit = HIT.includes(r.code);
      const col = hit ? '#C62828' : (r.code === 'E' || r.code === 'FC') ? '#E65100' : '#15171a';
      const ex = X(end[0]), ey = Y(end[1]), op = today ? 1 : 0.45;
      if (r.bb === 'FB' || r.bb === 'PU') {
        const mx = (HX + ex) / 2, my = (HY + ey) / 2, len = Math.hypot(ex - HX, ey - HY);
        let nx = (ey - HY) / (len || 1), ny = -(ex - HX) / (len || 1);
        if ((ex < HX && nx < 0) || (ex >= HX && nx > 0)) { nx = -nx; ny = -ny; }
        const k = len * (r.bb === 'PU' ? 0.4 : 0.22);
        s += '<path d="M' + HX + ',' + HY + ' Q' + (mx + nx * k).toFixed(1) + ',' + (my + ny * k).toFixed(1) + ' ' + ex.toFixed(1) + ',' + ey.toFixed(1) + '" fill="none" stroke="' + col + '" stroke-width="1.3" opacity="' + op + '"/>';
      } else {
        s += '<line x1="' + HX + '" y1="' + HY + '" x2="' + ex.toFixed(1) + '" y2="' + ey.toFixed(1) + '" stroke="' + col + '" stroke-width="1.3" ' + (r.bb === 'GB' || r.bb === 'BU' ? 'stroke-dasharray="2.2 1.8"' : '') + ' opacity="' + op + '"/>';
      }
      s += '<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="2.2" fill="' + col + '" opacity="' + op + '"/>';
    });
    if (!n) s += '<text x="70" y="60" font-size="7" text-anchor="middle" fill="#888">No balls in play yet</text>';
    return s + '</svg>';
  }

  function byTypeTable(s) {
    const types = [1, 3, 2, 4, 5, 0].filter(t => s.by[t]);
    if (!types.length) return '';
    return '<table class="sc-tab"><tr><th></th><th>Seen</th><th>Swing</th><th>Chase</th><th>Whiff</th><th>Foul</th><th>Took K</th><th>In play</th><th>Hits</th></tr>' +
      types.map(t => { const b = s.by[t]; return '<tr><td style="color:' + TCOL[t] + ';font-weight:900">' + TS[t] + '</td><td>' + b.seen + '</td><td>' + b.swing + '</td><td class="' + (b.chase ? 'hl' : '') + '">' + b.chase + '</td><td class="' + (b.whiff ? 'hl' : '') + '">' + b.whiff + '</td><td>' + b.foul + '</td><td>' + b.cs + '</td><td>' + b.ip + '</td><td class="' + (b.hit ? 'hl2' : '') + '">' + b.hit + '</td></tr>'; }).join('') + '</table>';
  }
  function countTypes(arr) { const m = {}; arr.forEach(x => { m[x.type] = (m[x.type] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([t, n]) => TS[t] + (n > 1 ? ' ×' + n : '')).join(', '); }

  // ---- big panel for the current hitter
  function panelHTML(game, S, side, pid, slot, opts) {
    const g = game, all = !!opts.all;
    const p = E.player(g, side, pid);
    const listToday = hitterPAs(g, S, side, pid, false);
    const list = all ? hitterPAs(g, S, side, pid, true) : listToday;
    const older = all ? list.length - listToday.length : 0;
    const nm = unknown(pid) ? '' : (p.name || lookupName(g, side, pid));
    let h = '<div class="scout">';
    h += '<div class="sc-head"><div class="grow"><div class="lab">' + esc(opts.label || ('Breakdown · now batting · ' + (slot + 1) + E.ordinal(slot + 1))) + '</div><div class="who">' + (unknown(pid) ? 'Unknown hitter' : '#' + esc(p.num) + ' ' + esc(nm)) + ' <span class="hand">' + esc(opts.hand === 'L' ? 'LHH' : 'RHH') + '</span></div></div>' +
      '<div class="seg"><button data-act="scoutAll" data-v="0" class="' + (all ? '' : 'on') + '">Today</button><button data-act="scoutAll" data-v="1" class="' + (all ? 'on' : '') + '">All games' + (all ? ' (' + older + ' earlier)' : '') + '</button></div></div>';
    if (unknown(pid)) return h + '<div class="muted" style="padding:10px 0">Enter his number to see his history.</div></div>';
    if (!list.length) return h + '<div class="sc-empty">First look' + (all ? ' — no earlier at-bats against us' + (nm ? '' : ' (add his name to match 2026 at-bats)') : ' today — tap <b>All games</b> to check earlier games and 2026') + '.</div></div>';
    return h + bodyHTML(list, all, listToday.filter(x => x.pa.complete).length) + '</div>';
  }

  // tiles + spray + by-pitch table + every AB — shared by the in-game panel and the Scouting screen
  function bodyHTML(list, all, todayN) {
    const s = summarize(list);
    let h = '';
    const fpTxt = s.fp ? s.fpSwing + ' of ' + s.fp : '—';
    const fpDetail = s.fpDetail.map(d => TS[d.type] + ' ' + (resShort[d.res] || d.res).toLowerCase() + (d.chase ? ' (chase)' : '')).join(', ');
    const chD = s.chases.length + s.ballsTaken;
    const histOnly = list.every(x => x.hist);
    const chaseTile = '<div class="sc-tile ' + (s.chases.length ? 'warn' : '') + '"><div class="k">Chase</div><div class="v">' + (histOnly ? '—' : s.chases.length + (chD ? ' <span style="font-size:14px;color:var(--ink2)">of ' + chD + ' out of zone · ' + Math.round(100 * s.chases.length / chD) + '%</span>' : '')) + '</div><div class="d">' + (histOnly ? 'not tracked in 2026 video' : esc(s.chases.map(c => TS[c.type] + ' ' + c.count + ' ' + ({ SW: 'whiff', F: 'foul', FT: 'foul tip', IP: 'in play' }[c.res] || '')).join(', ') || (chD ? 'took everything out of the zone' : 'none yet'))) + '</div></div>';
    const nNoP = list.filter(x => x.pa.noPitches).length;
    h += '<div class="sc-tiles">' +
      '<div class="sc-tile"><div class="k">1st pitch swing</div><div class="v">' + fpTxt + '</div><div class="d">' + esc(fpDetail.length > 90 ? fpDetail.slice(0, 88) + '…' : fpDetail) + '</div></div>' +
      chaseTile +
      '<div class="sc-tile ' + (s.whiffs.length ? 'warn' : '') + '"><div class="k">Swing &amp; miss</div><div class="v">' + s.whiffs.length + '</div><div class="d">' + esc(countTypes(s.whiffs) || 'none yet') + '</div></div>' +
      '<div class="sc-tile"><div class="k">With 2 strikes</div><div class="v">' + (s.twoK.seen ? s.twoK.whiff + ' whiff / ' + s.twoK.foul + ' foul' : '—') + '</div><div class="d">' + (s.twoK.seen ? s.twoK.seen + ' pitches · ' + s.twoK.take + ' taken · ' + s.twoK.inPlay + ' in play' : 'never got to 2 strikes') + (s.outPitches.length ? ' · K on ' + esc(countTypes(s.outPitches)) : '') + '</div></div>' +
      '<div class="sc-tile ' + (s.hits ? 'hot' : '') + '"><div class="k">Results</div><div class="v">' + s.hits + ' H · ' + s.k + ' K · ' + s.bb + ' BB</div><div class="d">' + s.pa + ' PA' + (all && todayN != null ? ' (' + todayN + ' today)' : '') + (nNoP ? ' · ' + nNoP + ' without pitch detail' : '') + '</div></div></div>';
    h += '<div class="sc-mid"><div class="sc-sp">' + spraySVG(list) + '<div class="sc-leg"><span style="color:#C62828">● hit</span> <span>● out</span> <span style="color:#E65100">● E/FC</span> · curved fly · straight liner · dotted grounder' + (all ? ' · faded = earlier game' : '') + '</div></div>' +
      '<div class="grow">' + byTypeTable(s) +
      (s.bip.length ? '<div class="sc-bip"><b>Put in play:</b> ' + s.bip.map(b => '<span><b style="color:' + TCOL[b.type] + '">' + TS[b.type] + '</b> ' + b.count + ' → ' + esc(b.res.notation || b.res.code) + (b.res.bb ? ' ' + b.res.bb : '') + '</span>').join(' · ') + '</div>' : '') + '</div></div>';
    h += '<div class="sc-abs">' + list.map(x => {
      const { pa, g: gg, today } = x;
      let who;
      if (x.hist) who = x.pname;
      else { const pp = E.player(gg, pa.fside, pa.pitcher); who = pp.name || ('#' + pp.num); }
      const inn = (pa.half === 'top' ? 'T' : pa.half === 'bottom' ? 'B' : 'Inn ') + pa.inning;
      const head = (today ? 'Today' : esc(window.ChartRender.fmtDate(gg.date))) + (x.hist ? ' <span class="sc-yr">2026</span>' : '') + ' · ' + inn + ' · vs ' + esc(who) + ' · <b>' + esc(resultText(pa)) + '</b>';
      const seq = pa.pitches.length ? pa.pitches.map((p, i) => chip(p, pa, i === pa.pitches.length - 1)).join('') : '<span class="muted" style="font-size:13px">pitch-by-pitch not available for this at-bat</span>';
      return '<div class="sc-ab' + (today ? '' : ' old') + '"><div class="sc-abh">' + head + '</div><div class="sc-seq">' + seq + (pa.events.length ? '<span class="sc-ev">' + esc(pa.events.map(e => e.desc).join(', ')) + '</span>' : '') + '</div></div>';
    }).join('') + '</div>';
    return h;
  }

  // ---- compact preview for the on-deck hitter
  function deckHTML(game, S, side, pid, slot, all, label) {
    const p = E.player(game, side, pid);
    let h = '<div class="sc-deck"><div class="lab">' + esc(label || 'On deck') + ' · ' + (slot + 1) + E.ordinal(slot + 1) + '</div>';
    if (unknown(pid)) return h + '<div class="who">Unknown hitter</div></div>';
    const list = hitterPAs(game, S, side, pid, all);
    const s = summarize(list);
    h += '<div class="who">#' + esc(p.num) + ' ' + esc(p.name || lookupName(game, side, pid)) + ' <span class="muted">(' + esc(p.bats || 'R') + ')</span></div>';
    if (!list.length) return h + '<div class="d">First look' + (all ? '' : ' today') + '</div></div>';
    const recent = list.filter(x => x.pa.complete && !x.hist), old = list.filter(x => x.hist);
    const lines = [];
    if (recent.length) lines.push(esc(recent.slice(0, 6).map(x => resultText(x.pa).split(' · ')[0]).join(', ')));
    if (old.length) lines.push('2026: ' + esc(lineOf(old)));
    h += '<div class="d"><b>' + lines.join(' · ') + '</b></div>' +
      '<div class="d">1st pitch swing ' + s.fpSwing + '/' + s.fp + (s.chases.length ? ' · chased: ' + esc(countTypes(s.chases)) : '') + ' · whiffs: ' + esc(countTypes(s.whiffs) || 'none') + (s.bip.length ? ' · in play: ' + esc(s.bip.slice(0, 5).map(b => TS[b.type] + '→' + (b.res.notation || b.res.code)).join(', ')) : '') + '</div>';
    const last = list.find(x => x.pa.pitches.length);
    if (last) h += '<div class="sc-seq">' + last.pa.pitches.map((pp, i) => chip(pp, last.pa, i === last.pa.pitches.length - 1)).join('') + '</div>';
    return h + '</div>';
  }
  // "4-15, 2B, HR, 5 K, 2 BB"
  function lineOf(list) {
    const done = list.filter(x => x.pa.complete && x.pa.result);
    let ab = 0, h = 0, k = 0, bb = 0; const xb = [];
    done.forEach(({ pa }) => {
      const c = pa.result.code;
      if (['BB', 'IBB', 'HBP'].includes(c)) { bb++; return; }
      if (c === 'CI' || pa.result.kind === 'SAC' || pa.result.kind === 'SF') return;
      ab++;
      if (HIT.includes(c)) { h++; if (c !== '1B') xb.push(c); }
      if (c === 'K') k++;
    });
    const xbt = ['2B', '3B', 'HR'].map(c => { const n = xb.filter(x => x === c).length; return n ? (n > 1 ? n + ' ' : '') + c : ''; }).filter(Boolean);
    return h + '-' + ab + (xbt.length ? ', ' + xbt.join(', ') : '') + (k ? ', ' + k + ' K' : '') + (bb ? ', ' + bb + ' BB/HBP' : '');
  }

  // ---------------------------------------------------------------- Scouting screen (before a game)
  // every at-bat a named hitter on this team has had against us: stored games + 2026 history
  function teamHitterPAs(team, hitter) {
    const out = [], ct = canonTeam(team), k = nameKey(hitter.name), seenCopy = {}, dates = {};
    Store.index().slice().sort((a, b) => (a.mode === 'full' ? 0 : 1) - (b.mode === 'full' ? 0 : 1)).forEach(ix => {
      let g2 = loaded[ix.id] && loaded[ix.id].u === ix.updated ? loaded[ix.id].g : null;
      if (!g2) { g2 = Store.load(ix.id); if (!g2) return; loaded[ix.id] = { u: ix.updated, g: g2 }; }
      const sd = ['home', 'away'].find(x => canonTeam(g2[x].name) === ct && x !== g2.sjfSide);
      if (!sd) return;
      if (g2.copyOf) { if (seenCopy[g2.copyOf]) return; seenCopy[g2.copyOf] = 1; }
      dates[g2.date] = 1;
      const S2 = replayCached(g2);
      S2.pas.filter(pa => pa.side === sd && !unknown(pa.batter) && (pa.complete || pa.pitches.length)).forEach(pa => {
        const pp = E.player(g2, sd, pa.batter);
        const pk = nameKey(pp.name);
        const same = pk && k ? (pk.last === k.last && (!pk.fi || !k.fi || pk.fi === k.fi)) : (hitter.num && String(pp.num) === String(hitter.num));
        if (same) out.push({ pa, g: g2, today: false });
      });
    });
    out.sort((a, b) => (b.g.date || '').localeCompare(a.g.date || '') || (b.pa.inning - a.pa.inning));
    return out.concat(histPAs(team, hitter.name).filter(x => !dates[x.g.date]));
  }
  function scoutTeams() {
    const set = {};
    const add = n => { const c = canonTeam(n); if (!set[c]) set[c] = n; };
    (window.PRELOAD_ROSTERS ? window.PRELOAD_ROSTERS.opps : []).forEach(r => add(r.team));
    Object.values(Store.opps()).forEach(o => add(o.name));
    histTeams().forEach(add);
    return Object.values(set).sort((a, b) => a.localeCompare(b));
  }
  function scoutScreenHTML(st) {
    const teams = scoutTeams();
    let h = '<div class="topbar"><button class="btn" data-act="goHome">‹ Home</button><h1>Scouting</h1><div class="grow"></div>' +
      '<select class="txt" style="width:auto;min-width:240px" data-chg="scoutTeam"><option value="">Pick a team…</option>' + teams.map(t => '<option' + (t === st.team ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></div><div class="page">';
    if (!st.team) return h + '<div class="card"><p style="font-size:17px">Pick an opponent to see every hitter’s at-bats against us — 2026 (from the Synergy video log and box scores) plus every game charted in this app.</p><p class="muted">Rosters are the latest each school has posted; edit them under <b>Rosters</b> when 2027 rosters come out.</p></div></div>';
    const roster = teamHitters(st.team);
    const rows = roster.map(p => ({ p, list: teamHitterPAs(st.team, p) }))
      .filter(x => st.showAll || x.p.onRoster || x.list.length)
      .filter(x => st.showAll || !/^P$|^RHP$|^LHP$/.test(String(x.p.pos || '')) || x.list.length);
    rows.sort((a, b) => (b.list.length - a.list.length) || ((+a.p.num || 99) - (+b.p.num || 99)));
    const o = Store.findOpp ? Store.findOpp(st.team) : null;
    h += '<div class="row" style="margin-bottom:10px"><div class="muted grow">' + (o ? esc(o.name) + ' roster: ' + o.players.length + ' players' + (o.season ? ' (' + o.season + ' roster)' : '') : 'No roster saved for this team') + ' · ' + rows.filter(x => x.list.length).length + ' with at-bats against us</div>' +
      '<div class="seg"><button data-act="scoutShow" data-v="0" class="' + (st.showAll ? '' : 'on') + '">Hitters</button><button data-act="scoutShow" data-v="1" class="' + (st.showAll ? 'on' : '') + '">Everyone</button></div></div>';
    h += '<div class="sc-list">' + rows.map(({ p, list }) => {
      const id = (p.num || '') + '|' + p.name;
      const open = st.hitter === id;
      const s = list.length ? summarize(list) : null;
      const sub = list.length ? esc(lineOf(list)) + ' · 1st-pitch swing ' + s.fpSwing + '/' + s.fp + ' · whiffs ' + s.whiffs.length + (s.whiffs.length ? ' (' + esc(countTypes(s.whiffs)) + ')' : '') : '<span class="muted">no at-bats against us</span>';
      return '<div class="sc-row' + (open ? ' open' : '') + '"><button class="sc-rowh" data-act="scoutHitter" data-v="' + esc(id) + '"><span class="num">' + esc(p.num ? '#' + p.num : '') + '</span><span class="nm">' + esc(p.name) + (p.bats ? ' <span class="muted">(' + esc(p.bats) + ')</span>' : '') + (p.onRoster ? '' : ' <span class="pill">not on current roster</span>') + '</span><span class="ln">' + sub + '</span><span class="chev">' + (open ? '▾' : '▸') + '</span></button>' +
        (open && list.length ? '<div class="scout" style="margin:0 0 6px">' + bodyHTML(list, true, null) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    if (!rows.length) h += '<div class="card muted">No hitters yet for this team.</div>';
    return h + '</div>';
  }

  window.Scout = { hitterPAs, summarize, panelHTML, deckHTML, spraySVG, canonTeam, nameKey, histPAs, teamHitters, teamHitterPAs, scoutScreenHTML, scoutTeams, lineOf };
})();
