import {
  BOT_LEVELS, createLeg, applyVisit, applyTotalVisit, generateBotVisit,
  summariseLeg, threeDartAverage, firstNineAverage, checkoutRoute
} from "./engine.js";

const app = document.querySelector("#app");
const API_BASE = "https://darts-bot-api.marcb1986.workers.dev";
if (localStorage.getItem("dartsbot_layout_split_default_v1") !== "true") {
  localStorage.setItem("dartsbot_display_layout", "split-screen");
  localStorage.setItem("dartsbot_layout_split_default_v1", "true");
}
const state = {
  apiToken: sessionStorage.getItem("dartsbot_api_token") || "",
  apiReady: false,
  apiError: "",
  saveStatus: "",
  historyMatches: [], historyLoading: false, historyError: "", historyMonth: "all", historyVisible: 5, selectedHistoryMatch: null, reviewLoading: false,
  aiProfile: null, aiLoading: false, aiError: "",
  page: "dashboard", opponent: "standard", level: 3, game: 501, legs: 5, botDelay: Number(localStorage.getItem("dartsbot_bot_delay") || 3), displayLayout: ["side-by-side","small-scoreboard","split-screen"].includes(localStorage.getItem("dartsbot_display_layout")) ? localStorage.getItem("dartsbot_display_layout") : "split-screen", colourTheme: localStorage.getItem("dartsbot_colour_theme") || "gold", botTimer: null,
  libraryItems: [], librarySetups: [], libraryLoading: false, libraryError: "", editingEquipmentId: null, editingSetupId: null, selectedSetupId: localStorage.getItem("dartsbot_default_setup_id") || "", defaultSetupId: localStorage.getItem("dartsbot_default_setup_id") || "",
  match: null, undoStack: [], notice: "", lastTurn: null, entryMode: "total", scoreInput: "", checkoutModal: false, checkoutDarts: 3, checkoutAttempts: 1, dartSelections: [],
  doubles: null, doublesTarget: 20, doublesSaving: false, doublesError: "", jdc: null, jdcHistory: [], jdcHistoryLoading: false, jdcSaving: false, jdcError: "",
};

const navItems = [
  ["dashboard", "⌂", "Dashboard"], ["play", "◎", "Play Bot"],
  ["training", "✣", "Training"], ["stats", "▥", "Statistics"],
  ["history", "◷", "History"], ["library", "◆", "Dart Library"], ["ai", "✧", "My AI"],
];

const dartOptions = [
  ...Array.from({length:20}, (_,i)=>`S${i+1}`),
  ...Array.from({length:20}, (_,i)=>`D${i+1}`),
  ...Array.from({length:20}, (_,i)=>`T${i+1}`),
  "25", "BULL", "MISS"
];

async function apiRequest(path, options = {}, token = state.apiToken) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `API request failed (${response.status}).`);
  return data;
}

async function connectApi(token) {
  state.apiError = "";
  try {
    await apiRequest("/api/matches", { method: "GET" }, token);
    state.apiToken = token;
    sessionStorage.setItem("dartsbot_api_token", token);
    state.apiReady = true;
    render();
  } catch (error) {
    state.apiReady = false;
    state.apiError = error.message.includes("Unauthorised")
      ? "That token was not accepted. Check the API_TOKEN secret in Cloudflare."
      : error.message;
    render();
  }
}

function authPage() {
  return `<div class="app-shell"><main><section class="page-intro"><p class="eyebrow">PRIVATE PLAYER ACCESS</p><h1>Darts <span>Bot</span></h1><p class="muted">Enter your private API token to connect to your match records.</p></section><section class="info-panel" style="max-width:520px;margin:24px auto"><label for="api-token" style="display:block;margin-bottom:10px">Cloudflare API token</label><input id="api-token" type="password" autocomplete="off" placeholder="Paste your API token" style="width:100%;padding:14px;border-radius:10px;border:1px solid #555;background:#171717;color:#fff"><button class="primary-button full-width" data-action="connect-api" style="margin-top:14px">Connect to my records</button>${state.apiError ? `<p class="match-notice">${state.apiError}</p>` : ""}<p class="tiny muted">The token is kept only for this browser tab session. It is not included in the published website code. Never share it.</p></section></main></div>`;
}

async function saveCompletedMatch() {
  const m = state.match;
  if (!m || m.status !== "complete" || m.savedToDatabase || !state.apiReady) return;
  const legs = m.completedLegs.map((leg, i) => ({
    ...leg,
    playerFirstNineAverage: leg.playerFirstNineDarts ? leg.playerFirstNinePoints / leg.playerFirstNineDarts * 3 : 0,
    botFirstNineAverage: leg.botFirstNineDarts ? leg.botFirstNinePoints / leg.botFirstNineDarts * 3 : 0
  }));
  const payload = {
    id: m.id,
    playedAt: m.playedAt,
    game: m.game,
    bestOf: m.bestOf,
    playerLegs: m.playerLegs,
    botLegs: m.botLegs,
    opponent: m.opponent,
    dartSetupSnapshot: m.dartSetupSnapshot || null,
    legs
  };
  state.saveStatus = "Saving match to your records…";
  render();
  try {
    await apiRequest("/api/matches", { method: "POST", body: JSON.stringify(payload) });
    state.match.savedToDatabase = true;
    state.saveStatus = "Match saved to your records.";
  } catch (error) {
    state.saveStatus = `Match not saved: ${error.message}`;
  }
  render();
}

function setPage(page) {
  if(state.page==="match" && page!=="match" && state.botTimer){clearTimeout(state.botTimer);state.botTimer=null;}
  state.page = page; render();
  if (page === "history") loadMatchHistory();
  if (page === "ai") loadAiProfile();
  if (page === "library" || page === "play") loadLibrary();
  if (page === "training") loadJdcHistory();
  if (page === "match" && state.match?.currentLeg?.activeTurn === "bot" && !state.botTimer) botTurn();
}
function metric(value,label) { return `<article class="metric"><span class="metric-symbol">✦</span><strong>${value}</strong><small>${label}</small></article>`; }
function feature(icon,title,desc,page) { return `<button class="feature-card" data-action="${page}"><span>${icon}</span><b>${title}</b><small>${desc}</small></button>`; }
function featureRow(icon,title,desc,page) { return `<button class="feature-row" data-action="${page}"><span class="feature-row-icon">${icon}</span><span class="feature-row-copy"><b>${title}</b><small>${desc}</small></span><span class="feature-row-arrow">›</span></button>`; }

function dashboard() {
  return `<section class="welcome">
    <p class="eyebrow">YOUR GAME. YOUR PROGRESS.</p><h1>Ready to <span>throw?</span></h1>
    <p class="muted">Build consistency, challenge your rival and track every improvement.</p>
    <button class="hero-cta" data-action="play"><span class="hero-icon">◎</span><span><b>PLAY AGAINST BOT</b><small>Choose your opponent and start a match</small></span><span class="arrow">↗</span></button>
  </section>
  <section class="metric-grid dashboard-metric-grid">${metric("—","AVG")}${metric("—","FIRST 9 AVG.")}</section>
  <section class="section-block"><div class="section-heading"><h2>Your darts centre</h2><span class="muted">OVERVIEW</span></div>
  <div class="feature-list">${featureRow("✣","Training Centre","Practice and improve","training")}${featureRow("▥","Statistics","See your performance","stats")}${featureRow("◷","Match History","Review previous games","history")}${featureRow("✧","My AI Opponent","Your evolving rival","ai")}</div></section>`;
}

function levelCards() {
  return Object.entries(BOT_LEVELS).map(([level,p])=>`<button class="level-card ${state.level===Number(level)?"selected":""}" data-level="${level}">
    <span class="level-number">LEVEL ${level}</span><strong>${p.averageMin}–${p.averageMax}</strong><small>3-dart average</small><span class="checkout-rate">501 finish target · ${p.peakDarts} darts peak</span><small>Normal target up to ${p.normalMaxDarts} darts</small>
  </button>`).join("");
}

function playSetup() {
  return `<section class="page-intro"><p class="eyebrow">MATCH SETUP · STEP 1</p><h1>Choose your <span>opponent</span></h1><p class="muted">Choose your challenge before the match. Settings lock when play begins.</p></section>
  <div class="opponent-grid">
    <button class="opponent-card ${state.opponent==="standard"?"selected":""}" data-opponent="standard"><span class="large-symbol">◎</span><b>Standard Bot</b><small>Choose one of seven fixed difficulty levels.</small><span class="selection">${state.opponent==="standard"?"✓ SELECTED":"SELECT"}</span></button>
    <button class="opponent-card ${state.opponent==="personal"?"selected":""}" data-opponent="personal"><span class="large-symbol">✧</span><b>My AI Opponent</b><small>A personalised rival that adapts as match data builds.</small><span class="selection">${state.opponent==="personal"?"✓ SELECTED":"SELECT"}</span></button>
  </div>
  <section class="info-panel"><div class="section-heading"><h2>Your darts</h2><button class="text-button" data-action="library">Manage library ↗</button></div><label for="match-setup">Saved setup</label><select id="match-setup" class="history-filter"><option value="">No setup selected</option>${state.librarySetups.map(s=>`<option value="${s.id}" ${state.selectedSetupId===s.id?"selected":""}>${libEsc(s.name)}</option>`).join("")}</select><p class="tiny muted">The selected setup will be saved with this match.</p></section>
  ${state.opponent==="standard"?`<section class="section-block"><div class="section-heading"><h2>Select difficulty</h2><span class="muted">SEVEN LEVELS</span></div><div class="level-grid">${levelCards()}</div></section>`:
  `<section class="info-panel"><p class="eyebrow">PERSONALISED OPPONENT</p><h2>Built around your game.</h2><p class="muted">Adaptation begins after at least five completed matches. Learning weights: last 5 matches 50%, last 10 matches 30%, overall 20%. Target tolerance ±5%.</p><button class="text-button" data-action="ai">View AI details ↗</button></section>`}
  <section class="section-block setup-section"><p class="eyebrow">MATCH SETUP · STEP 2</p><h2>Choose your game</h2>
    <div class="segmented"><button class="${state.game===501?"active":""}" data-game="501">501</button><button class="${state.game===301?"active":""}" data-game="301">301</button></div>
    <h3>Match format</h3><div class="format-grid">${[5,7,9,11].map(n=>`<button class="format-card ${state.legs===n?"selected":""}" data-legs="${n}">Best of ${n}</button>`).join("")}</div>
    <div class="rules-row"><span>Checkout rules</span><b>Double out</b></div>
    <div class="rules-row"><label for="display-layout">Game display</label><select id="display-layout" class="history-filter"><option value="side-by-side" ${state.displayLayout==="side-by-side"?"selected":""}>Default</option><option value="small-scoreboard" ${state.displayLayout==="small-scoreboard"?"selected":""}>Small Scoreboard</option><option value="split-screen" ${state.displayLayout==="split-screen"?"selected":""}>Split Screen</option></select></div>
    <div class="rules-row"><label for="colour-theme">Colour scheme</label><select id="colour-theme" class="history-filter"><option value="gold" ${state.colourTheme==="gold"?"selected":""}>Classic gold</option><option value="blue" ${state.colourTheme==="blue"?"selected":""}>Charcoal &amp; blue</option></select></div>
    <div class="rules-row"><label for="bot-delay">Bot visit delay</label><select id="bot-delay" class="history-filter">${[3,6,9,12].map(n=>`<option value="${n}" ${state.botDelay===n?"selected":""}>${n} seconds</option>`).join("")}</select></div>
    <button class="primary-button full-width" data-action="start-match">Start match <span>→</span></button>
    <p class="tiny muted">Best of ${state.legs}: first to ${Math.ceil(state.legs/2)} legs wins.</p>
  </section>`;
}

function opponentName() {
  return state.match.opponent.type==="standard" ? `Standard Bot · Level ${state.match.opponent.level}` : "My AI Opponent · initial Level 3 baseline";
}
function activeLeg() { return state.match?.currentLeg; }
function playerLabel() { return "YOU"; }

function previewDartEntry() {
  const before=state.match.currentLeg.player.remaining;
  let remaining=before, checkout=false, bust=false;
  for(const code of state.dartSelections) {
    const dart=dartFromCode(code);
    const next=remaining-dart.score;
    if(next<0 || next===1 || (next===0 && !(dart.isDouble || dart.isBull))) { bust=true; break; }
    remaining=next;
    if(remaining===0) { checkout=true; break; }
  }
  return {before,remaining:bust?before:remaining,checkout,bust,ended:checkout||bust};
}
function dartBoardEntry() {
  const preview=previewDartEntry();
  const slots=[0,1,2].map(i=>`<button class="dart-slot ${state.dartSelections[i]?"filled":""}" data-clear-slot="${i}"><small>DART ${i+1}</small><strong>${state.dartSelections[i]||"—"}</strong></button>`).join("");
  const rows=Array.from({length:20},(_,i)=>i+1);
  const columns=[["S","SINGLE"],["D","DOUBLE"],["T","TREBLE"]];
  const canConfirm=state.dartSelections.length===3 || preview.ended;
  return `<div class="dart-board-entry"><div class="dart-slots">${slots}</div><div class="dart-target-grid">${columns.map(([prefix,label])=>`<div class="dart-target-column"><b>${label}</b>${rows.map(n=>`<button data-dart-code="${prefix}${n}" ${preview.ended?"disabled":""}>${n}</button>`).join("")}</div>`).join("")}</div><div class="bull-row"><button data-dart-code="25" ${preview.ended?"disabled":""}><b>25</b><small>OUTER BULL</small></button><button data-dart-code="BULL" ${preview.ended?"disabled":""}><b>50</b><small>INNER BULL</small></button><button data-dart-code="MISS" ${preview.ended?"disabled":""}><b>MISS</b><small>NO SCORE</small></button><button data-dart-code="MISS_DOUBLE" ${preview.ended?"disabled":""}><b>MISS D</b><small>MISSED DOUBLE</small></button></div><div class="score-entry-actions"><button class="secondary-button" data-action="clear-darts">Clear</button><button class="primary-button" data-action="submit-visit" ${canConfirm?"":"disabled"}>CONFIRM DARTS</button></div></div>`;
}
function dartFromCode(code) {
  if (code==="MISS") return {score:0};
  if (code==="MISS_DOUBLE") return {score:0,isDoubleAttempt:true};
  if (code==="BULL") return {score:50,isDouble:true,isBull:true};
  if (code==="25") return {score:25};
  const mult=code[0], n=Number(code.slice(1));
  if (!n || n<1 || n>20) throw new Error("Choose a valid dart for all three darts.");
  const factor=mult==="T"?3:mult==="D"?2:1;
  return {score:n*factor,isDouble:mult==="D",isTreble:mult==="T"};
}
function formatVisit(v) {
  if (v.bust) return "BUST";
  if (v.checkout) return "CHECKOUT";
  return `${v.pointsScored}`;
}
function visitsMarkup(visits, label) {
  if (!visits?.length) return `<p class="muted tiny">No visits yet.</p>`;
  return [...visits].slice(-5).reverse().map(v=>`<div class="visit-row"><span>${label}</span><b>${formatVisit(v)}</b><small>${v.before} → ${v.after}</small></div>`).join("");
}
function dartLabel(d) {
  if (d.isBull) return "BULL";
  if (d.score===25) return "25";
  if (d.isDouble) return `D${d.score/2}`;
  if (d.isTreble) return `T${d.score/3}`;
  return `S${d.score}`;
}
function checkoutSuggestion(remaining, selectedCodes=[]) {
  let score=remaining;
  for (const code of selectedCodes) {
    const dart=dartFromCode(code);
    score-=dart.score;
    if (score<2 && score!==0) return "NO CHECKOUT";
    if (score===0) return dart.isDouble ? "CHECKOUT" : "NO CHECKOUT";
  }
  const dartsLeft=3-selectedCodes.length;
  if (dartsLeft<1 || score<2 || score>170) return "NO CHECKOUT";
  const route=checkoutRoute(score,dartsLeft);
  return route ? route.map(dartLabel).join(" · ") : "NO CHECKOUT";
}
function firstNineTotals(visits=[]) {
  let darts=0, points=0;
  for (const visit of visits) {
    if (darts >= 9) break;
    const visitDarts = Math.max(0, Number(visit.dartsThrown ?? visit.darts?.length ?? 0));
    if (!visitDarts) continue;
    const includedDarts = Math.min(visitDarts, 9 - darts);
    const visitPoints = visit.bust ? 0 : Number(visit.pointsScored || 0);
    // Visits are recorded as complete turns; this also supports manually recorded checkouts.
    points += visitDarts > includedDarts ? visitPoints * (includedDarts / visitDarts) : visitPoints;
    darts += includedDarts;
  }
  return { darts, points, average: darts ? (points / darts) * 3 : 0 };
}
function pooledFirstNine(completedLegs, currentVisits, side) {
  const completedDarts = completedLegs.reduce((sum, leg) => sum + (leg[`${side}FirstNineDarts`] || 0), 0);
  const completedPoints = completedLegs.reduce((sum, leg) => sum + (leg[`${side}FirstNinePoints`] || 0), 0);
  const current = firstNineTotals(currentVisits);
  const darts = completedDarts + current.darts;
  const points = completedPoints + current.points;
  return darts ? (points / darts) * 3 : 0;
}

