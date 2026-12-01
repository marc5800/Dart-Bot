import test from "node:test";
import assert from "node:assert/strict";
import {
  BOT_LEVELS, createLeg, applyVisit, applyTotalVisit, undoVisit, threeDartAverage,
  summariseLeg, generateBotVisit, createMatch, checkoutRoute
} from "./engine.js";

test("official bot level bands and checkout defaults", () => {
  assert.deepEqual(BOT_LEVELS[3], { averageMin: 72, averageMax: 78, peakDarts: 20, normalMaxDarts: 24 });
  assert.equal(BOT_LEVELS[7].averageMax, 106);
  assert.equal(BOT_LEVELS[1].peakDarts, 25);
  assert.equal(BOT_LEVELS[7].normalMaxDarts, 18);
});

test("ordinary visit reduces score and counts actual darts", () => {
  let leg = createLeg(501);
  leg = applyVisit(leg, [{score:60},{score:20},{score:5}]);
  assert.equal(leg.remaining, 416);
  assert.equal(leg.dartsThrown, 3);
  assert.equal(threeDartAverage(leg), 85);
});

test("bust below zero restores visit score but counts darts", () => {
  let leg = createLeg(40);
  leg = applyVisit(leg, [{score:10},{score:10},{score:21}]);
  assert.equal(leg.remaining, 40);
  assert.equal(leg.pointsScored, 0);
  assert.equal(leg.dartsThrown, 3);
  assert.equal(leg.visits[0].bustReason, "score_below_zero");
});

test("double-out leaves one is a bust", () => {
  let leg = applyVisit(createLeg(3), [{score:2},{score:0},{score:0}]);
  assert.equal(leg.remaining, 3);
  assert.equal(leg.visits[0].bustReason, "leave_one");
});

test("double-out requires final dart to be a double", () => {
  let leg = applyVisit(createLeg(20), [{score:20}]);
  assert.equal(leg.remaining, 20);
  assert.equal(leg.visits[0].bustReason, "finish_not_on_double");
});

test("double-out checkout succeeds on a double", () => {
  let leg = applyVisit(createLeg(40), [{score:8},{score:16},{score:16,isDouble:true}]);
  assert.equal(leg.remaining, 0);
  assert.equal(leg.finished, true);
  assert.equal(leg.dartsThrown, 3);
});

test("double-in requires a double before scoring", () => {
  let leg = createLeg(40, {doubleIn:true, doubleOut:true});
  leg = applyVisit(leg, [{score:20},{score:10},{score:10,isDouble:true}]);
  assert.equal(leg.opened, true);
  assert.equal(leg.remaining, 30);
});

test("undo restores prior visit state", () => {
  let leg = createLeg(501);
  leg = applyVisit(leg, [{score:60},{score:60},{score:60}]);
  leg = undoVisit(leg);
  assert.equal(leg.remaining, 501);
  assert.equal(leg.dartsThrown, 0);
});

test("match validates setup and snapshots opponent", () => {
  const match = createMatch({game:501, legsToWin:3, opponent:{type:"standard",level:3}});
  assert.equal(match.currentLeg.remaining, 501);
  assert.equal(match.opponent.level, 3);
});

test("bot visit returns a legal visit score", () => {
  const result = generateBotVisit({level:3, rng:()=>0.5});
  assert.ok(result.score >= 0 && result.score <= 180);
  assert.ok(Array.isArray(result.darts));
  assert.ok(result.darts.length >= 1 && result.darts.length <= 3);
  assert.equal(result.dartsThrown, result.darts.length);
  assert.equal(result.dartsThrown, 3);
});


test("bot visits contain individual dart outcomes, not synthetic totals", () => {
  let seed = 12345;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const result = generateBotVisit({ level: 3, remaining: 501, rng });
  assert.ok(result.darts.length >= 1 && result.darts.length <= 3);
  assert.equal(result.dartsThrown, result.darts.length);
  for (const dart of result.darts) {
    assert.ok(Number.isInteger(dart.score));
    assert.ok(dart.score >= 0 && dart.score <= 60);
  }
});

test("bot difficulty profiles include agreed 501 finishing targets", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(BOT_LEVELS).map(([level, p]) => [level, [p.peakDarts, p.normalMaxDarts]])),
    { 1: [25, 30], 2: [22, 27], 3: [20, 24], 4: [18, 22], 5: [17, 20], 6: [16, 19], 7: [15, 18] }
  );
});


test("total-score entry applies 78 from 248 and records a valid three-dart visit", () => {
  const leg = applyTotalVisit(createLeg(501), 78);
  const afterThreeVisits = applyTotalVisit(applyTotalVisit(applyTotalVisit(createLeg(501), 100), 100), 53);
  const visit = applyTotalVisit({ ...createLeg(501), remaining: 248 }, 78);
  assert.equal(visit.remaining, 170);
  assert.equal(visit.visits[0].pointsScored, 78);
  assert.equal(visit.visits[0].dartsThrown, 3);
  assert.equal(visit.visits[0].totalEntry, true);
  assert.equal(leg.remaining, 423);
  assert.equal(afterThreeVisits.remaining, 248);
});

test("total-score entry busts when it leaves one", () => {
  const leg = applyTotalVisit({ ...createLeg(501), remaining: 79 }, 78);
  assert.equal(leg.remaining, 79);
  assert.equal(leg.visits[0].bust, true);
  assert.equal(leg.visits[0].pointsScored, 0);
});