function currentMatchMarkup() {
  const m=state.match, leg=m.currentLeg;
  const dartPreview=previewDartEntry();
  const livePlayerRemaining=dartPreview.bust?leg.player.remaining:dartPreview.remaining;
  // Once a player reaches a finishable score, use individual darts automatically.
  if (leg.player.remaining <= 170 && state.entryMode === "total") state.entryMode = "darts";
  const playerAvg=threeDartAverage(leg.player);
  const botAvg=leg.botDarts ? (leg.botPoints/leg.botDarts)*3 : 0;
  const playerFirstNine=firstNineTotals(leg.player.visits);
  const botFirstNine=firstNineTotals(leg.botVisits);
  const completedPlayerDarts=m.completedLegs.reduce((n,l)=>n+(l.playerDarts||0),0);
  const completedPlayerPoints=m.completedLegs.reduce((n,l)=>n+(l.playerPoints||0),0);
  const completedBotDarts=m.completedLegs.reduce((n,l)=>n+(l.botDarts||0),0);
  const completedBotPoints=m.completedLegs.reduce((n,l)=>n+(l.botPoints||0),0);
  const playerMatchAvg=(completedPlayerDarts+leg.player.dartsThrown)?((completedPlayerPoints+leg.player.pointsScored)/(completedPlayerDarts+leg.player.dartsThrown))*3:0;
  const botMatchAvg=(completedBotDarts+leg.botDarts)?((completedBotPoints+leg.botPoints)/(completedBotDarts+leg.botDarts))*3:0;
  const playerMatchFirstNine=pooledFirstNine(m.completedLegs,leg.player.visits,"player");
  const botMatchFirstNine=pooledFirstNine(m.completedLegs,leg.botVisits,"bot");
  const lastPlayer=leg.playerVisits[leg.playerVisits.length - 1];
  const lastBot=leg.botVisits[leg.botVisits.length - 1];
  const checkout=checkoutSuggestion(leg.player.remaining,state.entryMode==="darts"?state.dartSelections:[]);
  const modeToggle=`<div class="entry-mode-switch"><button class="${state.entryMode==="total"?"active":""}" data-mode="total">Total score</button><button class="${state.entryMode==="darts"?"active":""}" data-mode="darts">Individual darts</button></div>`;
  const totalEntry=`<div class="total-entry"><div class="total-score-display">${state.scoreInput||"0"}</div><div class="number-pad">${["1","2","3","4","5","6","7","8","9","back","0"].map(k=>`<button data-key="${k}">${k==="back"?"DEL":k}</button>`).join("")}<button class="primary-button confirm-score" data-action="confirm-total">CONFIRM SCORE</button></div></div>`;
  const dartEntry=dartBoardEntry();
  const checkoutDialog=state.checkoutModal?`<div class="checkout-modal-backdrop"><section class="checkout-modal" role="dialog" aria-modal="true"><h2>Checkout recorded</h2><p>You entered ${leg.player.remaining} to finish. How many darts did you use?</p><div class="choice-row">${[1,2,3].map(n=>`<button class="${state.checkoutDarts===n?"selected":""}" data-checkout-darts="${n}">${n} ${n===1?"dart":"darts"}</button>`).join("")}</div><p>How many darts did you throw at a double?</p><div class="choice-row">${[1,2,3].map(n=>`<button class="${state.checkoutAttempts===n?"selected":""}" data-checkout-attempts="${n}">${n}</button>`).join("")}</div><div class="score-entry-actions"><button class="secondary-button" data-action="cancel-checkout">Cancel</button><button class="primary-button" data-action="record-checkout">Confirm checkout</button></div></section></div>`:"";
  return `<div class="landscape-match-layout ${state.displayLayout==="side-by-side"?"layout-side-by-side":state.displayLayout==="small-scoreboard"?"layout-small-scoreboard":state.displayLayout==="split-screen"?"layout-split-screen":""}"><section class="match-header-strip"><span class="best-of-label">BEST OF ${m.bestOf}</span><div><strong>YOU ${m.playerLegs} – ${m.botLegs} BOT</strong></div><span class="leg-count-label">LEG ${m.completedLegs.length+1}</span></section>
  <div class="live-score-grid reference-score-grid">
    <article class="live-player is-throwing is-active"><div class="live-player-heading"><small>YOU</small><span class="visit-counter">VISIT ${leg.playerVisits.length+1}</span></div><strong>${state.entryMode==="darts"?(dartPreview.checkout?"0":livePlayerRemaining):leg.player.remaining}</strong><div class="reference-average"><div class="average-metric"><span>LEG AVG</span><b>${playerAvg.toFixed(2)}</b></div><div class="average-metric"><span>LEG FIRST 9</span><b>${playerFirstNine.average.toFixed(2)}</b></div><div class="average-metric"><span>MATCH AVG</span><b>${playerMatchAvg.toFixed(2)}</b></div><div class="average-metric"><span>MATCH FIRST 9</span><b>${playerMatchFirstNine.toFixed(2)}</b></div></div></article>
    <article class="live-player bot-player"><div class="live-player-heading"><small>DART BOT</small><span class="visit-counter">VISIT ${leg.botVisits.length+1}</span></div><strong>${leg.botRemaining}</strong><div class="reference-average"><div class="average-metric"><span>LEG AVG</span><b>${botAvg.toFixed(2)}</b></div><div class="average-metric"><span>LEG FIRST 9</span><b>${botFirstNine.average.toFixed(2)}</b></div><div class="average-metric"><span>MATCH AVG</span><b>${botMatchAvg.toFixed(2)}</b></div><div class="average-metric"><span>MATCH FIRST 9</span><b>${botMatchFirstNine.toFixed(2)}</b></div></div></article>
  </div>
  <div class="small-scoreboard-table" role="table" aria-label="Match scoreboard">
    <div class="small-scoreboard-row small-scoreboard-head" role="row">
      <span role="columnheader">PLAYER</span><span role="columnheader">SCORE</span><span role="columnheader">LEGS</span><span role="columnheader">LEG AVG</span><span role="columnheader">LEG FIRST 9</span><span role="columnheader">MATCH AVG</span><span role="columnheader">MATCH FIRST 9</span><span role="columnheader">VISIT</span>
    </div>
    <div class="small-scoreboard-row is-active" role="row">
      <span class="small-player-name" role="cell">YOU</span><strong class="small-remaining-score" role="cell">${state.entryMode==="darts"?(dartPreview.checkout?"0":livePlayerRemaining):leg.player.remaining}</strong><strong role="cell">${m.playerLegs}</strong><strong role="cell">${playerAvg.toFixed(2)}</strong><strong role="cell">${playerFirstNine.average.toFixed(2)}</strong><strong role="cell">${playerMatchAvg.toFixed(2)}</strong><strong role="cell">${playerMatchFirstNine.toFixed(2)}</strong><span role="cell">${leg.playerVisits.length+1}</span>
    </div>
    <div class="small-scoreboard-row" role="row">
      <span class="small-player-name" role="cell">DART BOT</span><strong class="small-remaining-score" role="cell">${leg.botRemaining}</strong><strong role="cell">${m.botLegs}</strong><strong role="cell">${botAvg.toFixed(2)}</strong><strong role="cell">${botFirstNine.average.toFixed(2)}</strong><strong role="cell">${botMatchAvg.toFixed(2)}</strong><strong role="cell">${botMatchFirstNine.toFixed(2)}</strong><span role="cell">${leg.botVisits.length+1}</span>
    </div>
  </div>
  <section class="checkout-panel"><small>CHECKOUT</small><strong>${checkout}</strong></section>
  <p class="tiny muted turn-status">${leg.activeTurn==="bot"?"BOT TO THROW":"YOUR TURN"}</p>
  <section class="score-entry-panel reference-entry-panel"><div class="section-heading"><h2>SCORE ENTRY</h2><button class="score-undo-icon" type="button" data-action="undo" aria-label="Undo last visit" title="Undo last visit">↶</button></div>
    ${modeToggle}
    ${state.entryMode==="total"?totalEntry:dartEntry}
    <p class="tiny muted">At 170 or below, scoring switches automatically to individual darts. A dart counts as a double attempt only when a one-dart checkout was available before it was thrown. Use MISS D for a zero-score missed double.</p>
  </section>
  ${state.notice?`<div class="match-notice">${state.notice}</div>`:""}
  <section class="info-panel"><div class="section-heading"><h2>Recent visits</h2></div>
    <div class="visit-columns"><div><h3>You</h3>${visitsMarkup(leg.playerVisits,"YOU")}</div><div><h3>Bot</h3>${visitsMarkup(leg.botVisits,"BOT")}</div></div>
  </section>
  <button class="secondary-button full-width landscape-end-match" data-action="abandon-match">End match</button>${checkoutDialog}</div>`;
}

function matchSideStats(legs, side) {
  const isPlayer = side === "player";
  const visits = legs.flatMap(leg => isPlayer
    ? (leg.playerVisits || leg.player?.visits || [])
    : (leg.botVisits || leg.bot?.visits || []));
  const darts = legs.reduce((n, leg) => n + Number(leg[isPlayer ? "playerDarts" : "botDarts"] || 0), 0);
  const points = legs.reduce((n, leg) => n + Number(leg[isPlayer ? "playerPoints" : "botPoints"] || 0), 0);
  const first9Darts = legs.reduce((n, leg) => n + Number(leg[isPlayer ? "playerFirstNineDarts" : "botFirstNineDarts"] || 0), 0);
  const first9Points = legs.reduce((n, leg) => n + Number(leg[isPlayer ? "playerFirstNinePoints" : "botFirstNinePoints"] || 0), 0);
  const checkouts = visits.filter(v => v.checkout);
  const checkoutAttempts = visits.reduce((total,v)=>total + Number(v.manualCheckout ? (v.checkoutAttempts || 0) : (v.checkoutAttempts ?? (v.darts || []).filter(d=>d.isDouble || d.isBull || d.isDoubleAttempt).length)),0);
  const checkoutRate = checkoutAttempts ? checkouts.length / checkoutAttempts * 100 : null;
  const highestFinish = checkouts.reduce((best, v) => Math.max(best, Number(v.before) || 0), 0);
  const highestScore = visits.filter(v => !v.bust).reduce((best, v) => Math.max(best, Number(v.pointsScored) || 0), 0);
  const legDarts = legs.map(leg => Number(leg[isPlayer ? "playerDarts" : "botDarts"] || 0)).filter(n => n > 0);
  return {
    average: darts ? points / darts * 3 : 0,
    first9: first9Darts ? first9Points / first9Darts * 3 : 0,
    checkoutRate, checkouts: checkouts.length, checkoutAttempts,
    highestFinish, highestScore,
    bestLeg: legDarts.length ? Math.min(...legDarts) : 0,
    worstLeg: legDarts.length ? Math.max(...legDarts) : 0
  };
}
function performanceComparison(legs) {
  const player = matchSideStats(legs, "player");
  const bot = matchSideStats(legs, "bot");
  const rows = [
    [player.average.toFixed(2), "3-DART AVERAGE", bot.average.toFixed(2)],
    [player.first9.toFixed(2), "FIRST 9 AVG.", bot.first9.toFixed(2)],
    [player.checkoutRate === null ? "—" : `${player.checkoutRate.toFixed(2)}%`, "CHECKOUT RATE", bot.checkoutRate === null ? "—" : `${bot.checkoutRate.toFixed(2)}%`],
    [`${player.checkouts} / ${player.checkoutAttempts}`, "CHECKOUTS", `${bot.checkouts} / ${bot.checkoutAttempts}`],
    [String(player.highestFinish || "—"), "HIGHEST FINISH", String(bot.highestFinish || "—")],
    [String(player.highestScore || "—"), "HIGHEST SCORE", String(bot.highestScore || "—")],
    [player.bestLeg ? `${player.bestLeg} DARTS` : "—", "BEST LEG", bot.bestLeg ? `${bot.bestLeg} DARTS` : "—"],
    [player.worstLeg ? `${player.worstLeg} DARTS` : "—", "WORST LEG", bot.worstLeg ? `${bot.worstLeg} DARTS` : "—"]
  ];
  return `<section class="info-panel performance-panel"><div class="section-heading"><h2>Performance overview</h2><span class="muted">YOU vs BOT</span></div><div class="comparison-grid">${rows.map(([left,label,right]) => `<div class="comparison-value player-value">${left}</div><div class="comparison-label">${label}</div><div class="comparison-value bot-value">${right}</div>`).join("")}</div><p class="tiny muted comparison-note">Checkout rate is successful checkouts divided by recorded darts thrown at a double. Use MISS D when you miss a double; ordinary misses are not counted as double attempts.</p></section>`;
}
function legReviewMarkup(legs, compact = false) {
  return `<section class="info-panel"><div class="section-heading"><h2>Leg breakdown</h2><span class="muted">${legs.length} LEGS</span></div>${legs.map((leg,i) => {
    const playerVisits = leg.playerVisits || leg.player?.visits || [];
    const botVisits = leg.botVisits || leg.bot?.visits || [];
    const visitRows = (items, who) => items.map((v,j) => `<div class="review-visit"><span class="review-visit-number">${who} · ${j+1}</span><b class="review-visit-score">${v.bust ? "BUST" : v.checkout ? "CHECKOUT" : Number(v.pointsScored || 0)}</b><small>${v.before ?? "—"} → ${v.after ?? "—"}${v.darts?.length ? ` · ${v.darts.map(d => d.isBull ? "BULL" : d.isDouble ? `D${d.score/2}` : d.isTreble ? `T${d.score/3}` : d.score===25 ? "25" : `S${d.score}`).join(" / ")}` : v.manualCheckout ? ` · ${v.checkoutDarts} darts to finish` : ""}</small></div>`).join("");
    return `<details class="review-leg" ${i===0 ? "open" : ""}><summary><b>Leg ${i+1} · ${leg.winner === "player" ? "You won" : "Bot won"}</b><span>${leg.playerDarts || 0} – ${leg.botDarts || 0} darts</span><i>⌄</i></summary><div class="review-leg-stats"><span>Your avg <b>${Number(leg.playerAverage || 0).toFixed(2)}</b></span><span>Bot avg <b>${Number(leg.botAverage || 0).toFixed(2)}</b></span><span>Your first 9 <b>${(leg.playerFirstNineDarts ? Number(leg.playerFirstNinePoints || 0) / Number(leg.playerFirstNineDarts) * 3 : 0).toFixed(2)}</b></span><span>Bot first 9 <b>${(leg.botFirstNineDarts ? Number(leg.botFirstNinePoints || 0) / Number(leg.botFirstNineDarts) * 3 : 0).toFixed(2)}</b></span></div><div class="review-side"><h3>You</h3>${visitRows(playerVisits,"You") || `<p class="tiny muted">No visit detail recorded.</p>`}</div><div class="review-side"><h3>Bot</h3>${visitRows(botVisits,"Bot") || `<p class="tiny muted">No visit detail recorded.</p>`}</div></details>`;
  }).join("")}</section>`;
}
function matchSummary() {
  const m = state.match;
  const won = m.playerLegs > m.botLegs;
  const opponent = opponentName();
  const legs = m.completedLegs || [];
  return `<style>${matchReviewStyles()}</style><section class="page-intro"><p class="eyebrow">MATCH COMPLETE</p><h1>${won ? "You won" : "Bot won"} <span>the match</span></h1><p class="muted">${opponent} · ${m.game} · Best of ${m.bestOf} · ${matchDate(m.playedAt)}</p></section><section class="match-result review-result"><div><small>FINAL SCORE</small><strong>${m.playerLegs} – ${m.botLegs}</strong></div><div class="review-result-names"><span>YOU</span><span>BOT</span></div></section>${setupDetailsMarkup(m.dartSetupSnapshot)}${performanceComparison(legs)}${legReviewMarkup(legs)}<section class="info-panel" aria-live="polite"><h2>Match record</h2><p class="muted">${state.saveStatus || (m.savedToDatabase ? "Match saved to your records." : "Saving match to your records…")}</p>${!m.savedToDatabase && state.saveStatus.startsWith("Match not saved:") ? `<button class="secondary-button full-width" data-action="retry-save">Retry saving match</button>` : ""}</section><button class="primary-button full-width" data-action="new-match">New match</button><button class="secondary-button full-width" data-action="dashboard">Dashboard</button>`;
}
function matchReviewStyles() {
  return `.review-result{display:flex;align-items:center;justify-content:space-between}.review-result>div:first-child strong{font-size:2.3rem}.review-result-names{display:flex;gap:32px;color:#aeb4c2;font-size:.75rem;font-weight:800}.performance-panel{margin-top:14px}.comparison-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(112px,1.35fr) minmax(0,1fr);align-items:center;gap:7px 8px;margin-top:18px}.comparison-value{font-weight:800;font-size:clamp(.92rem,2.5vw,1.2rem);font-variant-numeric:tabular-nums;white-space:nowrap}.player-value{text-align:right;color:#d9b34b}.bot-value{text-align:left;color:#f4f4f4}.comparison-label{background:#30343a;color:#f1f2f4;text-align:center;border-radius:5px;padding:5px 3px;font-size:clamp(.57rem,1.5vw,.7rem);font-weight:800;letter-spacing:.025em}.comparison-note{margin:16px 0 0}.review-leg{border-top:1px solid #34383f;padding:14px 0}.review-leg summary{display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;list-style:none}.review-leg summary::-webkit-details-marker{display:none}.review-leg summary span{color:#d8b04b;font-weight:700;font-size:.82rem}.review-leg summary i{color:#d8b04b;font-style:normal}.review-leg-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 16px;color:#aeb4c2;margin:14px 0}.review-leg-stats b{color:#fff;margin-left:5px;font-variant-numeric:tabular-nums}.review-side h3{font-size:.82rem;margin:15px 0 6px;color:#d8b04b}.review-visit{display:grid;grid-template-columns:minmax(65px,.8fr) 90px minmax(0,2fr);align-items:center;gap:8px;padding:8px 0;border-top:1px solid #292d32}.review-visit-number{font-size:.78rem;color:#aeb4c2}.review-visit-score{font-size:.9rem;color:#fff}.review-visit small{font-size:.72rem;color:#aeb4c2;text-align:right;overflow-wrap:anywhere}@media(max-width:430px){.comparison-grid{grid-template-columns:minmax(0,1fr) minmax(100px,1.45fr) minmax(0,1fr);gap:6px 5px}.comparison-value{font-size:.85rem}.comparison-label{font-size:.55rem}.review-visit{grid-template-columns:62px 74px minmax(0,1fr);gap:5px}.review-visit small{font-size:.66rem}}`;
}


async function loadMatchHistory() {
  state.historyLoading = true;
  state.historyError = "";
  render();
  try {
    const data = await apiRequest("/api/matches");
    state.historyMatches = data.matches || [];
    state.historyVisible = 5;
  } catch (error) {
    state.historyError = error.message;
  } finally {
    state.historyLoading = false;
    render();
  }
}

function monthLabel(value) {
  const [year, month] = value.split("-");
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}
function matchDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function historyPage() {
  const months = [...new Set(state.historyMatches.map(m => String(m.played_at || "").slice(0, 7)).filter(v => /^\d{4}-\d{2}$/.test(v)))];
  const filtered = state.historyMatches.filter(m => state.historyMonth === "all" || String(m.played_at || "").startsWith(state.historyMonth));
  const shown = filtered.slice(0, state.historyVisible);
  return `<style>
    .history-panel{margin-top:28px}.history-filter{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:18px 0}.history-filter label{color:#aeb4c2;font-size:.9rem}.history-filter select{background:#17191d;color:#fff;border:1px solid #383c43;border-radius:9px;padding:11px 14px;min-width:180px}
    .history-list{display:grid;gap:9px;margin:16px 0}.history-match-row{display:flex;align-items:center;gap:13px;width:100%;text-align:left;padding:14px;background:#111316;border:1px solid #30343a;border-radius:12px;color:#f5f5f5;cursor:pointer}.history-match-row:hover{border-color:#c79b35}.history-result{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;font-weight:800}.history-result.win{background:#263a2c;color:#8bd19b}.history-result.loss{background:#3a2929;color:#e6a0a0}.history-match-main{display:grid;gap:4px;flex:1;min-width:0}.history-match-main small{color:#9ba3b2;font-size:.78rem}.history-match-row>strong{white-space:nowrap}.history-chevron{color:#d7ad4b;font-size:1.5rem}
    .review-leg{border-top:1px solid #34383f;padding:14px 0}.review-leg summary{display:flex;justify-content:space-between;gap:12px;cursor:pointer;list-style:none}.review-leg summary::-webkit-details-marker{display:none}.review-leg summary span{color:#d8b04b;font-weight:700}.review-leg-stats{display:flex;gap:24px;flex-wrap:wrap;color:#aeb4c2;margin:12px 0}.review-leg-stats b{color:#fff;margin-left:5px}.review-leg h3{font-size:.9rem;margin:16px 0 6px;color:#d8b04b}
  </style><section class="page-intro"><p class="eyebrow">DARTS BOT</p><h1>Match <span>History</span></h1><p class="muted">Every match, every leg and every improvement.</p></section>
    <section class="info-panel history-panel">
      <div class="section-heading"><h2>Your match history</h2><span class="muted">${filtered.length} MATCHES</span></div>
      <div class="history-filter"><label for="history-month">Filter by month</label><select id="history-month"><option value="all" ${state.historyMonth==="all"?"selected":""}>All matches</option>${months.map(m=>`<option value="${m}" ${state.historyMonth===m?"selected":""}>${monthLabel(m)}</option>`).join("")}</select></div>
      ${state.historyLoading ? `<p class="muted">Loading your matches…</p>` : ""}
      ${state.historyError ? `<p class="match-notice">Couldn't load match history: ${state.historyError}</p><button class="secondary-button" data-action="refresh-history">Try again</button>` : ""}
      ${!state.historyLoading && !state.historyError && !shown.length ? `<p class="muted">No saved matches${state.historyMonth==="all"?" yet":` for ${monthLabel(state.historyMonth)}`}.</p>` : ""}
      <div class="history-list">${shown.map(m => {
        const won = Number(m.player_legs) > Number(m.bot_legs);
        const opponent = m.opponent_type === "standard" ? `Standard Bot${m.bot_level ? ` · Level ${m.bot_level}` : ""}` : "My AI Opponent";
        const snap=setupSnapshot(m.dart_setup_snapshot ?? m.dartSetupSnapshot);
        return `<button class="history-match-row" data-match-id="${m.id}"><span class="history-result ${won?"win":"loss"}">${won?"W":"L"}</span><span class="history-match-main"><b>${opponent}</b><small>${matchDate(m.played_at)} · ${m.game} · Best of ${m.best_of}${snap?.name ? ` · ${libEsc(snap.name)}` : ""}</small></span><strong>${m.player_legs}–${m.bot_legs}</strong><span class="history-chevron">›</span></button>`;
      }).join("")}</div>
      ${shown.length < filtered.length ? `<button class="secondary-button full-width" data-action="load-more-history">Load more matches</button>` : ""}
      <p class="tiny muted">Showing the latest ${shown.length} of ${filtered.length} matching records. History currently retrieves up to 100 matches.</p>
    </section>`;
}
async function openMatchReview(id) {
  state.reviewLoading = true;
  state.selectedHistoryMatch = null;
  render();
  try {
    const data = await apiRequest(`/api/matches/${encodeURIComponent(id)}`);
    state.selectedHistoryMatch = data.match;
    state.page = "review";
  } catch (error) {
    state.historyError = error.message;
    state.page = "history";
  } finally {
    state.reviewLoading = false;
    render();
  }
}
function matchReviewPage() {
  const m = state.selectedHistoryMatch;
  if (!m) return `<section class="page-intro"><h1>Match <span>Review</span></h1><p class="muted">Loading match details…</p></section>`;
  const won = Number(m.playerLegs) > Number(m.botLegs);
  const opponent = m.opponent?.type === "standard" ? `Standard Bot · Level ${m.opponent.level || 3}` : "My AI Opponent";
  const legs = m.legs || [];
  return `<style>${matchReviewStyles()}</style><button class="secondary-button review-back-top" data-action="back-history">← BACK TO MATCH HISTORY</button><section class="page-intro"><p class="eyebrow">MATCH REVIEW · ${matchDate(m.playedAt)}</p><h1>${won ? "You won" : "Bot won"} <span>the match</span></h1><p class="muted">${opponent} · ${m.game} · Best of ${m.bestOf}</p></section><section class="match-result review-result"><div><small>FINAL SCORE</small><strong>${m.playerLegs} – ${m.botLegs}</strong></div><div class="review-result-names"><span>YOU</span><span>BOT</span></div></section>${setupDetailsMarkup(m.dartSetupSnapshot ?? m.dart_setup_snapshot)}${performanceComparison(legs)}${legReviewMarkup(legs)}<button class="secondary-button full-width" data-action="back-history">Back to Match History</button>`;
}


const JDC_GRADES = [
  { name: "White", min: 0, max: 149, colour: "#d9d9d9", text: "#111111" },
  { name: "Purple", min: 150, max: 299, colour: "#b52b91", text: "#ffffff" },
  { name: "Yellow", min: 300, max: 449, colour: "#e6c51a", text: "#111111" },
  { name: "Green", min: 450, max: 599, colour: "#35b77a", text: "#071b12" },
  { name: "Blue", min: 600, max: 699, colour: "#3186e8", text: "#ffffff" },
  { name: "Red", min: 700, max: 849, colour: "#e33b32", text: "#ffffff" },
  { name: "Black", min: 850, max: 1249, colour: "#242424", text: "#ffffff" },
  { name: "Gold", min: 1250, max: Infinity, colour: "#e5ad22", text: "#17120a" }
];

function jdcPlan() {
  const plan = [];
  for (let n = 10; n <= 15; n++) {
    for (let d = 1; d <= 3; d++) plan.push({
      stage: "Shanghai 10–15", section: "Shanghai 10-15",
      targetNumber: n, targetType: "shanghai", dartPosition: d
    });
  }
  for (let n = 1; n <= 20; n++) plan.push({
    stage: "Doubles 1–20 + Bull", section: "Doubles and Bull",
    targetNumber: n, targetType: "double", dartPosition: 1
  });
  plan.push({
    stage: "Doubles 1–20 + Bull", section: "Doubles and Bull",
    targetNumber: 25, targetType: "bull", dartPosition: 1
  });
  for (let n = 15; n <= 20; n++) {
    for (let d = 1; d <= 3; d++) plan.push({
      stage: "Shanghai 15–20", section: "Shanghai 15-20",
      targetNumber: n, targetType: "shanghai", dartPosition: d
    });
  }
  return plan;
}

function jdcGrade(score) {
  return JDC_GRADES.find(g => score >= g.min && score <= g.max) || JDC_GRADES[0];
}

function startJdc() {
  state.jdc = {
    id: `jdc_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,
    startedAt: new Date().toISOString(),
    plan: jdcPlan(),
    darts: [],
    cursor: 0,
    selections: [],
    visits: []
  };
  state.jdcError = "";
  state.jdcSaving = false;
  render();
}

function jdcVisitSize(target) {
  // The official doubles-and-bull section is entered in three-dart visits too.
  return 3;
}

function jdcSelectDart(position, choice) {
  const j = state.jdc;
  if (!j || j.cursor >= j.plan.length || state.jdcSaving) return;
  const target = j.plan[j.cursor + position];
  const size = jdcVisitSize(j.plan[j.cursor]);
  if (position < 0 || position >= size || !target) return;
  j.selections[position] = choice;
  render();
}

function jdcConfirmVisit() {
  const j = state.jdc;
  if (!j || j.cursor >= j.plan.length || state.jdcSaving) return;
  const firstTarget = j.plan[j.cursor];
  const size = jdcVisitSize(firstTarget);
  if (j.selections.length !== size || j.selections.some(x => !x)) return;

  const visitNumber = j.visits.length + 1;
  const added = [];
  for (let i = 0; i < size; i++) {
    const target = j.plan[j.cursor + i];
    const choice = j.selections[i];
    let score = 0, segment = "MISS", multiplier = 0, outcome = "miss";

    if (target.targetType === "shanghai") {
      if (["S", "D", "T"].includes(choice)) {
        multiplier = choice === "T" ? 3 : choice === "D" ? 2 : 1;
        score = target.targetNumber * multiplier;
        segment = `${choice}${target.targetNumber}`;
        outcome = "hit";
      }
    } else if (target.targetType === "double" && choice === "HIT") {
      score = 50;
      multiplier = 2;
      segment = `D${target.targetNumber}`;
      outcome = "hit";
    } else if (target.targetType === "bull" && choice === "HIT") {
      score = 100;
      multiplier = 2;
      segment = "BULL";
      outcome = "hit";
    }

    added.push({
      dartNumber: j.cursor + i + 1,
      visitNumber,
      targetNumber: target.targetNumber,
      targetType: target.targetType,
      targetSegment: target.targetType === "shanghai" ? target.targetNumber : segment,
      dartPosition: i + 1,
      segment,
      multiplier,
      score,
      outcome,
      sectionName: target.section,
      recordedAt: new Date().toISOString()
    });
  }

  j.darts.push(...added);
  j.visits.push({ count: size, sectionName: firstTarget.section, targetNumbers: j.plan.slice(j.cursor,j.cursor+size).map(t=>t.targetNumber) });
  j.cursor += size;
  j.selections = [];
  render();
}