test("legacy Android browser compatibility: total entry, undo and bot visit work without Array.at", () => {
  const originalAt = Array.prototype.at;
  try {
    Array.prototype.at = undefined;
    let leg = createLeg(501);
    leg = applyTotalVisit(leg, 100);
    assert.equal(leg.remaining, 401);
    leg = applyTotalVisit(leg, 100);
    assert.equal(leg.remaining, 301);
    const undone = undoVisit(leg);
    assert.equal(undone.remaining, 401);
    const bot = generateBotVisit({ level: 3, remaining: 277, rng: () => 0.5 });
    assert.ok(bot.darts.length > 0);
  } finally {
    Array.prototype.at = originalAt;
  }
});

test("application source does not rely on Array.at for tablet browser compatibility", async () => {
  const { readFile } = await import("node:fs/promises");
  const main = await readFile(new URL("./main.js", import.meta.url), "utf8");
  const engine = await readFile(new URL("./engine.js", import.meta.url), "utf8");
  assert.equal(main.includes(".at("), false);
  assert.equal(engine.includes(".at("), false);
});


test("checkout suggestions support 170 and reject scores outside the checkout range", () => {
  const route = checkoutRoute(170);
  assert.ok(Array.isArray(route));
  assert.equal(route.reduce((sum, dart) => sum + dart.score, 0), 170);
  assert.ok(route.length >= 1 && route.length <= 3);
  assert.ok(route[route.length - 1].isDouble);
  assert.equal(checkoutRoute(171), null);
  assert.equal(checkoutRoute(1), null);
  assert.equal(checkoutRoute(0), null);
});

test("total-score entry can move from 221 to 170 without a bust", () => {
  const fromFifty = applyTotalVisit({ ...createLeg(501), remaining: 221 }, 50);
  const fromFiftyOne = applyTotalVisit({ ...createLeg(501), remaining: 221 }, 51);
  const fromFiftyTwo = applyTotalVisit({ ...createLeg(501), remaining: 221 }, 52);
  assert.equal(fromFifty.remaining, 171);
  assert.equal(fromFiftyOne.remaining, 170);
  assert.equal(fromFiftyTwo.remaining, 169);
  assert.equal(fromFiftyOne.visits[0].bust, false);
});


test("checkout routes use the agreed conventional priorities", () => {
  assert.deepEqual(checkoutRoute(60).map(d => d.label), ["S20", "D20"]);
  assert.deepEqual(checkoutRoute(52).map(d => d.label), ["S12", "D20"]);
  assert.deepEqual(checkoutRoute(100).map(d => d.label), ["T20", "D20"]);
  assert.deepEqual(checkoutRoute(170).map(d => d.label), ["T20", "T20", "BULL"]);
  assert.deepEqual(checkoutRoute(40, 1).map(d => d.label), ["D20"]);
});

test("checkout route respects darts remaining in the visit", () => {
  assert.equal(checkoutRoute(100, 1), null);
  assert.deepEqual(checkoutRoute(40, 1).map(d => d.label), ["D20"]);
  assert.equal(checkoutRoute(70, 1), null);
  assert.deepEqual(checkoutRoute(70, 2).map(d => d.label), ["T18", "D8"]);
});

test("all seven bot levels are accepted by bot visit generation", () => {
  for (let level = 1; level <= 7; level++) {
    const visit = generateBotVisit({ level, remaining: 501, rng: () => 0.5 });
    assert.ok(visit.darts.length >= 1 && visit.darts.length <= 3);
  }
});


test("play setup exposes all seven selectable standard bot levels", async () => {
  const { readFile } = await import("node:fs/promises");
  const main = await readFile(new URL("./main.js", import.meta.url), "utf8");
  const engine = await readFile(new URL("./engine.js", import.meta.url), "utf8");
  assert.match(main, /Object\.entries\(BOT_LEVELS\)/);
  assert.match(main, /data-level="\$\{level\}"/);
  assert.match(main, /state\.level=Number\(el\.dataset\.level\)/);
  assert.match(engine, /averageMax: 106/);
});

test("checkout display recalculates from individually selected darts", async () => {
  const { readFile } = await import("node:fs/promises");
  const main = await readFile(new URL("./main.js", import.meta.url), "utf8");
  assert.match(main, /checkoutSuggestion\(remaining, selectedCodes=\[\]\)/);
  assert.match(main, /checkoutSuggestion\(leg\.player\.remaining,state\.entryMode==="darts"\?state\.dartSelections:\[\]\)/);
  assert.match(main, /const dartsLeft=3-selectedCodes\.length/);
  assert.match(main, /"NO CHECKOUT"/);
});


test("undo cancels a pending bot timer and stale callbacks require bot turn", async () => {
  const { readFile } = await import("node:fs/promises");
  const main = await readFile(new URL("./main.js", import.meta.url), "utf8");
  assert.match(main, /if\(state\.botTimer\)\{clearTimeout\(state\.botTimer\);state\.botTimer=null;\}\s*state\.match=state\.undoStack\.pop\(\)/);
  assert.match(main, /state\.match\.currentLeg\.activeTurn!=="bot"\)return/);
  assert.match(main, /state\.dartSelections=\[\];\s*state\.scoreInput=""/);
});