function jdcUndoVisit() {
  const j = state.jdc;
  if (!j || !j.visits.length || state.jdcSaving) return;
  const previous = j.visits.pop();
  j.darts.splice(-previous.count, previous.count);
  j.cursor -= previous.count;
  j.selections = [];
  render();
}


function jdcSummary() {
  const j = state.jdc;
  const darts = j.darts;
  let shanghaiBonus1 = 0, shanghaiBonus2 = 0;
  const visits = new Map();
  for (const d of darts) {
    if (d.targetType !== "shanghai") continue;
    const key = `${d.sectionName}:${d.targetNumber}`;
    if (!visits.has(key)) visits.set(key, []);
    visits.get(key).push(d.segment);
  }
  for (const [key, segments] of visits) {
    if (segments.length === 3) {
      const n = key.startsWith("Shanghai 10") ? 1 : 2;
      if (["S", "D", "T"].every(prefix => segments.includes(prefix + Number(key.split(":")[1]))) ) {
        if (n === 1) shanghaiBonus1 += 100;
        else shanghaiBonus2 += 100;
      }
    }
  }
  const sectionScore = name => darts
    .filter(d => d.sectionName === name)
    .reduce((sum, d) => sum + d.score, 0);
  const score1 = sectionScore("Shanghai 10-15") + shanghaiBonus1;
  const score2 = sectionScore("Doubles and Bull");
  const score3 = sectionScore("Shanghai 15-20") + shanghaiBonus2;
  const total = score1 + score2 + score3;
  const hits = darts.filter(d => d.outcome === "hit").length;
  return {
    score1, score2, score3, total, hits,
    shanghaiBonus1, shanghaiBonus2,
    grade: jdcGrade(total)
  };
}

async function saveJdcSession() {
  const j = state.jdc;
  if (!j || j.cursor !== j.plan.length || state.jdcSaving) return;
  state.jdcSaving = true;
  state.jdcError = "";
  render();
  const summary = jdcSummary();
  const completedAt = new Date().toISOString();
  const durationSeconds = Math.max(0, Math.round(
    (Date.parse(completedAt) - Date.parse(j.startedAt)) / 1000
  ));
  const payload = {
    session: {
      id: j.id,
      playedAt: completedAt,
      gameType: "jdc",
      dartSetupSnapshot: selectedSetup()
        ? JSON.parse(JSON.stringify({
            id: selectedSetup().id,
            name: selectedSetup().name,
            ...(selectedSetup().setup_data || {})
          }))
        : null,
      results: {
        totalScore: summary.total,
        grade: summary.grade.name,
        sectionScores: {
          shanghai10to15: summary.score1,
          doublesAndBull: summary.score2,
          shanghai15to20: summary.score3
        },
        shanghaiBonuses: summary.shanghaiBonus1 + summary.shanghaiBonus2
      }
    },
    metadata: {
      status: "completed",
      difficulty: "official",
      settings: { routine: "official_57_dart_jdc" },
      startedAt: j.startedAt,
      completedAt,
      durationSeconds,
      dartsThrown: 57,
      hits: summary.hits,
      accuracy: Math.round(summary.hits / 57 * 10000) / 100
    },
    darts: j.darts,
    gameData: {
      jdc: {
        mode: "official",
        officialScore: summary.total,
        officialGrade: summary.grade.name,
        customScore: null,
        dartsThrown: 57,
        sections: [
          {
            sectionName: "Shanghai 10-15",
            sectionOrder: 1,
            sectionScore: summary.score1,
            shanghaiBonuses: summary.shanghaiBonus1 / 100
          },
          {
            sectionName: "Doubles and Bull",
            sectionOrder: 2,
            sectionScore: summary.score2,
            shanghaiBonuses: 0
          },
          {
            sectionName: "Shanghai 15-20",
            sectionOrder: 3,
            sectionScore: summary.score3,
            shanghaiBonuses: summary.shanghaiBonus2 / 100
          }
        ]
      }
    }
  };
  try {
    await apiRequest("/api/training/sessions", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    state.jdc.saved = true;
    state.jdc.completedAt = completedAt;
    await loadJdcHistory();
  } catch (error) {
    state.jdcError = `Could not save your JDC result: ${error.message}`;
  }
  state.jdcSaving = false;
  render();
}

async function loadJdcHistory() {
  try {
    state.jdcHistoryLoading = true;
    const data = await apiRequest("/api/training/sessions?gameType=jdc&limit=100");
    state.jdcHistory = data.sessions || [];
  } catch (error) {
    state.jdcError = error.message;
  }
  state.jdcHistoryLoading = false;
  if (state.page === "training" || state.page === "jdc") render();
}

function jdcGradeBadge(grade) {
  const g = JDC_GRADES.find(x => x.name === grade) || JDC_GRADES[0];
  return `<span class="jdc-grade" style="background:${g.colour};color:${g.text}">${g.name.toUpperCase()}</span>`;
}

function jdcHistoryMarkup() {
  const rows = state.jdcHistory.map(row => {
    const result = row.results || {};
    const grade = result.grade || "—";
    const date = row.played_at ? new Date(row.played_at).toLocaleDateString("en-GB") : "—";
    return `<div class="jdc-history-row"><div><b>${date}</b><small>${grade} grade</small></div><strong>${Number(result.totalScore || 0)} <span>PTS</span></strong></div>`;
  }).join("");
  const best = state.jdcHistory.reduce((max, row) =>
    Math.max(max, Number(row.results?.totalScore || 0)), 0);
  const bestGrade = best ? jdcGrade(best).name : "—";
  return `<section class="jdc-history"><div class="section-heading"><h2>Previous attempts</h2><span class="muted">${state.jdcHistory.length} SAVED</span></div>
    <div class="jdc-personal-best"><div><small>PERSONAL BEST</small><strong>${best || "—"}</strong></div><div><small>BEST GRADE</small><strong>${bestGrade}</strong></div></div>
    ${state.jdcHistoryLoading ? '<p class="muted">Loading attempts…</p>' : rows || '<p class="muted">Your completed JDC attempts will appear here.</p>'}
  </section>`;
}

function jdcLandingPage() {
  return `<section class="page-intro"><p class="eyebrow">TRAINING CENTRE</p><h1>Training <span>Games</span></h1><p class="muted">Choose a training game to view its details.</p></section>
    <section class="training-game-menu">
      <button class="training-game-tile" data-action="training-jdc-details">
        <span class="training-game-icon">◎</span>
        <span class="training-game-name">JDC Challenge</span>
        <span class="training-game-arrow">›</span>
      </button>
    
      <button class="training-game-tile" data-action="training-doubles-details"><span class="training-game-icon">◎</span><span class="training-game-name">Doubles Practice</span><span class="training-game-arrow">›</span></button></section>`;
}

function jdcDetailsPage() {
  return `<section class="page-intro"><p class="eyebrow">TRAINING CENTRE · OFFICIAL ASSESSMENT</p><h1>JDC <span>Challenge</span></h1><p class="muted">The official 57-dart routine. Record every dart, earn your grade and track your progress.</p></section>
    <section class="jdc-hero"><div class="jdc-hero-top"><span class="eyebrow">OFFICIAL JDC ROUTINE</span><span class="jdc-dart-count">57 DARTS</span></div><h2>Test your all-round game.</h2><p>Shanghai scoring, doubles and bull. Your result is graded automatically using the JDC scale.</p><div class="jdc-stage-preview"><span>01 <b>Shanghai 10–15</b><small>18 darts</small></span><span>02 <b>Doubles 1–20 + Bull</b><small>21 darts</small></span><span>03 <b>Shanghai 15–20</b><small>18 darts</small></span></div><button class="primary-button full-width" data-action="start-jdc">START JDC CHALLENGE →</button></section>
    <section class="jdc-grade-guide"><div class="section-heading"><h2>JDC grade scale</h2><span class="muted">OFFICIAL SCORE BANDS</span></div><div class="jdc-grade-grid">${JDC_GRADES.map(g=>`<div class="jdc-grade-tile"><span class="jdc-grade" style="background:${g.colour};color:${g.text}">${g.name.toUpperCase()}</span><small>${g.min}–${g.max === Infinity ? "UP" : g.max}</small></div>`).join("")}</div></section>
    ${jdcHistoryMarkup()}`;
}


function doublesDetailsPage() {
  const d=state.doubles, target=d?.target||state.doublesTarget||20, visits=d?.visitCount||10;
  return `<button class="text-button training-back" data-action="training">← BACK TO TRAINING</button>
  <section class="page-intro doubles-setup-intro"><p class="eyebrow">TRAINING GAME</p><h1>Doubles <span>Practice</span></h1><p class="muted">Choose a double and practise it over a set number of three-dart visits.</p></section>
  <section class="jdc-hero doubles-setup-card"><label class="eyebrow">SELECT TARGET DOUBLE</label>
  <div class="doubles-target-grid">${Array.from({length:20},(_,i)=>i+1).map(n=>`<button type="button" class="doubles-target-button ${target===n?"selected":""}" data-doubles-target="${n}" aria-pressed="${target===n}">D${n}</button>`).join("")}</div>
  <label class="eyebrow doubles-visits-label" for="doubles-visits">NUMBER OF VISITS <span>· 3 DARTS EACH</span></label><input id="doubles-visits" class="doubles-visits-input" type="number" min="1" max="100" value="${visits}"/>
  <p class="doubles-total-note">Total throws: <b>${visits*3}</b> darts at <b>D${target}</b>.</p><button class="primary-button full-width" data-action="doubles-start">START PRACTICE →</button></section>`;
 }
function startDoublesPractice() {
 const target=Number(state.doublesTarget||20), visitCount=Math.max(1,Math.min(100,Number(document.querySelector("#doubles-visits")?.value||10)));
 state.doubles={id:`dbl_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,startedAt:new Date().toISOString(),target,visitCount,darts:[],cursor:0,selections:[],saved:false};
 state.doublesError="";state.doublesSaving=false;setPage("doubles-game");
}
function doublesSelect(position,choice) { const d=state.doubles;if(!d||d.saved||state.doublesSaving)return;d.selections[position]=choice;render(); }
function doublesConfirmVisit() {
 const d=state.doubles;if(!d||d.saved||state.doublesSaving||d.selections.length!==3||d.selections.some(x=>!x))return;
 const visit=d.cursor+1;
 for(let i=0;i<3;i++){const hit=d.selections[i]==="HIT";d.darts.push({dartNumber:d.darts.length+1,visitNumber:visit,targetNumber:d.target,targetType:"double",targetSegment:`D${d.target}`,dartPosition:i+1,segment:hit?`D${d.target}`:"MISS",multiplier:hit?2:0,score:hit?1:0,outcome:hit?"hit":"miss",sectionName:"Doubles Practice",recordedAt:new Date().toISOString()});}
 d.cursor++;d.selections=[];render();
}
function doublesUndoVisit(){const d=state.doubles;if(!d||!d.cursor||state.doublesSaving)return;d.darts.splice(-3,3);d.cursor--;d.selections=[];render();}
async function saveDoublesPractice(){
 const d=state.doubles;if(!d||d.cursor!==d.visitCount||state.doublesSaving)return;
 state.doublesSaving=true;state.doublesError="";render();
 const completedAt=new Date().toISOString(),hits=d.darts.filter(x=>x.outcome==="hit").length,total=d.darts.length,conversion=total?Math.round(hits/total*10000)/100:0;
 const payload={session:{id:d.id,playedAt:completedAt,gameType:"doubles",dartSetupSnapshot:selectedSetup()?JSON.parse(JSON.stringify({id:selectedSetup().id,name:selectedSetup().name,...(selectedSetup().setup_data||{})})):null,results:{targetDouble:`D${d.target}`,visits:d.visitCount,totalThrows:total,hits,misses:total-hits,conversion}},metadata:{status:"completed",difficulty:"practice",settings:{targetDouble:d.target,visits:d.visitCount},startedAt:d.startedAt,completedAt,durationSeconds:Math.max(0,Math.round((Date.parse(completedAt)-Date.parse(d.startedAt))/1000)),dartsThrown:total,hits,accuracy:conversion},darts:d.darts,gameData:{doubles:{targetDouble:d.target,visits:d.visitCount,hits,throws:total,conversion}}};
 try{await apiRequest("/api/training/sessions",{method:"POST",body:JSON.stringify(payload)});d.saved=true;}catch(e){state.doublesError=e.message;}
 state.doublesSaving=false;render();
}
function doublesGamePage(){
 const d=state.doubles;if(!d)return doublesDetailsPage();
 const total=d.visitCount*3,hits=d.darts.filter(x=>x.outcome==="hit").length,thrown=d.darts.length,conversion=thrown?Math.round(hits/thrown*100):0;
 if(d.saved)return `<section class="jdc-result-card"><p class="eyebrow">DOUBLES PRACTICE COMPLETE</p><h1>D${d.target}</h1><div class="jdc-section-results"><div><span>Hits</span><b>${hits}</b></div><div><span>Total throws</span><b>${total}</b></div><div><span>Conversion</span><b>${Math.round(hits/total*100)}%</b></div></div><button class="primary-button full-width" data-action="training-doubles-details">NEW SESSION</button><button class="secondary-button full-width" data-action="training">BACK TO TRAINING</button></section>`;
 if(d.cursor>=d.visitCount)return `<section class="jdc-result-card"><p class="eyebrow">DOUBLES PRACTICE COMPLETE</p><h1>D${d.target}</h1><div class="jdc-section-results"><div><span>Hits</span><b>${hits}</b></div><div><span>Total throws</span><b>${thrown}</b></div><div><span>Conversion</span><b>${conversion}%</b></div></div><button class="primary-button full-width" data-action="doubles-save" ${state.doublesSaving?"disabled":""}>SAVE SESSION</button><button class="secondary-button full-width" data-action="doubles-undo">UNDO LAST VISIT</button>${state.doublesError?`<p class="match-notice">${state.doublesError}</p>`:""}</section>`;
 const cards=Array.from({length:3},(_,i)=>`<div class="jdc-dart-card"><div class="jdc-dart-title">DART ${i+1}</div><div class="jdc-dart-picked">${d.selections[i]||"Select below"}</div><div class="jdc-options"><button class="jdc-option ${d.selections[i]==="HIT"?"selected":""}" data-doubles-position="${i}" data-doubles-choice="HIT">HIT</button><button class="jdc-option ${d.selections[i]==="MISS"?"selected":""}" data-doubles-position="${i}" data-doubles-choice="MISS">MISS</button></div></div>`).join("");
 return `<section class="jdc-one-line-top"><div class="jdc-one-line-title"><p class="eyebrow">DOUBLES PRACTICE</p><h1>Target D${d.target}</h1></div><div class="jdc-one-line-progress"><div class="jdc-progress-meta"><span>VISIT ${d.cursor+1} / ${d.visitCount}</span><b>${Math.round(d.cursor/d.visitCount*100)}%</b></div><div class="jdc-progress-track"><span style="width:${d.cursor/d.visitCount*100}%"></span></div><div class="jdc-compact-stats">HITS: <b>${hits}</b> · THROWS: <b>${thrown}</b> · CONVERSION: <b>${conversion}%</b></div></div></section><section class="jdc-dart-grid">${cards}</section><div class="jdc-compact-actions"><button class="secondary-button" data-action="doubles-undo" ${d.cursor?"":"disabled"}>UNDO VISIT</button><button class="primary-button" data-action="doubles-confirm" ${d.selections.length===3&&d.selections.every(Boolean)?"":"disabled"}>CONFIRM VISIT →</button></div><button class="text-button" data-action="doubles-exit">Exit practice</button>`;
}

function jdcGamePage() {
  const j = state.jdc;
  if (!j) return jdcLandingPage();

  if (j.saved) {
    const result = jdcSummary();
    return `<section class="jdc-compact-head"><div><p class="eyebrow">OFFICIAL JDC · RESULT</p><h1>Assessment complete</h1></div><div class="jdc-mini-stat"><small>FINAL SCORE</small><strong>${result.total}</strong></div></section>
      <section class="jdc-result-card"><strong class="jdc-final-score">${result.total}</strong>${jdcGradeBadge(result.grade.name)}<p>${result.grade.name} grade · 57 darts thrown</p></section>
      <section class="jdc-section-results"><div><span>Shanghai 10–15</span><b>${result.score1}</b></div><div><span>Doubles + Bull</span><b>${result.score2}</b></div><div><span>Shanghai 15–20</span><b>${result.score3}</b></div><div><span>Shanghai bonuses</span><b>${result.shanghaiBonus1 + result.shanghaiBonus2}</b></div></section>
      <button class="primary-button full-width" data-action="start-jdc">NEW JDC ATTEMPT</button><button class="secondary-button full-width" data-action="training">BACK TO TRAINING</button>`;
  }

  if (j.cursor >= j.plan.length) {
    const result = jdcSummary();
    return `<section class="jdc-compact-head"><div><p class="eyebrow">OFFICIAL JDC · COMPLETE</p><h1>57 darts recorded</h1></div><div class="jdc-mini-stat"><small>PROVISIONAL</small><strong>${result.total}</strong></div></section>
      <section class="jdc-result-card"><strong class="jdc-final-score">${result.total}</strong>${jdcGradeBadge(result.grade.name)}<p>${result.grade.name} grade · Review your result before saving.</p></section>
      <section class="jdc-section-results"><div><span>Shanghai 10–15</span><b>${result.score1}</b></div><div><span>Doubles + Bull</span><b>${result.score2}</b></div><div><span>Shanghai 15–20</span><b>${result.score3}</b></div><div><span>Shanghai bonuses</span><b>${result.shanghaiBonus1 + result.shanghaiBonus2}</b></div></section>
      ${state.jdcError ? `<p class="match-notice">${state.jdcError}</p>` : ""}
      <button class="primary-button full-width" data-action="jdc-finish" ${state.jdcSaving ? "disabled" : ""}>${state.jdcSaving ? "SAVING…" : "FINISH & SAVE RESULT"}</button>
      <button class="secondary-button full-width" data-action="jdc-undo">← UNDO LAST VISIT</button>`;
  }

  const target = j.plan[j.cursor];
  const visitSize = 3;
  const selected = j.selections || [];
  const running = j.darts.reduce((sum,d)=>sum+d.score,0);
  const progress = Math.round(j.cursor / 57 * 100);
  const choices = target.targetType === "shanghai"
    ? [["S","SINGLE"],["D","DOUBLE"],["T","TREBLE"],["MISS","MISS"]]
    : [["HIT",target.targetType === "bull" ? "HIT · 100" : "HIT · 50"],["MISS","MISS · 0"]];
  const sectionDarts = j.darts.filter(d => d.sectionName === target.section).length;
  const allSelected = selected.length === visitSize && selected.every(Boolean);

  const dartCards = Array.from({length:visitSize},(_,i)=>{
    const dartTarget = j.plan[j.cursor+i];
    const value = selected[i];
    const label = value ? (value === "HIT" ? "HIT" : value === "MISS" ? "MISS" : value === "S" ? "SINGLE" : value === "D" ? "DOUBLE" : "TREBLE") : "Select below";
    const buttons = choices.map(([choice,name]) =>
      `<button class="jdc-option ${value===choice?"selected":""}" data-jdc-position="${i}" data-jdc-choice="${choice}">${name}</button>`
    ).join("");
    const cardTarget = dartTarget.targetType === "shanghai" ? dartTarget.targetNumber : dartTarget.targetType === "bull" ? "BULL" : "D"+dartTarget.targetNumber;
    return `<div class="jdc-dart-card"><div class="jdc-dart-title">DART ${i+1} · ${cardTarget}</div><div class="jdc-dart-picked">${label}</div><div class="jdc-options">${buttons}</div></div>`;
  }).join("");

  return `<section class="jdc-one-line-top">
      <div class="jdc-one-line-title"><p class="eyebrow">OFFICIAL JDC · ${target.stage.toUpperCase()}</p><h1>JDC Challenge</h1></div>
      <div class="jdc-one-line-progress"><div class="jdc-progress-meta"><span>DART ${j.cursor+1}–${Math.min(57,j.cursor+visitSize)} / 57</span><b>${progress}%</b></div><div class="jdc-progress-track"><span style="width:${progress}%"></span></div><div class="jdc-compact-stats"><span>SECTION: <b>${sectionDarts}</b></span><span>VISITS: <b>${j.visits.length}</b></span></div></div>
      <div class="jdc-one-line-target"><small>TARGET</small><strong>${target.targetType === "bull" ? "BULL" : target.targetType === "double" ? "D" + target.targetNumber : target.targetNumber}</strong></div>
      <div class="jdc-one-line-score"><small>SCORE</small><strong>${running}</strong></div>
    </section>
    <section class="jdc-dart-grid">${dartCards}</section>
    <div class="jdc-compact-actions"><button class="secondary-button" data-action="jdc-undo" ${j.visits.length ? "" : "disabled"}>UNDO VISIT</button><button class="primary-button" data-action="jdc-confirm-visit" ${allSelected ? "" : "disabled"}>CONFIRM VISIT →</button></div>
    ${state.jdcError ? `<p class="match-notice">${state.jdcError}</p>` : ""}
    <button class="text-button" data-action="jdc-abandon">Exit challenge</button>`;
}

function jdcStyles() {
  return `
  .doubles-setup-intro h1{font-size:clamp(30px,4vw,40px);line-height:1.12}
  .doubles-setup-intro .eyebrow,.doubles-setup-card>.eyebrow,.doubles-visits-label{font-size:14px;letter-spacing:1.1px;font-weight:850}
  .doubles-setup-intro .muted{font-size:16px;line-height:1.5}
  .doubles-setup-card{padding:20px}
  .doubles-target-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:9px;margin:12px 0 22px}
  .doubles-target-button{min-height:54px;border-radius:9px;border:1px solid #444b55;background:#202329;color:#f5f6f8;font-size:17px;font-weight:850;letter-spacing:.2px}
  .doubles-target-button.selected{background:#0078ff;border-color:#4da0ff;color:#fff;box-shadow:0 0 0 1px #0078ff inset}
  .doubles-visits-label{display:block;margin-bottom:9px}
  .doubles-visits-label span{font-size:11px;color:#aab0ba}
  .doubles-visits-input{display:block;width:100%;box-sizing:border-box;min-height:54px;padding:10px 14px;border-radius:9px;border:1px solid #444b55;background:#202329!important;color:#fff!important;-webkit-text-fill-color:#fff;font-size:20px;font-weight:750;outline:none}
  .doubles-visits-input:focus{border-color:#0078ff;box-shadow:0 0 0 2px #0078ff33}
  .doubles-total-note{font-size:15px;margin:14px 0 18px;color:#b9bec6}
  .doubles-total-note b{color:#fff}
  @media(max-width:520px){.doubles-setup-card{padding:15px}.doubles-target-grid{gap:7px}.doubles-target-button{min-height:48px;font-size:15px}}

  .jdc-hero,.jdc-progress-panel,.jdc-target-panel,.jdc-result-card,.jdc-history,.jdc-grade-guide{background:linear-gradient(145deg,#191b1e,#101113);border:1px solid #373a3f;border-radius:14px;padding:14px;margin:10px 0}
  .jdc-hero{border-color:#9b792d;background:linear-gradient(145deg,#252117,#141414)}
  .jdc-hero-top,.jdc-progress-meta,.jdc-live-score,.jdc-section-results>div,.jdc-history-row,.jdc-personal-best{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .jdc-dart-count{color:#e2bd61;font-weight:800;font-size:12px}
  .jdc-hero h2{font-size:23px;margin:10px 0 6px}.jdc-hero p,.jdc-target-panel p{color:#aaa;line-height:1.4}
  .jdc-stage-preview{display:grid;gap:7px;margin:12px 0}
  .jdc-stage-preview span{display:grid;grid-template-columns:25px 1fr auto;align-items:center;background:#ffffff08;border:1px solid #ffffff12;border-radius:9px;padding:9px;font-size:12px;color:#c7a54d}
  .jdc-stage-preview b{color:#fff}.jdc-stage-preview small{color:#999}
  .jdc-grade-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
  .jdc-grade-tile{background:#ffffff08;border-radius:9px;padding:8px 3px;text-align:center;display:grid;gap:6px;justify-items:center}
  .jdc-grade-tile small{font-size:10px;color:#bbb}
  .jdc-grade{display:inline-flex;align-items:center;justify-content:center;border-radius:7px;padding:5px 8px;font-size:10px;font-weight:900;letter-spacing:.5px;min-width:50px}
  .jdc-history-row{padding:9px 0;border-bottom:1px solid #ffffff12}.jdc-history-row>div{display:grid;gap:3px}.jdc-history-row small,.jdc-history-row strong span{font-size:10px;color:#999}.jdc-history-row strong{font-size:18px}.jdc-personal-best{background:#ffffff08;border-radius:10px;padding:11px;margin:10px 0 6px}.jdc-personal-best>div{display:grid;gap:4px}.jdc-personal-best small,.jdc-result-card small,.jdc-compact-target small{font-size:9px;letter-spacing:1px;color:#aaa}.jdc-personal-best strong{font-size:21px;color:#e2bd61}
  .jdc-compact-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:5px 0 10px}.jdc-compact-head h1{font-size:clamp(21px,4vw,30px);margin:2px 0}.jdc-compact-head .muted{margin:3px 0;font-size:12px}
  .jdc-mini-stat{min-width:82px;text-align:center;background:#1b1b1b;border:1px solid #6d572d;border-radius:10px;padding:8px}.jdc-mini-stat small{display:block;font-size:9px;color:#aaa;letter-spacing:.8px}.jdc-mini-stat strong{font-size:25px;color:#e2bd61}
  .jdc-compact-progress{background:#17191b;border:1px solid #34373b;border-radius:11px;padding:10px;margin:8px 0}
  .jdc-progress-meta{font-size:10px;font-weight:800;color:#d7b65f}.jdc-progress-track{height:6px;background:#333;border-radius:20px;overflow:hidden;margin:7px 0}.jdc-progress-track span{display:block;height:100%;background:#d6ad4d;border-radius:20px}
  .jdc-compact-stats{display:flex;justify-content:space-between;font-size:10px;color:#999}.jdc-compact-stats b{color:#eee}
  .jdc-compact-target{display:flex;align-items:center;justify-content:space-between;background:linear-gradient(100deg,#272217,#171717);border:1px solid #80652e;border-radius:11px;padding:9px 14px;margin:8px 0}.jdc-compact-target strong{font-size:28px;color:#e4bf63}
  .jdc-dart-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:8px 0}
  .jdc-dart-card{min-width:0;background:#191b1e;border:1px solid #393c40;border-radius:11px;padding:8px 6px;text-align:center}
  .jdc-dart-title{font-size:11px;font-weight:900;letter-spacing:.6px;color:#e1bd64}
  .jdc-dart-picked{font-size:11px;font-weight:800;min-height:18px;margin:5px 0;color:#fff}
  .jdc-options{display:grid;grid-template-columns:1fr;gap:5px}
  .jdc-option{border:1px solid #49433a;border-radius:7px;background:#242321;color:#eee;padding:8px 2px;min-height:34px;font-size:10px;font-weight:800}
  .jdc-option.selected{background:#765b25;border-color:#e2bd61;color:#fff}
  .jdc-compact-actions{display:grid;grid-template-columns:1fr 1.5fr;gap:8px;margin:9px 0}
  .jdc-compact-actions button{min-height:42px;padding:8px 10px;font-size:11px}
  .jdc-compact-actions button:disabled{opacity:.35}
  .jdc-result-card{text-align:center;border-color:#a17b2b}.jdc-final-score{display:block;font-size:54px;font-weight:900;margin:5px;color:#e4bf63}.jdc-result-card p{color:#aaa;margin:5px}
  .jdc-section-results{background:#191b1e;border:1px solid #373a3f;border-radius:12px;padding:12px;margin:10px 0}.jdc-section-results>div{padding:8px 0;border-bottom:1px solid #ffffff12}.jdc-section-results>div:last-child{border:0}.jdc-section-results b{font-size:18px;color:#e2bd61}
  .jdc-choice:disabled{opacity:.5}
  @media(max-width:520px){.jdc-grade-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.jdc-dart-grid{gap:5px}.jdc-dart-card{padding:7px 4px}.jdc-option{font-size:9px;padding:7px 1px}}
  /* JDC tablet/mobile: reclaim vertical space above the three dart cards. */
  .app-shell:has(.jdc-compact-head) main{padding-top:5px}
  .jdc-compact-head{margin:0 0 5px;gap:7px;min-height:0}
  .jdc-compact-head .eyebrow{font-size:9px;line-height:1.1;margin:0 0 2px}
  .jdc-compact-head h1{font-size:clamp(17px,3vw,23px);line-height:1.05;margin:0}
  .jdc-compact-head .muted{display:none}
  .jdc-mini-stat{min-width:65px;padding:4px 7px;border-radius:8px}
  .jdc-mini-stat small{font-size:8px;line-height:1}
  .jdc-mini-stat strong{font-size:20px;line-height:1.05}
  .jdc-compact-progress{padding:5px 8px;margin:4px 0;border-radius:8px}
  .jdc-progress-meta{font-size:9px;line-height:1.1}
  .jdc-progress-track{height:3px;margin:4px 0}
  .jdc-compact-stats{font-size:8px;line-height:1.1}
  .jdc-compact-target{padding:4px 10px;margin:4px 0;border-radius:8px;min-height:34px}
  .jdc-compact-target small{font-size:8px}
  .jdc-compact-target strong{font-size:21px;line-height:1}
  .jdc-dart-grid{gap:6px;margin:5px 0}
  .jdc-dart-card{padding:5px 4px;border-radius:9px}
  .jdc-dart-title{font-size:10px}
  .jdc-dart-picked{font-size:9px;min-height:12px;margin:2px 0}
  .jdc-options{gap:3px}
  .jdc-option{min-height:29px;padding:5px 1px;font-size:9px}
  .jdc-compact-actions{gap:6px;margin:5px 0}
  .jdc-compact-actions button{min-height:35px;padding:5px 7px;font-size:10px}
  /* Tablet-first JDC sizing: use the available screen area for clearer scoring. */
  .jdc-one-line-top{padding:12px 14px;gap:13px;margin:3px 0 12px}
  .jdc-one-line-title .eyebrow{font-size:11px;letter-spacing:1.2px;margin-bottom:5px}
  .jdc-one-line-title h1{font-size:clamp(24px,2.8vw,34px)}
  .jdc-one-line-progress .jdc-progress-meta{font-size:14px;line-height:1.2}
  .jdc-one-line-progress .jdc-progress-track{height:9px;margin:9px 0}
  .jdc-one-line-progress .jdc-compact-stats{font-size:12px}
  .jdc-one-line-target,.jdc-one-line-score{padding:11px 12px;min-height:62px}
  .jdc-one-line-target small,.jdc-one-line-score small{font-size:11px}
  .jdc-one-line-target strong{font-size:34px}
  .jdc-one-line-score strong{font-size:32px}
  .jdc-dart-grid{gap:10px;margin:10px 0 13px}
  .jdc-dart-card{padding:13px 10px;border-radius:13px}
  .jdc-dart-title{font-size:15px;letter-spacing:.8px}
  .jdc-dart-picked{font-size:14px;min-height:20px;margin:6px 0}
  .jdc-options{gap:8px}
  .jdc-option{min-height:54px;padding:10px 5px;font-size:14px;border-radius:9px}
  .jdc-compact-actions{gap:10px;margin:12px 0}
  .jdc-compact-actions button{min-height:50px;padding:10px 12px;font-size:13px}
  @media(max-width:760px){.jdc-one-line-top{padding:8px;gap:6px}.jdc-one-line-title h1{font-size:21px}.jdc-one-line-progress .jdc-progress-meta{font-size:11px}.jdc-one-line-progress .jdc-compact-stats{font-size:9px}.jdc-one-line-target,.jdc-one-line-score{min-height:43px;padding:6px}.jdc-one-line-target strong{font-size:25px}.jdc-one-line-score strong{font-size:23px}.jdc-dart-card{padding:7px 4px}.jdc-dart-title{font-size:11px}.jdc-dart-picked{font-size:10px}.jdc-option{min-height:38px;font-size:10px;padding:6px 2px}.jdc-compact-actions button{min-height:39px;font-size:10px}}
  .jdc-one-line-top{display:grid;grid-template-columns:minmax(145px,1.05fr) minmax(190px,1.8fr) minmax(88px,.55fr) minmax(72px,.45fr);align-items:center;gap:9px;margin:2px 0 9px;padding:8px 10px;background:#15181c;border:1px solid #3b4149;border-radius:10px}
  .jdc-one-line-title .eyebrow{font-size:9px;line-height:1.1;margin:0 0 3px}.jdc-one-line-title h1{font-size:clamp(18px,2.2vw,25px);line-height:1;margin:0}
  .jdc-one-line-progress{min-width:0}.jdc-one-line-target,.jdc-one-line-score{display:flex;align-items:center;justify-content:space-between;gap:7px;padding:7px 8px;border:1px solid #6d572d;border-radius:8px;background:#201d16}
  .jdc-one-line-target small,.jdc-one-line-score small{font-size:9px;color:#aaa}.jdc-one-line-target strong{font-size:23px;line-height:1;color:#e4bf63}.jdc-one-line-score strong{font-size:20px;line-height:1;color:#e4bf63}
  .jdc-dart-card{padding:9px 8px}.jdc-dart-title{font-size:12px}.jdc-dart-picked{font-size:11px;min-height:15px;margin:3px 0}.jdc-options{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.jdc-option{min-height:39px;padding:7px 3px;font-size:11px;border-radius:8px}
  @media(max-width:760px){.jdc-one-line-top{grid-template-columns:1fr auto;gap:6px}.jdc-one-line-progress{grid-column:1/-1;grid-row:2}.jdc-one-line-target{grid-column:1;grid-row:3}.jdc-one-line-score{grid-column:2;grid-row:3}.jdc-dart-grid{gap:5px}.jdc-dart-card{padding:6px 4px}.jdc-option{font-size:10px;min-height:35px;padding:6px 2px}}
  .app-shell.jdc-active .topbar{display:none}
  .app-shell.jdc-active .bottom-nav{display:none}
  .app-shell.jdc-active main{padding-bottom:8px}
  /* Small vertical trim so the visit controls remain visible on tablet. */
  /* Final tablet fit: preserve readable type while reserving room for Undo and Confirm. */
  .app-shell.jdc-active main{padding-top:0;padding-bottom:78px}
  .jdc-one-line-top{padding:8px 12px;gap:6px 12px;margin:0 0 8px}
  .jdc-one-line-title .eyebrow{font-size:11px;margin-bottom:3px}
  .jdc-one-line-title h1{font-size:30px}
  .jdc-one-line-progress .jdc-progress-meta{font-size:15px}
  .jdc-one-line-progress .jdc-progress-track{height:8px;margin:6px 0}
  .jdc-one-line-progress .jdc-compact-stats{font-size:12px}
  .jdc-one-line-target,.jdc-one-line-score{min-height:54px;padding:7px 12px}
  .jdc-one-line-target small,.jdc-one-line-score small{font-size:12px}
  .jdc-one-line-target strong,.jdc-one-line-score strong{font-size:34px}
  .jdc-dart-grid{gap:9px;margin:8px 0 9px}
  .jdc-dart-card{padding:9px 8px;border-radius:12px}
  .jdc-dart-title{font-size:16px}
  .jdc-dart-picked{font-size:14px;min-height:18px;margin:4px 0}
  .jdc-options{gap:6px}
  .jdc-option{min-height:52px;padding:7px 4px;font-size:15px}
  .jdc-compact-actions{gap:10px;margin:8px 0}
  .jdc-compact-actions button{min-height:48px;padding:8px 12px;font-size:14px}
  .app-shell.jdc-active .text-button{margin-top:0;padding:2px 0}
  @media(max-width:760px){.jdc-one-line-top{padding:7px;gap:5px}.jdc-one-line-title h1{font-size:22px}.jdc-one-line-progress .jdc-progress-meta{font-size:12px}.jdc-one-line-progress .jdc-compact-stats{font-size:9px}.jdc-one-line-target,.jdc-one-line-score{min-height:44px;padding:6px}.jdc-one-line-target strong,.jdc-one-line-score strong{font-size:25px}.jdc-dart-grid{gap:5px;margin:6px 0}.jdc-dart-card{padding:6px 3px}.jdc-dart-title{font-size:11px}.jdc-dart-picked{font-size:10px}.jdc-option{min-height:37px;font-size:10px;padding:5px 1px}.jdc-compact-actions button{min-height:40px;font-size:10px}}
  .app-shell.jdc-active main{padding-top:2px;padding-bottom:82px}
  .jdc-one-line-top{padding:9px 13px;gap:8px 14px;margin:2px 0 9px}
  .jdc-one-line-title .eyebrow{font-size:11px;margin-bottom:4px}
  .jdc-one-line-title h1{font-size:32px}
  .jdc-one-line-progress .jdc-progress-meta{font-size:15px}
  .jdc-one-line-progress .jdc-progress-track{height:9px;margin:7px 0}
  .jdc-one-line-progress .jdc-compact-stats{font-size:12px}
  .jdc-one-line-target,.jdc-one-line-score{min-height:58px;padding:8px 14px}
  .jdc-one-line-target small,.jdc-one-line-score small{font-size:12px}
  .jdc-one-line-target strong,.jdc-one-line-score strong{font-size:37px}
  .jdc-dart-grid{gap:10px;margin:9px 0 10px}
  .jdc-dart-card{padding:11px 9px;border-radius:13px}
  .jdc-dart-title{font-size:16px}
  .jdc-dart-picked{font-size:14px;min-height:19px;margin:5px 0}
  .jdc-options{gap:7px}
  .jdc-option{min-height:57px;padding:9px 5px;font-size:15px}
  .jdc-compact-actions{gap:10px;margin:9px 0}
  .jdc-compact-actions button{min-height:52px;padding:9px 12px;font-size:14px}
  .app-shell.jdc-active .text-button{margin-top:2px;padding:3px 0}
  @media(max-width:760px){.jdc-one-line-top{padding:8px;gap:6px}.jdc-one-line-title h1{font-size:24px}.jdc-one-line-progress .jdc-progress-meta{font-size:13px}.jdc-one-line-progress .jdc-compact-stats{font-size:10px}.jdc-one-line-target,.jdc-one-line-score{min-height:48px;padding:7px}.jdc-one-line-target strong,.jdc-one-line-score strong{font-size:28px}.jdc-dart-card{padding:7px 4px}.jdc-dart-title{font-size:12px}.jdc-dart-picked{font-size:11px}.jdc-option{min-height:40px;font-size:11px;padding:6px 2px}.jdc-compact-actions button{min-height:43px;font-size:11px}}
  .app-shell.jdc-active main{padding-top:8px}
  .app-shell.jdc-active footer{display:none}
  /* Tablet layout: title and progress first, target and score on their own full-width row. */
  .jdc-one-line-top{grid-template-columns:minmax(230px,1fr) minmax(350px,2fr);grid-template-rows:auto auto;gap:12px 18px;padding:15px 18px;margin:4px 0 14px}
  .jdc-one-line-title{grid-column:1;grid-row:1;align-self:center}
  .jdc-one-line-title .eyebrow{font-size:13px;letter-spacing:1.5px;margin-bottom:7px}
  .jdc-one-line-title h1{font-size:clamp(30px,3vw,40px);line-height:1.05}
  .jdc-one-line-progress{grid-column:2;grid-row:1;align-self:center}
  .jdc-one-line-progress .jdc-progress-meta{font-size:18px;font-weight:900}
  .jdc-one-line-progress .jdc-progress-track{height:13px;margin:12px 0}
  .jdc-one-line-progress .jdc-compact-stats{font-size:15px}
  .jdc-one-line-target{grid-column:1;grid-row:2}
  .jdc-one-line-score{grid-column:2;grid-row:2}
  .jdc-one-line-target,.jdc-one-line-score{min-height:78px;padding:13px 18px;border-radius:11px}
  .jdc-one-line-target small,.jdc-one-line-score small{font-size:15px;letter-spacing:.8px}
  .jdc-one-line-target strong,.jdc-one-line-score strong{font-size:clamp(36px,4vw,48px)}
  .jdc-dart-grid{gap:14px;margin:14px 0 17px}
  .jdc-dart-card{padding:18px 14px;border-radius:15px}
  .jdc-dart-title{font-size:19px;letter-spacing:1px}
  .jdc-dart-picked{font-size:17px;min-height:24px;margin:8px 0}
  .jdc-options{gap:10px}
  .jdc-option{min-height:70px;padding:13px 8px;font-size:18px;border-radius:11px}
  .jdc-compact-actions{gap:14px;margin:16px 0}
  .jdc-compact-actions button{min-height:64px;padding:13px 16px;font-size:17px}
  @media(max-width:760px){.jdc-one-line-top{grid-template-columns:1fr 1fr;gap:9px;padding:10px}.jdc-one-line-title{grid-column:1/-1;grid-row:1}.jdc-one-line-progress{grid-column:1/-1;grid-row:2}.jdc-one-line-target{grid-column:1;grid-row:3}.jdc-one-line-score{grid-column:2;grid-row:3}.jdc-one-line-title h1{font-size:24px}.jdc-one-line-progress .jdc-progress-meta{font-size:13px}.jdc-one-line-progress .jdc-compact-stats{font-size:10px}.jdc-one-line-target,.jdc-one-line-score{min-height:52px;padding:8px}.jdc-one-line-target strong,.jdc-one-line-score strong{font-size:29px}.jdc-dart-grid{gap:6px}.jdc-dart-card{padding:8px 4px}.jdc-dart-title{font-size:12px}.jdc-dart-picked{font-size:11px}.jdc-option{min-height:42px;font-size:11px;padding:7px 2px}.jdc-compact-actions button{min-height:44px;font-size:11px}}

  .training-game-menu{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0}
  .training-game-tile{display:flex;align-items:center;gap:13px;min-height:86px;padding:16px;background:linear-gradient(145deg,#1b1d20,#111315);border:1px solid #80652e;border-radius:13px;color:#fff;text-align:left;width:100%}
  .training-game-icon{display:grid;place-items:center;width:44px;height:44px;flex:0 0 44px;border-radius:11px;background:#2a2418;color:#e4bf63;font-size:25px}
  .training-game-name{font-size:17px;font-weight:850;flex:1}
  .training-game-arrow{font-size:28px;color:#e4bf63}
  .training-back{margin:0 0 8px;padding:4px 0}
  @media(max-width:520px){.training-game-menu{grid-template-columns:1fr}.training-game-tile{min-height:70px}}
  `;
}

function simplePage(title,subtitle,icon,body) {
  return `<section class="page-intro"><p class="eyebrow">DARTS BOT</p><h1>${title}</h1><p class="muted">${subtitle}</p></section><section class="info-panel"><span class="large-symbol">${icon}</span><h2>${body}</h2><p class="muted">This section will connect to your shared match and training records as development continues.</p></section>`;
}
function aiLevelForAverage(avg) {
  const bands=Object.entries(BOT_LEVELS).map(([level,p])=>({level:Number(level),mid:(p.averageMin+p.averageMax)/2}));
  if(avg<=bands[0].mid)return {low:1,high:1,blend:0};
  if(avg>=bands.at(-1).mid)return {low:7,high:7,blend:0};
  for(let i=0;i<bands.length-1;i++)if(avg<=bands[i+1].mid){
    const blend=(avg-bands[i].mid)/(bands[i+1].mid-bands[i].mid);
    return {low:bands[i].level,high:bands[i+1].level,blend:Math.max(0,Math.min(1,blend))};
  }
  return {low:7,high:7,blend:0};
}
function aiTargetLevel() {
  const profile=state.aiProfile;
  if(!profile||profile.matches<5)return 3;
  return Math.random()<profile.level.blend?profile.level.high:profile.level.low;
}
async function loadAiProfile() {
  if(state.aiLoading)return;
  state.aiLoading=true;state.aiError="";render();
  try {
    const list=await apiRequest("/api/matches");
    const candidates=(list.matches||[]).filter(m=>m.opponent_type==="standard"||m.opponent?.type==="standard").slice(0,30);
    const details=await Promise.all(candidates.map(async m=>{
      try {const d=await apiRequest("/api/matches/"+encodeURIComponent(m.id));return d.match||null;} catch{return null;}
    }));
    const usable=details.filter(m=>m&&Array.isArray(m.legs)&&m.legs.length);
    const records=usable.map(m=>({date:m.playedAt||m.played_at,legs:m.legs,stats:matchSideStats(m.legs,"player")})).filter(x=>x.stats&&x.stats.average>0);
    records.sort((a,b)=>new Date(b.date)-new Date(a.date));
    const avgOf=items=>{const darts=items.reduce((n,x)=>n+x.legs.reduce((a,l)=>a+Number(l.playerDarts||0),0),0),points=items.reduce((n,x)=>n+x.legs.reduce((a,l)=>a+Number(l.playerPoints||0),0),0);return darts?points/darts*3:0;};
    const recent5=records.slice(0,5),recent10=records.slice(0,10);
    const overall=records;
    const a5=avgOf(recent5),a10=avgOf(recent10),all=avgOf(overall);
    const weighted=recent5.length>=5?(a5*.5+a10*.3+all*.2):all;
    const target=Math.max(58,Math.min(106,weighted+1.5));
    state.aiProfile={matches:records.length,average:weighted,target,first9:recent5.length?recent5.reduce((n,x)=>n+x.stats.first9,0)/recent5.length:0,checkoutRate:recent5.length?recent5.reduce((n,x)=>n+(x.stats.checkoutRate||0),0)/recent5.length:0,level:aiLevelForAverage(target),updatedAt:new Date().toISOString()};
  } catch(error){state.aiError=error.message;}
  finally{state.aiLoading=false;render();}
}
function aiPage() {
 const p=state.aiProfile,ready=Boolean(p&&p.matches>=5);
 const level=ready? (p.level.low===p.level.high?`LEVEL ${p.level.low}`:`LEVEL ${p.level.low}–${p.level.high}`):"LEVEL 3 STARTER";
 return `<section class="page-intro"><p class="eyebrow">YOUR PERSONAL RIVAL</p><h1>My AI <span>Opponent</span></h1><p class="muted">A rival calibrated from your completed Standard Bot matches.</p></section>
 <section class="info-panel"><div class="section-heading"><h2>Learning status</h2><span class="muted">${state.aiLoading?"ANALYSING":ready?"ADAPTIVE":"BUILDING PROFILE"}</span></div>
 ${state.aiError?`<p class="match-notice">Could not analyse match history: ${libEsc(state.aiError)}</p>`:""}
 <div class="weight-row"><span>Qualifying matches</span><b>${p?.matches||0} / 5 minimum</b></div><div class="weight-row"><span>Your weighted 3-dart average</span><b>${ready?p.average.toFixed(2):"Waiting for 5 matches"}</b></div><div class="weight-row"><span>AI target average</span><b>${ready?p.target.toFixed(2):"Level 3 starter"}</b></div><div class="weight-row"><span>Adaptive opponent range</span><b>${level}</b></div>
 <div class="weight-row"><span>Recent first-nine average</span><b>${ready?p.first9.toFixed(2):"—"}</b></div><div class="weight-row"><span>Recent checkout rate</span><b>${ready?p.checkoutRate.toFixed(1)+"%":"—"}</b></div>
 <p class="tiny muted">${ready?"My AI now chooses between adjacent Standard Bot profiles around your target. It refreshes its learning profile from saved Standard Bot matches when you open this page.":"Play at least five completed Standard Bot matches to unlock personalised calibration. Until then My AI uses the Level 3 starter profile."}</p>
 <button class="secondary-button full-width" data-action="refresh-ai" ${state.aiLoading?"disabled":""}>Refresh learning data</button></section>
 <section class="info-panel"><h2>How it learns</h2><div class="weight-row"><span>Last 5 matches</span><b>50%</b></div><div class="weight-row"><span>Last 10 matches</span><b>30%</b></div><div class="weight-row"><span>Overall performance</span><b>20%</b></div><p class="tiny muted">Only completed Standard Bot matches are used. My AI matches are excluded so it doesn't train on its own results.</p></section>`;
}


function libEsc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function libId(){return "eq_"+Date.now()+"_"+Math.random().toString(36).slice(2,8);}
async function loadLibrary(){if(!state.apiReady)return;state.libraryLoading=true;state.libraryError="";render();try{const d=await apiRequest("/api/library");state.libraryItems=d.equipment||[];state.librarySetups=(d.setups||[]).map(s=>({...s,setup_data:typeof s.setup_data==="string"?JSON.parse(s.setup_data||"{}"):(s.setup_data||{})}));if(state.defaultSetupId && state.librarySetups.some(s=>s.id===state.defaultSetupId)) state.selectedSetupId=state.defaultSetupId; else if(!state.librarySetups.some(s=>s.id===state.selectedSetupId)) state.selectedSetupId=state.librarySetups[0]?.id || "";}catch(e){state.libraryError=e.message;}finally{state.libraryLoading=false;render();}}
function libItem(id){return state.libraryItems.find(x=>x.id===id);}
function selectedSetup(){return state.librarySetups.find(x=>x.id===state.selectedSetupId)||null;}
function setDefaultSetup(id){state.defaultSetupId=id;state.selectedSetupId=id;localStorage.setItem("dartsbot_default_setup_id",id);render();}
function setupSnapshot(value){if(!value)return null;if(typeof value==="string"){try{return JSON.parse(value);}catch{return null;}}return value;}
function setupDetailsMarkup(snapshot){const s=setupSnapshot(snapshot);if(!s)return `<section class="info-panel"><h2>Your darts</h2><p class="muted">No saved setup recorded for this match.</p></section>`;const c=s.components||{};const n=k=>libEsc(c[k]?.name||"—");return `<section class="info-panel"><div class="section-heading"><h2>Your darts</h2><span class="muted">MATCH SETUP</span></div><h3>${libEsc(s.name||"Saved setup")}</h3><p class="muted">${n("dart")} · ${libEsc(s.weight??"—")}g</p><p class="muted">${n("stem")} · ${n("flight")} · ${n("point")}</p></section>`;}
function libOptions(cat,id){return '<option value="">Choose '+cat+'…</option>'+state.libraryItems.filter(x=>x.category===cat).map(x=>'<option value="'+libEsc(x.id)+'" '+(x.id===id?'selected':'')+'>'+libEsc(x.name)+(x.details?' · '+libEsc(x.details):'')+'</option>').join("");}
function libraryPage(){
 const ei=state.libraryItems.find(x=>x.id===state.editingEquipmentId), es=state.librarySetups.find(x=>x.id===state.editingSetupId), d=es?.setup_data||{};
 const cats=[["dart","Darts / Barrels"],["stem","Stems"],["flight","Flights"],["point","Points"]];
 const inv=cats.map(([k,n])=>'<section class="info-panel"><div class="section-heading"><h3>'+n+'</h3><span class="muted">'+state.libraryItems.filter(x=>x.category===k).length+'</span></div>'+state.libraryItems.filter(x=>x.category===k).map(x=>'<div class="library-row"><div><b>'+libEsc(x.name)+'</b><small>'+libEsc(x.details||"")+'</small></div><div><button data-lib-edit="'+x.id+'">Edit</button><button data-lib-del="'+x.id+'">Delete</button></div></div>').join("")+'</section>').join("");
 const setups=state.librarySetups.map(s=>{const x=s.setup_data||{},c=x.components||{},isDefault=s.id===state.defaultSetupId;return '<article class="info-panel"><div class="library-row"><div><b>'+libEsc(s.name)+(isDefault?' · DEFAULT':'')+'</b><small>'+libEsc(c.dart?.name||libItem(x.dartId)?.name||"—")+' · '+libEsc(x.weight)+'g<br>'+libEsc(c.stem?.name||libItem(x.stemId)?.name||"—")+' · '+libEsc(c.flight?.name||libItem(x.flightId)?.name||"—")+' · '+libEsc(c.point?.name||libItem(x.pointId)?.name||"—")+'</small></div><div>'+(isDefault?'<button disabled>Default</button>':'<button data-setup-default="'+s.id+'">Make default</button>')+'<button data-setup-edit="'+s.id+'">Edit</button><button data-setup-del="'+s.id+'">Delete</button></div></div></article>';}).join("");
 return '<style>.library-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--line)}.library-row small{display:block;color:var(--muted);font-size:.78rem;margin-top:4px}.library-row button{border:0;background:none;color:var(--gold);padding:5px;font-size:.78rem}.library-form{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;margin:14px 0}.library-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.library-form label{display:grid;gap:5px;font-size:.8rem;color:#bbb}.library-form input,.library-form select{width:100%;background:#101215;border:1px solid #3a3d43;color:white;border-radius:9px;padding:12px;font:inherit}.library-form .wide{grid-column:1/-1}@media(max-width:600px){.library-form-grid{grid-template-columns:1fr}.library-form .wide{grid-column:auto}}</style>'+
 '<section class="page-intro"><p class="eyebrow">YOUR EQUIPMENT COLLECTION</p><h1>My Dart <span>Library</span></h1><p class="muted">Store components once, then reuse them in named setups.</p></section>'+
 (state.libraryError?'<p class="match-notice">'+libEsc(state.libraryError)+'</p>':'')+(state.libraryLoading?'<p class="muted">Loading…</p>':'')+
 '<section class="library-form"><h2>'+(ei?'Edit equipment':'Add equipment')+'</h2><form id="equipment-form"><div class="library-form-grid"><label>Category<select id="lib-cat">'+cats.map(([k,n])=>'<option value="'+k+'" '+(ei?.category===k?'selected':'')+'>'+n+'</option>').join("")+'</select></label><label>Name / model<input id="lib-name" required value="'+libEsc(ei?.name||'')+'" placeholder="e.g. Target NX90"></label><label class="wide">Details (optional)<input id="lib-details" value="'+libEsc(ei?.details||'')+'" placeholder="e.g. 90% tungsten"></label></div><button class="primary-button full-width" type="submit">'+(ei?'Save equipment':'Add to inventory')+'</button>'+(ei?'<button class="secondary-button full-width" type="button" data-lib-cancel>Edit cancelled</button>':'')+'</form></section>'+
 '<div class="library-grid">'+inv+'</div>'+
 '<section class="library-form" id="setup-builder"><h2>'+(es?'Edit saved setup':'Build a dart setup')+'</h2><form id="setup-form"><div class="library-form-grid"><label class="wide">Setup name<input id="s-name" required value="'+libEsc(es?.name||'')+'" placeholder="e.g. NX90 Silver"></label><label>Dart / barrel<select id="s-dart" required>'+libOptions("dart",d.dartId)+'</select></label><label>Weight (grams)<input id="s-weight" type="number" min="1" max="80" step=".1" required value="'+libEsc(d.weight||'')+'"></label><label>Stem<select id="s-stem" required>'+libOptions("stem",d.stemId)+'</select></label><label>Flight<select id="s-flight" required>'+libOptions("flight",d.flightId)+'</select></label><label class="wide">Point<select id="s-point" required>'+libOptions("point",d.pointId)+'</select></label></div><button class="primary-button full-width" type="submit">'+(es?'Save setup changes':'Save dart setup')+'</button>'+(es?'<button class="secondary-button full-width" type="button" data-setup-cancel>Cancel</button>':'')+'</form></section>'+
 '<section class="section-block"><div class="section-heading"><h2>Saved dart setups</h2><span class="muted">'+state.librarySetups.length+' SAVED</span></div>'+(setups||'<p class="muted">No saved setups yet. Add your equipment and build your first setup.</p>')+'</section>';
}
async function saveLibEquipment(form){const item={id:state.editingEquipmentId||libId(),category:form.querySelector("#lib-cat").value,name:form.querySelector("#lib-name").value.trim(),details:form.querySelector("#lib-details").value.trim()};try{await apiRequest("/api/equipment",{method:"POST",body:JSON.stringify({action:state.editingEquipmentId?"update":"add",item})});state.editingEquipmentId=null;await loadLibrary();}catch(e){state.libraryError=e.message;render();}}
async function saveLibSetup(form){const id=state.editingSetupId||libId(),ids={dartId:form.querySelector("#s-dart").value,stemId:form.querySelector("#s-stem").value,flightId:form.querySelector("#s-flight").value,pointId:form.querySelector("#s-point").value},components={};for(const [k,v] of Object.entries(ids)){const it=libItem(v);if(!it){state.libraryError="Choose all four equipment components.";render();return;}components[k.replace("Id","")]={id:it.id,name:it.name,category:it.category,details:it.details||""};}const setup={id,name:form.querySelector("#s-name").value.trim(),setupData:{weight:Number(form.querySelector("#s-weight").value),...ids,components}};try{await apiRequest("/api/setups",{method:"POST",body:JSON.stringify({action:state.editingSetupId?"update":"add",setup})});state.editingSetupId=null;state.selectedSetupId=id;await loadLibrary();}catch(e){state.libraryError=e.message;render();}}

function makeNewLeg() {
  state.entryMode="total";
  state.dartSelections=[];
  state.scoreInput="";
  const legNumber=state.match.completedLegs.length+1;
  return { player: createLeg(state.match.game,{doubleOut:true}), bot: createLeg(state.match.game,{doubleOut:true}), playerVisits:[], botVisits:[], botRemaining:state.match.game, botDarts:0, botPoints:0, activeTurn:legNumber%2===1?"player":"bot" };
}
function startMatch() {
  state.entryMode="total";
  state.dartSelections=[];
  state.scoreInput="";
  const setup=selectedSetup();
  state.match={
    id: `match_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,
    playedAt: new Date().toISOString(),
    game:state.game,bestOf:state.legs,legsToWin:Math.ceil(state.legs/2),
    opponent:{type:state.opponent,level:state.opponent==="personal"?aiTargetLevel() : state.level},
    dartSetupSnapshot: setup ? JSON.parse(JSON.stringify({id:setup.id,name:setup.name,...(setup.setup_data||{})})) : null,
    playerLegs:0,botLegs:0,completedLegs:[],currentLeg:null,status:"in_progress"
  };
  state.match.currentLeg=makeNewLeg();
  state.undoStack=[];state.notice=state.match.currentLeg.activeTurn==="player"?"You're throwing first.":"Bot throws first.";
  setPage("match");
}
function cloneMatchState(match) {
  // Match state contains plain data only. JSON cloning also works in older
  // Android browsers where structuredClone may not be implemented.
  return JSON.parse(JSON.stringify(match));
}
function saveUndoSnapshot() {
  if (!state.match) throw new Error("There is no active match to save.");
  state.undoStack.push(cloneMatchState(state.match));
  if (state.undoStack.length > 30) state.undoStack.shift();
}
function finishLeg(winner) {
  const l=state.match.currentLeg;
  if(winner==="player")state.match.playerLegs++;else state.match.botLegs++;
  state.match.completedLegs.push({
    winner,playerScore:l.player.remaining,botScore:l.botRemaining,
    playerAverage:Number(threeDartAverage(l.player).toFixed(2)),
    playerDarts:l.player.dartsThrown,
    playerPoints:l.player.pointsScored,
    botAverage:Number(l.botDarts?(l.botPoints/l.botDarts*3).toFixed(1):0),
    botDarts:l.botDarts,
    botPoints:l.botPoints,
    playerFirstNineDarts:firstNineTotals(l.player.visits).darts,
    playerFirstNinePoints:firstNineTotals(l.player.visits).points,
    botFirstNineDarts:firstNineTotals(l.botVisits).darts,
    botFirstNinePoints:firstNineTotals(l.botVisits).points,
    playerVisits: JSON.parse(JSON.stringify(l.playerVisits)),
    botVisits: JSON.parse(JSON.stringify(l.botVisits))
  });
  if(state.match.playerLegs>=state.match.legsToWin||state.match.botLegs>=state.match.legsToWin){
    state.match.status="complete";state.match.currentLeg=null;state.notice="";
    saveCompletedMatch();
  } else {
    state.match.currentLeg=makeNewLeg();
    state.notice=`${winner==="player"?"You won":"Bot won"} the leg. Leg ${state.match.completedLegs.length+1} — ${state.match.currentLeg.activeTurn==="player"?"you're throwing first":"the bot throws first"}.`;
    if(state.match.currentLeg.activeTurn==="bot")botTurn();
  }
}
function scoreDarts(darts) {
  const l=state.match.currentLeg;
  l.player=applyVisit(l.player,darts);
  const visit=l.player.visits[l.player.visits.length - 1];
  l.playerVisits.push(visit);
  if(visit.checkout){state.notice="Leg won!";finishLeg("player");return;}
  if(visit.bust)state.notice=`Bust — your score stays at ${visit.before}. Bot is throwing.`;
  else state.notice=`You scored ${visit.pointsScored}. Bot is throwing.`;
  l.activeTurn="bot";botTurn();
}
function botTurn() {
  const m=state.match,l=m?.currentLeg;
  if(!m||m.status!=="in_progress"||!l||l.activeTurn!=="bot")return;
  if(state.botTimer)clearTimeout(state.botTimer);
  state.notice="Bot is preparing its visit…";
  render();
  const matchId=m.id, legNumber=m.completedLegs.length;
  state.botTimer=setTimeout(()=>{
  state.botTimer=null;
  if(state.page!=="match"||!state.match||state.match.id!==matchId||state.match.status!=="in_progress"||!state.match.currentLeg||state.match.completedLegs.length!==legNumber||state.match.currentLeg.activeTurn!=="bot")return;
  const m=state.match,l=m.currentLeg;
  const result=generateBotVisit({level:m.opponent.type==="personal"?aiTargetLevel():(m.opponent.level||3),remaining:l.botRemaining,game:m.game});
  const darts=result.darts;
  const before=l.botRemaining;
  const checkout=Boolean(result.checkout);
  const bust=Boolean(result.bust);
  const scored=bust?0:darts.reduce((s,d)=>s+d.score,0);
  l.botDarts+=darts.length;
  l.botPoints+=scored;
  l.botRemaining=checkout?0:(bust?before:before-scored);
  const visit={before,after:l.botRemaining,pointsScored:scored,dartsThrown:darts.length,darts,bust,bustReason:bust?"bust":null,checkout};
  l.botVisits.push(visit);
  if(checkout){state.notice="Bot checked out. Leg to the bot.";finishLeg("bot");}
  else if(bust)state.notice=`Bot busts — score remains ${before}. Your turn.`;
  else state.notice=`Bot scored ${scored}. Your turn.`;
  if(state.match?.currentLeg && state.match.completedLegs.length===legNumber)state.match.currentLeg.activeTurn="player";
  if(!state.match?.currentLeg || state.match.currentLeg.activeTurn!=="bot")state.botTimer=null;
  render();
  },state.botDelay*1000);
}

function recordManualCheckout() {
  const l=state.match.currentLeg, before=l.player.remaining;
  const darts=state.checkoutDarts, attempts=state.checkoutAttempts;
  const visit={before,after:0,pointsScored:before,dartsThrown:darts,darts:[],bust:false,bustReason:null,checkout:true,checkoutAttempts:attempts,checkoutDarts:darts,manualCheckout:true};
  l.player={...l.player,remaining:0,dartsThrown:l.player.dartsThrown+darts,pointsScored:l.player.pointsScored+before,visits:[...l.player.visits,visit],finished:true,busted:false};
  l.playerVisits.push(visit);
  state.checkoutModal=false;state.scoreInput="";
  state.notice="Checkout! Leg won.";
  finishLeg("player");
  render();
}
function submitTotalVisit() {
  try {
    if(state.match.currentLeg.activeTurn!=="player")throw new Error("Wait for the bot to finish its visit.");
    const total=Number(state.scoreInput);
    if(state.scoreInput==="" || !Number.isInteger(total) || total<0 || total>180) {
      throw new Error("Enter a visit score between 0 and 180.");
    }
    const remaining=state.match.currentLeg.player.remaining;
    if(total===remaining) {
      state.checkoutModal=true;state.checkoutDarts=3;state.checkoutAttempts=1;render();return;
    }
    saveUndoSnapshot();
    const l=state.match.currentLeg;
    l.player=applyTotalVisit(l.player,total);
    const visit=l.player.visits[l.player.visits.length - 1];
    l.playerVisits.push(visit);
    state.scoreInput="";
    if(visit.bust) state.notice=`Bust — your score stays at ${visit.before}.`;
    else { state.notice=`You scored ${visit.pointsScored}. Bot is throwing.`; l.activeTurn="bot"; botTurn(); }
    render();
  } catch(err){state.notice=err.message;render();}
}
function submitPlayerVisit() {
  try {
    if(state.match.currentLeg.activeTurn!=="player")throw new Error("Wait for the bot to finish its visit.");
    const codes=state.dartSelections;
    const preview=previewDartEntry();
    if(!codes.length)throw new Error("Enter at least one dart.");
    if(codes.length!==3 && !preview.ended)throw new Error("Enter the next dart, or confirm once you've checked out or bust.");
    let remaining=state.match.currentLeg.player.remaining;
    const darts=[];
    for(const code of codes) {
      const dart=dartFromCode(code);
      // A one-dart finish was available before this throw: a non-finishing hit is a missed-double attempt.
      const oneDartCheckout=Boolean(checkoutRoute(remaining,1));
      if(oneDartCheckout && !(dart.isDouble || dart.isBull)) dart.isDoubleAttempt=true;
      darts.push(dart);
      const next=remaining-dart.score;
      if(next<0 || next===1 || (next===0 && !(dart.isDouble || dart.isBull))) break;
      remaining=next;
      if(remaining===0) break;
    }
    saveUndoSnapshot();
    scoreDarts(darts);
    state.dartSelections=[];
    render();
  } catch(err){state.notice=err.message;render();}
}
function undoRound() {
  if(!state.undoStack.length){state.notice="There is no previous round to undo.";render();return;}
  // Cancel any delayed bot visit before restoring the pre-round snapshot.
  // Otherwise a stale timeout can fire against the restored match/leg.
  if(state.botTimer){clearTimeout(state.botTimer);state.botTimer=null;}
  state.match=state.undoStack.pop();
  state.dartSelections=[];
  state.scoreInput="";
  state.notice="Last player and bot round undone.";
  render();
}

function render() {
  if (!state.apiReady) {
    app.innerHTML = authPage();
    app.querySelector('[data-action="connect-api"]')?.addEventListener("click", () => {
      const token = app.querySelector("#api-token")?.value.trim();
      if (!token) { state.apiError = "Enter your API token to continue."; render(); return; }
      connectApi(token);
    });
    return;
  }
  let content;
  if(state.page==="dashboard")content=dashboard();
  else if(state.page==="play")content=playSetup();
  else if(state.page==="match")content=state.match?.status==="complete"?matchSummary():currentMatchMarkup();
  else if(state.page==="review")content=matchReviewPage();
  else if(state.page==="history")content=historyPage();
  else if(state.page==="library")content=libraryPage();
  else if(state.page==="ai")content=aiPage();
  else if(state.page==="training")content=jdcLandingPage();
  else if(state.page==="training-detail")content=jdcDetailsPage();
  else if(state.page==="doubles-detail")content=doublesDetailsPage();
  else if(state.page==="doubles-game")content=doublesGamePage();
  else if(state.page==="jdc")content=jdcGamePage();
  else if(state.page==="stats")content=simplePage("Statistics","Track your scoring, finishing and consistency.","▥","Your performance dashboard");
  else content=simplePage("Match History","Every match, every leg and every improvement.","◷","Your match history");

  app.innerHTML=`<style>${jdcStyles()}</style><div class="app-shell ${state.page==="match"?"match-active":""} ${state.page==="jdc"?"jdc-active":""} ${state.colourTheme==="blue"?"theme-blue":""}"><header class="topbar"><button class="brand" data-action="dashboard"><span class="brand-mark">◎</span><span>DARTS <b>BOT</b><small>YOUR GAME. YOUR PROGRESS.</small></span></button><button class="profile-button" aria-label="Profile">MB</button></header><main>${content}</main><nav class="bottom-nav" aria-label="Main navigation">${navItems.map(([page,icon,label])=>`<button class="${state.page===page?"current":""}" data-action="${page}"><span>${icon}</span><small>${label}</small></button>`).join("")}</nav><footer>DARTS BOT <span>·</span> BUILDING YOUR GAME, ONE VISIT AT A TIME</footer></div>`;

  app.querySelectorAll("[data-action]").forEach(el=>el.addEventListener("click",()=>{
    const a=el.dataset.action;
    if(a==="start-match")startMatch();
    else if(a==="training-jdc-details")setPage("training-detail");
    else if(a==="training-doubles-details")setPage("doubles-detail");
    else if(a==="doubles-start")startDoublesPractice();
    else if(a==="doubles-target"){state.doublesTarget=Number(el.dataset.doublesTarget);render();}
    else if(a==="doubles-confirm")doublesConfirmVisit();
    else if(a==="doubles-undo")doublesUndoVisit();
    else if(a==="doubles-save")saveDoublesPractice();
    else if(a==="doubles-exit"){if(confirm("Exit this practice? Your unfinished session will not be saved.")){state.doubles=null;setPage("training");}}
    else if(a==="start-jdc"){startJdc();setPage("jdc");}
    else if(a==="jdc-undo")jdcUndoVisit();
    else if(a==="jdc-confirm-visit")jdcConfirmVisit();
    else if(a==="jdc-finish")saveJdcSession();
    else if(a==="jdc-abandon"){if(confirm("Exit this JDC attempt? Your unfinished attempt will not be saved.")){state.jdc=null;setPage("training");}}

    else if(a==="retry-save")saveCompletedMatch();
    else if(a==="refresh-history")loadMatchHistory();
    else if(a==="refresh-ai")loadAiProfile();
    else if(a==="load-more-history"){state.historyVisible+=5;render();}
    else if(a==="back-history")setPage("history");
    else if(a==="submit-visit")submitPlayerVisit();
    else if(a==="confirm-total")submitTotalVisit();
    else if(a==="record-checkout")recordManualCheckout();
    else if(a==="cancel-checkout"){state.checkoutModal=false;render();}
    else if(a==="undo")undoRound();
    else if(a==="clear-darts"){state.dartSelections=[];render();}
    else if(a==="abandon-match"){if(state.botTimer)clearTimeout(state.botTimer);state.botTimer=null;state.match=null;state.undoStack=[];setPage("play");}
    else if(a==="new-match"){if(state.botTimer)clearTimeout(state.botTimer);state.botTimer=null;state.match=null;state.undoStack=[];setPage("play");}
    else setPage(a);
  }));
  app.querySelector("#history-month")?.addEventListener("change", el => { state.historyMonth = el.target.value; state.historyVisible = 5; render(); });
  app.querySelector("#match-setup")?.addEventListener("change",el=>{state.selectedSetupId=el.target.value;render();});
  app.querySelector("#equipment-form")?.addEventListener("submit",el=>{el.preventDefault();saveLibEquipment(el.currentTarget);});
  app.querySelector("#setup-form")?.addEventListener("submit",el=>{el.preventDefault();saveLibSetup(el.currentTarget);});
  app.querySelectorAll("[data-lib-edit]").forEach(el=>el.addEventListener("click",()=>{state.editingEquipmentId=el.dataset.libEdit;render();}));
  app.querySelectorAll("[data-lib-cancel]").forEach(el=>el.addEventListener("click",()=>{state.editingEquipmentId=null;render();}));
  app.querySelectorAll("[data-lib-del]").forEach(el=>el.addEventListener("click",async()=>{if(!confirm("Delete this equipment item? Historical match snapshots remain unchanged."))return;try{await apiRequest("/api/equipment",{method:"POST",body:JSON.stringify({action:"delete",id:el.dataset.libDel})});await loadLibrary();}catch(e){state.libraryError=e.message;render();}}));
  app.querySelectorAll("[data-setup-default]").forEach(el=>el.addEventListener("click",()=>setDefaultSetup(el.dataset.setupDefault)));
  app.querySelectorAll("[data-setup-edit]").forEach(el=>el.addEventListener("click",()=>{state.editingSetupId=el.dataset.setupEdit;render();app.querySelector("#setup-builder")?.scrollIntoView({behavior:"smooth"});}));
  app.querySelectorAll("[data-setup-cancel]").forEach(el=>el.addEventListener("click",()=>{state.editingSetupId=null;render();}));
  app.querySelectorAll("[data-setup-del]").forEach(el=>el.addEventListener("click",async()=>{if(!confirm("Delete this saved setup? Historical match snapshots remain unchanged."))return;try{await apiRequest("/api/setups",{method:"POST",body:JSON.stringify({action:"delete",id:el.dataset.setupDel})});if(state.selectedSetupId===el.dataset.setupDel)state.selectedSetupId="";await loadLibrary();}catch(e){state.libraryError=e.message;render();}}));
  app.querySelectorAll("[data-match-id]").forEach(el => el.addEventListener("click", () => openMatchReview(el.dataset.matchId)));
  app.querySelectorAll("[data-jdc-choice]").forEach(el=>el.addEventListener("click",()=>jdcSelectDart(Number(el.dataset.jdcPosition),el.dataset.jdcChoice)));
  app.querySelectorAll("[data-doubles-choice]").forEach(el=>el.addEventListener("click",()=>doublesSelect(Number(el.dataset.doublesPosition),el.dataset.doublesChoice)));
  app.querySelectorAll("[data-doubles-target]").forEach(el=>el.addEventListener("click",()=>{state.doublesTarget=Number(el.dataset.doublesTarget);render();}));
  app.querySelectorAll("[data-dart-code]").forEach(el=>el.addEventListener("click",()=>{
    if(state.dartSelections.length<3 && !previewDartEntry().ended){state.dartSelections.push(el.dataset.dartCode);render();}
  }));
  app.querySelectorAll("[data-clear-slot]").forEach(el=>el.addEventListener("click",()=>{
    const i=Number(el.dataset.clearSlot);state.dartSelections.splice(i,1);render();
  }));
  app.querySelectorAll("[data-checkout-darts]").forEach(el=>el.addEventListener("click",()=>{
    state.checkoutDarts=Number(el.dataset.checkoutDarts);render();
  }));
  app.querySelectorAll("[data-checkout-attempts]").forEach(el=>el.addEventListener("click",()=>{
    state.checkoutAttempts=Number(el.dataset.checkoutAttempts);render();
  }));
  app.querySelectorAll("[data-mode]").forEach(el=>el.addEventListener("click",()=>{state.entryMode=el.dataset.mode;state.notice="";render();}));
  app.querySelectorAll("[data-key]").forEach(el=>el.addEventListener("click",()=>{
    const k=el.dataset.key;
    if(k==="back")state.scoreInput=state.scoreInput.slice(0,-1);
    else if(state.scoreInput.length<3)state.scoreInput+=k;
    if(Number(state.scoreInput)>180)state.scoreInput=state.scoreInput.slice(0,-k.length);
    render();
  }));
  app.querySelector("#bot-delay")?.addEventListener("change", el=>{state.botDelay=Number(el.target.value);localStorage.setItem("dartsbot_bot_delay",String(state.botDelay));});
  app.querySelector("#display-layout")?.addEventListener("change", el=>{state.displayLayout=el.target.value;localStorage.setItem("dartsbot_display_layout",state.displayLayout);});
  app.querySelector("#colour-theme")?.addEventListener("change", el=>{state.colourTheme=el.target.value;localStorage.setItem("dartsbot_colour_theme",state.colourTheme);render();});
  app.querySelectorAll("[data-opponent]").forEach(el=>el.addEventListener("click",()=>{state.opponent=el.dataset.opponent;render();if(state.opponent==="personal")loadAiProfile();}));
  app.querySelectorAll("[data-level]").forEach(el=>el.addEventListener("click",()=>{state.level=Number(el.dataset.level);render();}));
  app.querySelectorAll("[data-game]").forEach(el=>el.addEventListener("click",()=>{state.game=Number(el.dataset.game);render();}));
  app.querySelectorAll("[data-legs]").forEach(el=>el.addEventListener("click",()=>{state.legs=Number(el.dataset.legs);render();}));
}
if (state.apiToken) connectApi(state.apiToken);
else render();