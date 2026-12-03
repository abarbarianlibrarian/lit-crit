/*
 * Test generator (/test/build/, Dec 2026): builds a full 65-question, 100-point practice test on demand
 * from the question bank (assets/data/qbank.json, the Quick quiz's) and assets/data/testgen.json
 * (testgen_data in build.py: each question's category, level, prize eligibility and reading-list group).
 * Nothing is sent anywhere: the test is put together in this browser.
 *
 * Blueprint (Style Guide, uil-practice-test skill):
 *   Part 1: 30 questions, 1 point. Literary terms 16, literary history 6 (myth and Bible count here),
 *     prizes 4, authors and works 4. In the UIL mix, released reprints at UIL's rate (Invitational 20,
 *     District and Region 15, State 12), mostly from the same level or lower and a few years old, the rest
 *     approved practice questions. A keyed prize winner must fall in the level's prize range.
 *   Part 2: 20 questions, 2 points, on this year's reading list (approved practice questions):
 *     short stories 6 (one per story; Invitational and District use only the early-season stories),
 *     play 6 (plot 2, quotation 2, character 1, device 1), poet 8 on one or two printed poems.
 *   Part 3: 15 questions, 2 points, on 3 poems (4 at State): about one released poem (UIL's repeat rate),
 *     the rest practice poems; devices about 6, sound and rhyme 3, form 2, meter 2, locating 1, and at most
 *     2 interpretation questions (line meaning, speaker, theme, tone). This year's poet is never in Part 3.
 *   Whole test: no two questions share a correct answer; keys spread across A-E with no more than three
 *   of one letter in a row where the order allows; the key is the uniquely longest choice on at most
 *   about 1 question in 7. Released questions are never edited.
 *   Parts 1 and 3 each have their own source (Katy, Dec 3, 2026): UIL mix, Official only (released
 *   questions; Part 3 prints released poems with their questions as they were) or Practice only (approved
 *   practice questions). Part 2 is always this year's reading list, so always approved practice questions.
 *
 *   Essay (optional, Katy, Dec 3, 2026): a released tie-breaking essay prompt from the same level (any level if
 *   none), from an earlier season, with its text and an essay box. Not scored. The essay is saved per test in
 *   litcrit-gen-essays-v1 (essay.js, synced by auth.js), so it never replaces the student's essay on the
 *   prompt's own page.
 *
 * Printing (Katy, Dec 3, 2026): "Print test" lays the test out like a released UIL test (cover, Part 1 in two
 *   columns, Part 2 with the reading list, "Items x-y refer to" poem blocks, Part 3, the tie-breaking essay
 *   page), following the practice-test PDF builder (claude/practice-test-tools/build.py, measured from the
 *   released 2021 District test). "Print answer key" prints the key page on its own, followed (when the test
 *   has an essay) by the judges' notes for that prompt, in the released scoring guides' layout (Katy, Dec 3,
 *   2026). The notes come from scoring-guides/essay-notes.json; on screen they sit folded under the essay box. Both use the browser's
 *   print dialog (print or save as PDF); the running header and page numbers need a browser that supports
 *   @page margin boxes (Chrome and Edge 131+); elsewhere they're left off.
 *
 * Storage: litcrit-gen-v1 { "<test id>": {id, lv, src: {1: source, 3: source}, essay: prompt id, made, items: [[question id, section, passage id]],
 *   notes: [..], ans: {question id: letter}, scored: 0|1, res: {score, total, right, graded}, when} },
 * synced to the student's account by auth.js. Answering and scoring are quiz.js's (window.litcritInitQuiz),
 * with this test's own store, so generated tests never touch the released tests' answers or scores.
 */
(window.litcritReady || Promise.resolve()).then(function () {
  var root = document.querySelector("[data-testgen]");
  if (!root) return;
  var KEY = "litcrit-gen-v1", ESSAYS = "litcrit-gen-essays-v1";
  var MIXES = { uil: "UIL mix", official: "Official only", practice: "Practice only" };
  // Tests built before Dec 3, 2026 (late afternoon) had one source for the whole test ("mix").
  function srcOf(t) { return t.src || { 1: t.mix, 3: t.mix }; }
  function srcLabel(t) {
    var s = srcOf(t);
    return s[1] === s[3] ? "Parts 1 and 3: " + MIXES[s[1]] : "Part 1: " + MIXES[s[1]] + " · Part 3: " + MIXES[s[3]];
  }
  var SECTION = { N: "Novel", Y: "Play", B: "Poetry" };
  var bank = null, meta = null, byId = {};

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save(all) { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function lines(s) { return esc(String(s || "").trim()).replace(/\n/g, "<br>"); }
  function $(sel) { return root.querySelector(sel); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function m(q) { return meta.m[q.i] || ["", -1, 0, "", "", 1]; }
  function sub(q) { var k = m(q)[1]; return k >= 0 ? meta.subs[k] : ""; }
  function dateLabel(t) { return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }); }
  function springYear() { var y = (meta.season.match(/\d{4}/g) || []).pop(); return y ? +y : new Date().getFullYear(); }

  // ---------------------------------------------------------------- answers, keys and choice lengths
  // Everything a question's correct answer is, as in the Quick quiz. Line numbers and rhyme schemes
  // ("lines 3-4", "abab") aren't answers in that sense, so they don't count.
  function answerKeys(q) {
    if (q._k) return q._k;
    var keys = [];
    q.a.split("").forEach(function (L) {
      var t = q.c[q.l.indexOf(L)];
      if (t == null) return;
      t = String(t).replace(/<[^>]+>/g, "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, " ").trim().replace(/^(the|an?) /, "");
      if (t && !/\d/.test(t) && !/^[a-h]{3,}( [a-h]+)*$/.test(t) && !/^(all|none) of the above/.test(t)) keys.push("x:" + t);
    });
    (q.ta || []).forEach(function (id) { keys.push("t:" + id); });
    return (q._k = keys.concat(q.ak || []));
  }
  function keyLetter(q) { return q.a.charAt(0); }
  function keyLongest(q) {
    var k = q.l.indexOf(keyLetter(q)), len = function (s) { return String(s || "").replace(/<[^>]+>/g, "").length; };
    if (k < 0) return false;
    return q.c.every(function (c, i) { return i === k || len(c) < len(q.c[k]); });
  }

  // ---------------------------------------------------------------- picking questions
  // One context per test: answers used, keys by letter, keys that are the longest choice.
  function Ctx() { this.used = {}; this.letters = { A: 0, B: 0, C: 0, D: 0, E: 0 }; this.longest = 0; this.n = 0; this.ids = {}; }
  Ctx.prototype.clash = function (q) {
    if (this.ids[q.i]) return true;
    var k = answerKeys(q);
    for (var i = 0; i < k.length; i++) if (this.used[k[i]]) return true;
    return false;
  };
  Ctx.prototype.add = function (q) {
    var self = this;
    answerKeys(q).forEach(function (k) { self.used[k] = 1; });
    this.ids[q.i] = 1;
    this.letters[keyLetter(q)] = (this.letters[keyLetter(q)] || 0) + 1;
    if (keyLongest(q)) this.longest++;
    this.n++;
  };
  // Choose up to n questions from cands. Each dim sorts a question into a bucket ({of: q -> bucket}):
  //   want {bucket: count}: buckets below their count score up, full ones score down (or are skipped if hard);
  //   each: no more than this many per bucket (hard);
  //   shared: an object that keeps the counts across calls (a limit for the whole test, not one call).
  // Random spread, key balance and the longest-key limit break ties.
  function choose(ctx, cands, n, dims, extra) {
    var out = [], counts = dims.map(function (dim) { return dim.shared || {}; });
    while (out.length < n) {
      var best = null, bestScore = -Infinity;
      for (var c = 0; c < cands.length; c++) {
        var q = cands[c];
        if (q._picked || ctx.clash(q)) continue;
        var s = Math.random() + (extra ? extra(q) : 0), skip = false;
        for (var d = 0; d < dims.length && !skip; d++) {
          var dim = dims[d], b = dim.of(q);
          if (b == null) continue;
          var have = counts[d][b] || 0;
          if (dim.each && have >= dim.each) { skip = true; break; }
          if (dim.want) {
            var t = dim.want[b];
            if (t == null) { if (dim.hard) skip = true; else s -= 0.8; }
            else if (have < t) s += 2.5;
            else if (dim.hard) skip = true;
            else s -= 3;
          }
        }
        if (skip) continue;
        s -= 0.8 * ((ctx.letters[keyLetter(q)] || 0) - ctx.n / 5);
        if (keyLongest(q) && ctx.longest + 1 > Math.max(1, Math.round((ctx.n + 1) / 7))) s -= 5;
        if (s > bestScore) { bestScore = s; best = q; }
      }
      if (!best) break;
      best._picked = true;
      ctx.add(best);
      out.push(best);
      dims.forEach(function (dim, d) { var b = dim.of(best); if (b != null) counts[d][b] = (counts[d][b] || 0) + 1; });
    }
    return out;
  }

  // Part 2 and 3 question types, from the released-test subcategories.
  function kind(q) {
    var s = sub(q);
    if (/^Plot/.test(s)) return "plot";
    if (/^Character/.test(s)) return "char";
    if (/^Quotation/.test(s)) return "quote";
    if (/^(Rhetorical|Literary device|Allusion|Imagery)/.test(s)) return "dev";
    if (/^(Rhyme)/.test(s)) return "sound";
    if (/^Meter/.test(s)) return "meter";
    if (/^(Form|Structure)/.test(s)) return "form";
    if (/^Locate/.test(s)) return "locate";
    if (/^(Line\/passage|Speaker|Theme|Tone|Overall)/.test(s)) return "interp";
    return "other";
  }
  // Released Part 3 / poem sets keep their order; practice questions go in the order of the lines they cite.
  function lineOf(q) { var x = /\blines?\s+(\d+)/i.exec(q.q); return x ? +x[1] : 999; }
  function byLines(a, b) { return lineOf(a) - lineOf(b); }
  function hasText(pid) { var p = bank.poems[pid]; return !!(p && p[2]); }
  function byPoet(pid) { var p = bank.poems[pid]; return !!(p && p[3].some(function (a) { return meta.poet.indexOf(a) >= 0; })); }

  // ---------------------------------------------------------------- the three parts
  function part1(ctx, lv, mix, notes) {
    var spring = springYear(), REPRINTS = [20, 20, 15, 15, 12];
    var nOff = mix === "official" ? 30 : mix === "practice" ? 0 : REPRINTS[lv];
    function cat(q) { var c = m(q)[0]; return c === "M" ? "H" : c || "T"; }
    function fits(q) { return m(q)[0] !== "P" || (m(q)[2] & (1 << lv)); }
    var off = bank.q.filter(function (q) {
      if (q.p !== 1 || q.pr || !m(q)[0] || !fits(q)) return false;
      return bank.tests[q.t][2] < spring;   // never from this season
    });
    var pr = bank.q.filter(function (q) { return q.p === 1 && q.pr && fits(q); });
    var target = { T: 16, H: 6, P: 4, A: 4 };
    function weight(q) {   // reprints: same level or lower, typically about four years old
      if (q.pr) return 0;
      var tl = meta.tl[q.t], age = spring - bank.tests[q.t][2];
      return (tl <= lv ? 0.6 : -0.6) + (age >= 2 && age <= 8 ? 0.5 : 0);
    }
    // New (practice) questions first, then reprints for what each category still needs.
    var got = nOff < 30 ? choose(ctx, pr, 30 - nOff, [{ of: cat, want: target }]) : [];
    var left = {};
    Object.keys(target).forEach(function (c) { left[c] = Math.max(0, target[c] - got.filter(function (q) { return cat(q) === c; }).length); });
    if (mix !== "practice") {
      got = got.concat(choose(ctx, off, 30 - got.length, [{ of: cat, want: left }], weight));
      if (got.length < 30) got = got.concat(choose(ctx, off, 30 - got.length, [], weight));
    }
    if (got.length < 30) notes.push("Part 1 has " + got.length + " questions: there aren’t enough " +
      (mix === "practice" ? "approved practice questions" : "questions that fit this level") + " yet.");
    return shuffle(got).map(function (q) { return { q: q, sec: "", pa: "" }; });
  }

  function part2(ctx, lv, notes) {
    // Always this year's reading list: approved practice questions only.
    var out = [];
    var pr = bank.q.filter(function (q) { return q.p === 2 && q.pr && m(q)[3]; });
    function story(q) { return m(q)[4]; }
    // Short stories: one question per story, early-season stories only before Region.
    var nov = pr.filter(function (q) { return m(q)[3] === "N" && (lv > 2 || m(q)[5]); });
    var nWant = { plot: 2, char: 2, quote: 1, dev: 1 };
    var got = choose(ctx, nov, 6, [{ of: story, each: 1 }, { of: kind, want: nWant }]);
    if (got.length < 6) got = got.concat(choose(ctx, nov, 6 - got.length, [{ of: story, each: 2 }, { of: kind, want: nWant }]));
    got.sort(function (a, b) { return story(a) < story(b) ? -1 : story(a) > story(b) ? 1 : 0; });
    got.forEach(function (q) { out.push({ q: q, sec: "N", pa: "" }); });
    // Play: plot 2, quotation 2, character 1, device 1, spread across scenes.
    var play = pr.filter(function (q) { return m(q)[3] === "Y"; });
    var yg = choose(ctx, play, 6, [{ of: story, each: 2 }, { of: kind, want: { plot: 2, quote: 2, char: 1, dev: 1 } }]);
    yg.sort(function (a, b) { return story(a).localeCompare(story(b), undefined, { numeric: true }) || byLines(a, b); });
    yg.forEach(function (q) { out.push({ q: q, sec: "Y", pa: "" }); });
    // Poet: 8 questions on one or two printed poems.
    var byPoem = {};
    pr.forEach(function (q) { if (m(q)[3] === "B" && hasText(story(q))) (byPoem[story(q)] = byPoem[story(q)] || []).push(q); });
    // The first passage is a full poem (one with 8 or more questions, not a two-line Meditation); half the
    // time it carries all 8, otherwise a second passage of any length takes 3 or 4.
    var poems = shuffle(Object.keys(byPoem).filter(function (p) { return byPoem[p].length >= 4; }));
    var big = poems.filter(function (p) { return byPoem[p].length >= 8 && !/^Meditations/.test(bank.poems[p][0]); });
    var chosen = big.length ? [big[0]] : poems.slice(0, 1);
    if (chosen.length && (byPoem[chosen[0]].length < 8 || Math.random() < 0.5)) {
      var second = poems.filter(function (p) { return p !== chosen[0]; })[0];
      if (second) chosen.push(second);
    }
    var bWant = { dev: 3, sound: 1, meter: 1, form: 1, interp: 2, locate: 1, other: 1 };
    var bDims = [{ of: kind, want: bWant, shared: {} }, { of: function (q) { return kind(q) === "interp" ? "i" : null; }, want: { i: 2 }, hard: true, shared: {} }];
    var sets = [], nB = 0;
    chosen.forEach(function (p, k) {
      var n = chosen.length === 1 ? 8 : k === 0 ? Math.min(4 + Math.round(Math.random()), byPoem[p].length) : Math.min(8 - nB, 4);
      sets.push(choose(ctx, byPoem[p], n, bDims));
      nB += sets[k].length;
    });
    // Short: top up from the poems already chosen, then (rarely) a further poem.
    for (var t = 0; t < sets.length && nB < 8; t++) { var more = choose(ctx, byPoem[chosen[t]], 8 - nB, bDims); sets[t] = sets[t].concat(more); nB += more.length; }
    for (var u = 0; u < poems.length && nB < 8; u++) {
      if (chosen.indexOf(poems[u]) >= 0) continue;
      var extra = choose(ctx, byPoem[poems[u]], 8 - nB, bDims);
      if (extra.length) { chosen.push(poems[u]); sets.push(extra); nB += extra.length; }
    }
    sets.forEach(function (set, k) {
      set.sort(byLines).forEach(function (q, j) { out.push({ q: q, sec: "B", pa: j === 0 ? chosen[k] : "" }); });
    });
    if (out.length < 20) notes.push("Part 2 has " + out.length + " questions: there aren’t enough approved practice questions on this year’s reading list yet.");
    return out;
  }

  function part3(ctx, lv, mix, notes) {
    var nPoems = lv === 4 ? 4 : 3, nOff;
    if (mix === "official") nOff = 6;   // as many released sets as it takes to reach 15
    else if (mix === "practice") nOff = 0;
    else nOff = lv <= 1 ? (Math.random() < 0.3 ? 2 : 1) : lv === 3 ? 1 : (Math.random() < 0.5 ? 1 : 0);
    var spring = springYear();
    // Poem sets: released ones by test and poem, practice ones by poem.
    var offSets = {}, prSets = {};
    bank.q.forEach(function (q) {
      if (q.p !== 3 || !q.po[0] || !hasText(q.po[0]) || byPoet(q.po[0])) return;
      if (q.pr) (prSets[q.po[0]] = prSets[q.po[0]] || []).push(q);
      else if (bank.tests[q.t][2] < spring) (offSets[q.t + ":" + q.po[0]] = offSets[q.t + ":" + q.po[0]] || []).push(q);
    });
    var want = { of: kind, want: { dev: 6, sound: 3, form: 2, meter: 2, locate: 1, interp: 2, other: 1 }, shared: {} };
    var interpCap = { of: function (q) { return kind(q) === "interp" ? "i" : null; }, want: { i: 2 }, hard: true, shared: {} };
    var blocks = [], left = 15, usedPoems = {};
    // Released poems first (their questions in their released order), then practice poems.
    var offKeys = shuffle(Object.keys(offSets).filter(function (k) { return offSets[k].length >= 3; }));
    var nO = 0;
    for (var i = 0; i < offKeys.length && nO < nOff && left > 0; i++) {
      var pid = offKeys[i].split(":")[1];
      if (usedPoems[pid]) continue;
      var room = Math.min(left, mix === "official" ? 6 : 5);
      var set = offSets[offKeys[i]].slice().sort(function (a, b) { return (+a.n || 0) - (+b.n || 0); });
      var got = choose(ctx, set, Math.min(room, set.length), mix === "official" ? [] : [want, interpCap]);
      if (!got.length) continue;
      blocks.push({ pid: pid, qs: got, off: true });
      usedPoems[pid] = 1; nO++; left -= got.length;
    }
    if (mix !== "official") {
      var prKeys = shuffle(Object.keys(prSets).filter(function (p) { return !usedPoems[p] && prSets[p].length >= 4; }));
      var poemsToGo = Math.max(1, nPoems - nO), k = 0;
      for (; k < prKeys.length && left > 0 && poemsToGo > 0; k++) {
        var p = prKeys[k], n = Math.min(Math.ceil(left / poemsToGo), prSets[p].length);
        var got2 = choose(ctx, prSets[p], n, [want, interpCap]);
        if (got2.length < Math.min(3, n)) continue;   // too few left after the answer and interpretation limits
        blocks.push({ pid: p, qs: got2 });
        left -= got2.length; poemsToGo--;
      }
      // Short: more questions on the practice poems already chosen, then one more poem.
      blocks.forEach(function (b) {
        if (left <= 0 || b.off) return;
        var more = choose(ctx, prSets[b.pid], left, [want, interpCap]);
        b.qs = b.qs.concat(more); left -= more.length;
      });
      for (; k < prKeys.length && left > 0 && blocks.length < nPoems + 2; k++) {   // at most two poems more than planned (released tests have up to 5)
        var got3 = choose(ctx, prSets[prKeys[k]], left, [want, interpCap]);
        if (got3.length) { blocks.push({ pid: prKeys[k], qs: got3 }); left -= got3.length; }
      }
    }
    var out = [];
    shuffle(blocks).forEach(function (b) {
      b.qs.sort(b.off ? function (x, y) { return (+x.n || 0) - (+y.n || 0); } : byLines)
        .forEach(function (q, j) { out.push({ q: q, sec: "", pa: j === 0 ? b.pid : "" }); });
    });
    if (left > 0) notes.push("Part 3 has " + (15 - left) + " questions: there weren’t enough poem sets to fill it.");
    return out;
  }

  // No more than three of one key letter in a row: swap a question in the run with another one in the same
  // block (Part 1, or one story, scene or poem) that has a different key. A passage's first question and
  // released Part 2/3 questions stay where they are.
  function fixRuns(items) {
    var cur = "";
    items.forEach(function (it, i) {
      if (it.q.p === 1) { it.blk = "p1"; return; }
      if (it.pa || it.q.p !== (items[i - 1] || { q: {} }).q.p || it.sec !== items[i - 1].sec) cur = "b" + i;
      it.blk = cur;
    });
    function L(i) { return keyLetter(items[i].q); }
    function movable(i) { var it = items[i]; return !it.pa && (it.q.p === 1 || it.q.pr); }
    function worstRun() {
      for (var i = 0, n = 1; i < items.length; i++) {
        n = i && L(i) === L(i - 1) ? n + 1 : 1;
        if (n > 3) return i;
      }
      return -1;
    }
    function runsOK(lo, hi) {
      for (var i = Math.max(0, lo - 3); i <= Math.min(items.length - 1, hi + 3); i++)
        if (i >= 3 && L(i) === L(i - 1) && L(i) === L(i - 2) && L(i) === L(i - 3)) return false;
      return true;
    }
    for (var tries = 0; tries < 40; tries++) {
      var end = worstRun();
      if (end < 0) return;
      var fixed = false;
      for (var a = end; a >= end - 3 && !fixed; a--) {
        if (!movable(a)) continue;
        for (var b = 0; b < items.length && !fixed; b++) {
          if (b === a || !movable(b) || items[b].blk !== items[a].blk || L(b) === L(a)) continue;
          var t = items[a]; items[a] = items[b]; items[b] = t;
          if (runsOK(Math.min(a, b), Math.max(a, b))) fixed = true;
          else { t = items[a]; items[a] = items[b]; items[b] = t; }
        }
      }
      if (!fixed) return;
    }
  }

  // A released essay prompt from this level (any level if none), not from this season, whose text isn't on
  // this year's reading list (Part 2's poems) or printed elsewhere on this test.
  function pickEssay(lv, items) {
    var taken = {};
    bank.q.forEach(function (q) { if (q.p === 2 && q.pr && m(q)[3] === "B") taken[m(q)[4]] = 1; });
    items.forEach(function (it) { (it.q.po || []).forEach(function (p) { taken[p] = 1; }); });
    var spring = springYear(), ok = meta.essays.filter(function (x) {
      return x[4] < spring && !(x[7] || []).some(function (p) { return taken[p]; });
    });
    var same = ok.filter(function (x) { return x[3] === lv; });
    var x = shuffle(same.length ? same : ok)[0];
    return x ? x[0] : "";
  }
  function essayOf(id) { for (var i = 0; i < meta.essays.length; i++) if (meta.essays[i][0] === id) return meta.essays[i]; return null; }

  function build(lv, src, withEssay) {
    bank.q.forEach(function (q) { q._picked = false; });
    var ctx = new Ctx(), notes = [];
    // Part 2 is chosen first: it has the fewest questions to choose from, so Parts 1 and 3 avoid its
    // answers rather than the other way round.
    var p2 = part2(ctx, lv, notes), p1 = part1(ctx, lv, src[1], notes), p3 = part3(ctx, lv, src[3], notes);
    var items = p1.concat(p2, p3);
    fixRuns(items);
    var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    return { id: id, lv: lv, src: src, essay: withEssay ? pickEssay(lv, items) : "", made: Date.now(), notes: notes, ans: {}, scored: 0,
             items: items.map(function (it) { return [it.q.i, it.sec, it.pa]; }) };
  }

  // ---------------------------------------------------------------- drawing a test
  function names(kind, ids, html) {
    return (ids || []).map(function (x) { var r = bank[kind][x]; return r ? '<a href="' + esc(r[1]) + '">' + (html ? r[0] : esc(r[0])) + "</a>" : ""; })
      .filter(Boolean).join(", ");
  }
  function passageHtml(pid) {
    var p = bank.poems[pid];
    if (!p) return "";
    var by = names("authors", p[3]);
    return '<div class="passage" id="passage-' + esc(pid) + '"><p class="passage-label">Passage</p>' +
      '<h3 class="passage-title"><a href="' + esc(p[1]) + '">' + esc(p[0]) + "</a></h3>" +
      (by ? '<p class="passage-by">by ' + by + "</p>" : "") + (p[2] || "") + "</div>";
  }
  function questionHtml(q, num, sec) {
    var pts = q.p === 1 ? 1 : 2;
    var choices = q.c.map(function (c, k) {
      var L = q.l.charAt(k);
      return '<li><button type="button" class="choice" data-letter="' + L + '" aria-pressed="false"><span class="cletter">' + L +
        '</span><span class="ctext">' + esc(c) + '</span><span class="cmark" aria-hidden="true"></span></button></li>';
    }).join("");
    var src = q.pr ? "Practice question written for this site"
      : 'From the <a href="' + esc(bank.tests[q.t][1]) + '">' + esc(bank.tests[q.t][0]) + "</a> test" + (q.n ? ", question " + esc(q.n) : "");
    var about = [names("works", q.w, true), names("authors", q.au)].filter(Boolean).join(", ");
    var terms = names("terms", q.tm);
    return '<li class="q" data-part="' + q.p + '"' + (sec ? ' data-section="' + SECTION[sec] + '"' : "") + ' data-qid="' + esc(q.i) +
      '" data-correct="' + esc(q.a) + '" data-points="' + pts + '"><div class="qnum">' + num + '</div><div class="qbody">' +
      '<p class="prompt">' + lines(q.q) + '</p><ol class="plain choices">' + choices + "</ol>" +
      '<p class="qresult" aria-live="polite"></p><div class="qlinks"><p class="qmeta">' + src + "</p>" +
      (about ? '<p class="qmeta">About: ' + about + "</p>" : "") + (terms ? '<p class="qmeta">Terms: ' + terms + "</p>" : "") +
      "</div></div></li>";
  }
  function title(t) { return meta.levels[t.lv] + " practice test"; }
  function counts(t) {
    var n = t.items.length, pts = t.items.reduce(function (s, it) { var q = byId[it[0]]; return s + (q ? (q.p === 1 ? 1 : 2) : 0); }, 0);
    return { n: n, pts: pts };
  }

  function showTest(t) {
    var missing = t.items.filter(function (it) { return !byId[it[0]]; }).length;
    var c = counts(t);
    var html = '<p class="eyebrow">Test</p><h1>' + esc(title(t)) + "</h1>" +
      '<p class="lede">Built ' + dateLabel(t.made) + " · " + srcLabel(t) + " · " + c.n + " questions · " + c.pts +
      " points" + (t.essay ? ", plus an essay" : "") + ". Choose an answer for each one, then press “Score test” in the score bar.</p>" +
      (t.notes.length || missing ? '<ul class="gen-notes">' + t.notes.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") +
        (missing ? "<li>" + missing + " question" + (missing === 1 ? " has" : "s have") + " since been taken off the site, so " + (missing === 1 ? "it’s" : "they’re") + " left out.</li>" : "") + "</ul>" : "") +
      '<p class="gen-back"><a href="./">← Build another test</a><span class="gen-print">' +
      '<button type="button" class="fc-btn small" data-print="test">Print test</button>' +
      '<button type="button" class="fc-btn small" data-print="key">' + (t.essay && essayOf(t.essay) && essayOf(t.essay)[8] ? "Print key and essay notes" : "Print answer key") + "</button></span></p>" +
      '<div class="quiz" data-key="gen:' + esc(t.id) + '"><div class="scorebar" data-scorebar data-test="1" hidden>' +
      '<div class="sb-main"><span class="sb-label">Score</span> <strong data-sb-score>0</strong><span class="sb-of"> / ' + c.pts + "</span></div>" +
      '<div class="sb-stats"><span data-sb-answered>0 of ' + c.n + ' answered</span><span data-sb-acc></span></div>' +
      '<button type="button" class="sb-clear" data-sb-clear hidden>Clear my answers</button>' +
      '<div class="sb-track" aria-hidden="true"><span class="sb-fill-right" data-sb-right></span><span class="sb-fill-wrong" data-sb-wrong></span></div>' +
      '</div><section class="report" data-report hidden></section>';
    var part = 0, open = false, num = 0;
    t.items.forEach(function (it) {
      var q = byId[it[0]];
      if (!q) return;
      num++;
      if (q.p !== part) {
        if (open) html += "</ol>";
        part = q.p;
        html += '<h2 class="letter">Part ' + part + ' <span class="count">' + (part === 1 ? "1 point each" : "2 points each") + "</span></h2>";
        open = false;
      }
      if (it[2]) { if (open) html += "</ol>"; html += passageHtml(it[2]); open = false; }
      if (!open) { html += '<ol class="plain questions">'; open = true; }
      html += questionHtml(q, num, it[1]);
    });
    if (open) html += "</ol>";
    html += "</div>";
    var ex = t.essay && essayOf(t.essay);
    if (ex) html += essayHtml(t, ex);
    $("[data-gen-builder]").hidden = true;
    var box = $("[data-gen-test]");
    box.innerHTML = html;
    box.hidden = false;
    var quiz = box.querySelector(".quiz");
    quiz.litcritStore = storeFor(t.id);
    var ed = box.querySelector("[data-essay]");
    if (ed && window.litcritEssaySetup) window.litcritEssaySetup(ed);
    whenQuiz(function () { window.litcritInitQuiz(quiz); });
    document.title = title(t) + " · " + document.title.split(" · ").pop();
    window.scrollTo(0, 0);
  }
  // Part 4: the released prompt, its text, and the essay box (assets/essay.js), as on a timed mock test.
  function essayHtml(t, x) {
    var tools = [["bold", "Bold", "Ctrl+B", "<b>B</b>"], ["italic", "Italic", "Ctrl+I", "<i>I</i>"], ["underline", "Underline", "Ctrl+U", "<u>U</u>"]]
      .map(function (b) { return '<button type="button" class="ess-tool" data-cmd="' + b[0] + '" aria-pressed="false" title="' + b[1] + " (" + b[2] + ')">' + b[3] + "</button>"; }).join("");
    var base = window.SITE_BASE || "/";
    return '<section class="mock-essay gen-essay" id="gen-essay"><h2 class="letter">Part 4: Essay <span class="count">tie-breaker, not scored</span></h2>' +
      '<p class="qmeta">From the <a href="' + esc(x[2]) + '">' + esc(x[1].replace(/\s*essay( prompt)?$/i, "")) + "</a> test</p>" +
      '<blockquote class="essay-prompt">' + x[5] + "</blockquote>" + x[6] +
      '<section class="essay-write" data-essay="' + esc(t.id) + '" data-essay-lazy data-essay-store="' + ESSAYS + '" data-title="' + esc(title(t) + " essay") + '">' +
      "<h2>Your essay</h2>" +
      '<p class="ess-guest muted" data-essay-guest hidden><a href="' + base + "account/?next=" + encodeURIComponent(location.pathname + location.search + "#gen-essay") +
      '">Sign in</a> to save your essays to your account and see them on any device. Without signing in, this essay stays in this browser only.</p>' +
      '<div class="ess-box"><div class="ess-bar" role="toolbar" aria-label="Formatting">' + tools + '<span class="ess-words" data-essay-words aria-live="off"></span></div>' +
      '<div class="ess-editor" data-essay-editor role="textbox" aria-multiline="true" aria-label="Your essay" spellcheck="true" data-placeholder="Start writing your essay here…"></div></div>' +
      '<div class="ess-foot"><span class="ess-status" data-essay-status aria-live="polite"></span>' +
      '<span class="ess-actions"><button type="button" class="fc-btn small" data-essay-copy>Copy text</button><button type="button" class="fc-link warn" data-essay-clear>Delete essay</button></span></div>' +
      "</section>" + (x[8] ? '<details class="gen-notes-box"><summary>Show the judges’ notes</summary><p class="muted">UIL’s notes for judges on this prompt. Write your essay first.</p>' +
        notesHtml(x) + "</details>" : "") + "</section>";
  }
  // ---------------------------------------------------------------- printing, in the released tests' format
  function poss(name) { return name ? name + (/s$/.test(name) ? "’" : "’s") : "the following"; }
  function choiceText(c) { c = esc(c); return /[.?!]["”’]?$/.test(c) ? c : c + "."; }
  function printItem(q, n) {
    return '<div class="pt-item"><p class="pt-stem"><span class="pt-n">' + n + ".</span>" + lines(q.q) + '</p><ol class="pt-ch">' +
      q.c.map(function (c, k) { return "<li><span>" + q.l.charAt(k) + ")</span>" + choiceText(c) + "</li>"; }).join("") + "</ol></div>";
  }
  function printPassage(pid, first, last, tag) {
    var p = bank.poems[pid];
    if (!p) return "";
    var who = (p[3] || []).map(function (a) { return bank.authors[a] ? bank.authors[a][0] : ""; }).filter(Boolean)[0] || "";
    return '<div class="pt-block"><hr class="pt-rule"><div class="pt-keep">' + (tag || "") +
      '<p class="pt-refer">Items ' + first + "–" + last + " refer to " + esc(poss(who)) + '</p><p class="pt-ptitle">' + esc(p[0]) + "</p></div>" +
      (p[2] || "") + "</div>";
  }
  function printDoc(t, mode) {
    var lv = meta.levels[t.lv], season = meta.season, rows = [];
    var num = 0;
    t.items.forEach(function (it) { var q = byId[it[0]]; if (q) rows.push({ q: q, sec: it[1], pa: it[2], n: ++num }); });
    var head = "Literary Criticism Practice Test  •  " + lv + " " + season + "  •  page ";
    var html = '<style>@page { size: letter; margin: 0.85in 0.8in 0.8in; @top-center { content: "' + head.replace(/"/g, "") + '" counter(page); } ' +
      '@bottom-left { content: "Lit Crit App practice test"; } @bottom-right { content: "PAGE " counter(page); } } ' +
      "@page :first { @top-center { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } }</style>";
    if (mode === "key") html = "<style>@page { size: letter; margin: 0.6in 0.9in; @top-center { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } }</style>";
    // The cover isn't counted: the first test page is page 1, as in the released tests.
    else html += "<style>@page :first { counter-reset: page 0; }</style>";
    if (mode === "key") {
      var col = function (a, b) {
        return '<ol class="pt-keycol" start="' + a + '">' + rows.slice(a - 1, b).map(function (r) { return "<li>" + esc(r.q.a) + "</li>"; }).join("") + "</ol>";
      };
      html += '<section class="pt-key"><p class="pt-keybanner">DO <b>NOT</b> DISTRIBUTE THIS <b>KEY</b> TO STUDENTS BEFORE OR DURING THE TEST.</p>' +
        '<h1 class="pt-title">Lit Crit App Practice Test</h1><p class="pt-sub">' + esc(lv) + " • " + esc(season) + "</p>" +
        '<div class="pt-keygrid">' + col(1, 30) + col(31, rows.length) + '<div class="pt-keynotes"><p><b>Please</b> note that the objective scores should not be altered to reflect the breaking of any ties. <i>Simply adjust ranking.</i></p>' +
        "<p>The thirty items in Part 1 are worth one point each.</p><p>The twenty items in Part 2 are worth two points each.</p><p>The fifteen items in Part 3 are worth two points each.</p>" +
        "<p>Built " + dateLabel(t.made) + " on the Lit Crit App study site (" + esc(srcLabel(t)) + "). Not an official UIL key.</p></div></div></section>";
      var ek = t.essay && essayOf(t.essay);
      if (ek && ek[8]) html += '<section class="pt-notes pt-newpage">' + notesHtml(ek) + "</section>";
      return html;
    }
    // Cover
    html += '<section class="pt-cover"><p class="pt-brand">LIT CRIT APP • PRACTICE TEST</p><h1>Literary Criticism</h1><p class="pt-level">' +
      esc(lv) + " • " + esc(season) + '</p><div class="pt-boxes">' + (meta.rl || []).map(function (r) {
        return '<div class="pt-box"><div>' + r[1] + '</div><p><b>' + esc((r[2] || r[0]).toUpperCase()) + "</b></p></div>";
      }).join("") + '</div><p class="pt-warn">DO NOT TURN THIS PAGE UNTIL YOU ARE INSTRUCTED TO DO SO!</p>' +
      '<p class="pt-note">Written for the Lit Crit App study site. Not an official UIL test.</p></section>';
    // Part 1
    var p1 = rows.filter(function (r) { return r.q.p === 1; }), p23 = rows.filter(function (r) { return r.q.p !== 1; });
    html += '<section class="pt-part"><h1 class="pt-title">Lit Crit App Practice Test</h1><p class="pt-sub">Literary Criticism • ' + esc(lv) + " • " + esc(season) + "</p>" +
      '<div class="pt-parthead"><b>Part 1: Knowledge of Literary Terms and of Literary History</b><b>' + p1.length + " items (1 point each)</b></div>" +
      '<div class="pt-cols">' + p1.map(function (r) { return printItem(r.q, r.n); }).join("") + "</div></section>";
    // Parts 2 and 3 run on in one pair of columns, as in the released tests
    var n2 = rows.filter(function (r) { return r.q.p === 2; }).length, n3 = rows.length - p1.length - n2;
    html += '<section class="pt-part pt-newpage"><div class="pt-parthead"><b>Part 2: The UIL Reading List</b><b>' + n2 + " items (2 points each)</b></div>" +
      '<div class="pt-rl">' + (meta.rl || []).map(function (r, k) { return '<p style="padding-left:' + (k * 0.75) + 'in">' + r[1] + (r[2] ? " by " + esc(r[2]) : "") + "</p>"; }).join("") + "</div>" +
      '<div class="pt-cols">';
    var lastSec = "", partShown = false;
    p23.forEach(function (r, i) {
      var tag = "";
      if (r.q.p === 3 && !partShown) {
        partShown = true;
        tag = '<p class="pt-p3"><b>Part 3: Ability in Literary Criticism</b><br><b class="pt-right">' + n3 + " items (2 points each)</b></p>";
      }
      if (r.pa) {
        var last = r.n;
        for (var j = i + 1; j < p23.length && !p23[j].pa && p23[j].q.p === r.q.p; j++) last = p23[j].n;
        html += printPassage(r.pa, r.n, last, tag);
      } else if (tag) {
        html += '<hr class="pt-rule">' + tag;
      } else if (r.q.p === 2 && r.sec !== lastSec && lastSec) {
        html += '<hr class="pt-rule">';
      }
      lastSec = r.sec;
      html += printItem(r.q, r.n);
    });
    var ex = t.essay && essayOf(t.essay);
    html += "</div>" + (ex ? '<p class="pt-next">The required tie-breaking essay prompt is found on the next page.</p>' : "") + "</section>";
    if (ex) {
      html += '<section class="pt-essay pt-newpage"><h2>Required Tie-Breaking Essay</h2>' +
        "<p><b>Note well: Contestants who do not write an essay will be disqualified even if they are not involved in any tie. " +
        "Any essay that does not demonstrate a sincere effort to discuss the assigned topic will be disqualified. " +
        "The judge(s) should note carefully this criterion when breaking ties: ranking of essays for tie-breaking purposes " +
        "should be based primarily on how well the topic has been addressed.</b></p>" +
        "<p>Three sheets of paper have been provided; your written response should reflect the <i>Handbook</i>’s notion that " +
        "an essay is a “moderately brief discussion of a restricted topic”: something more than just a few sentences.</p><hr>" +
        '<div class="pt-prompt">' + ex[5] + "</div>" + ex[6].replace(/<p class="passage-label">Text<\/p>/g, "") + "</section>";
    }
    return html;
  }
  // The judges' notes for a released essay prompt, as UIL prints them in the scoring guide.
  function notesHtml(x) {
    var n = x[8];
    return '<h2 class="pt-nh">Part 4: Tie-Breaking Essay</h2>' +
      "<p>These notes are not intended to be understood as a key for the Tie-Breaking Essay prompt; rather, they should serve " +
      "the judge(s) as a presentation of critical ideas that might appear in an essay responding to the prompt.</p>" +
      "<p>Criteria for judging the Tie-Breaking Essay SHOULD include</p><ul class=\"pt-crit\">" +
      ["the degree to which the instructions have been followed,", "the quality of the critical insight offered in response to the selection,",
       "the overall effectiveness of the written discussion, and", "the grammatical correctness of the essay."].map(function (c) { return "<li>" + c + "</li>"; }).join("") +
      "</ul><p>Note well that the quality of the contestant’s critical insight is more important than the contestant’s prose style. " +
      "In short, the Literary Criticism contest is one that promotes the critical analysis of literature. The quality of the " +
      "writing, which should never go unappreciated, does not trump evidence of critical analysis.</p><hr>" +
      '<p class="pt-cn">Critical Notes on ' + esc(n.title) + "</p>" + (n.intro ? "<p>" + esc(n.intro) + "</p>" : "") +
      (n.concepts.length ? '<ul class="pt-concepts">' + n.concepts.map(function (c, i) {
        var last = i === n.concepts.length - 1;
        return "<li>" + esc(c) + (n.concepts.length > 1 ? (last ? "." : i === n.concepts.length - 2 ? ", and" : ",") : "") + "</li>";
      }).join("") + "</ul>" : "") +
      n.notes.map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("") +
      '<p class="pt-src">From UIL’s released scoring guide for the ' + esc(x[1].replace(/\s*essay( prompt)?$/i, "")) + " test.</p>";
  }
  function printTest(t, mode) {
    var old = document.querySelector(".pt-doc");
    if (old) old.remove();
    var doc = document.createElement("div");
    doc.className = "pt-doc";
    doc.innerHTML = printDoc(t, mode);
    document.body.appendChild(doc);
    document.documentElement.classList.add("pt-printing");
    var done = function () { document.documentElement.classList.remove("pt-printing"); doc.remove(); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    window.print();
  }
  function whenQuiz(cb) {
    if (window.litcritInitQuiz) cb();
    else document.addEventListener("litcrit:quizjs", cb, { once: true });
  }
  // quiz.js keeps this test's answers and score here, not with the released tests'.
  function storeFor(id) {
    function edit(fn) { var all = load(); if (all[id]) { fn(all[id]); save(all); } }
    return {
      get: function (qid) { var t = load()[id]; return t && t.ans[qid]; },
      save: function (qid, L) { edit(function (t) { t.ans[qid] = L; t.when = Date.now(); }); },
      forget: function (ids) { edit(function (t) { ids.forEach(function (q) { delete t.ans[q]; }); }); },
      isScored: function () { var t = load()[id]; return !!(t && t.scored); },
      setScored: function (on) { edit(function (t) { t.scored = on ? 1 : 0; }); },
      record: function (r) { edit(function (t) { t.res = { score: r.score, total: r.total, right: r.right, graded: r.graded }; t.when = Date.now(); }); },
      unrecord: function () { edit(function (t) { delete t.res; }); },
      last: function () {},
      cleared: function () {}
    };
  }

  // ---------------------------------------------------------------- the builder and the list of built tests
  function showList() {
    var all = load(), tests = Object.keys(all).map(function (k) { return all[k]; }).sort(function (a, b) { return b.made - a.made; });
    var box = $("[data-gen-list]");
    if (!tests.length) { box.hidden = true; return; }
    box.hidden = false;
    box.querySelector("ul").innerHTML = tests.map(function (t) {
      var c = counts(t), answered = Object.keys(t.ans || {}).length;
      var status = t.scored && t.res ? "Scored " + t.res.score + " / " + t.res.total : answered ? answered + " of " + c.n + " answered" : "Not started";
      return '<li><a href="?t=' + esc(t.id) + '"><b>' + esc(title(t)) + "</b><span>" + dateLabel(t.made) + " · " + srcLabel(t) + (t.essay ? " · with essay" : "") + " · " + status +
        '</span></a><button type="button" class="gen-del" data-del="' + esc(t.id) + '">Delete</button></li>';
    }).join("");
  }

  function route() {
    var id = new URLSearchParams(location.search).get("t");
    var t = id && load()[id];
    if (t) return showTest(t);
    $("[data-gen-test]").hidden = true;
    $("[data-gen-test]").innerHTML = "";
    $("[data-gen-builder]").hidden = false;
    $("[data-gen-missing]").hidden = !id;
    showList();
  }

  root.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, lv = +f.querySelector("[name=level]:checked").value;
    var src = { 1: f.querySelector("[name=p1]:checked").value, 3: f.querySelector("[name=p3]:checked").value };
    var t = build(lv, src, !!f.querySelector("[name=essay]:checked")), all = load();
    all[t.id] = t;
    save(all);
    history.pushState(null, "", "?t=" + t.id);
    showTest(t);
  });
  root.addEventListener("click", function (ev) {
    var pr = ev.target.closest("[data-print]");
    if (pr) {
      var cur = load()[new URLSearchParams(location.search).get("t")];
      if (cur) printTest(cur, pr.getAttribute("data-print"));
      return;
    }
    var del = ev.target.closest("[data-del]");
    if (del && confirm("Delete this test and your answers to it?")) {
      var id = del.getAttribute("data-del"), all = load(); delete all[id]; save(all);
      try { var es = JSON.parse(localStorage.getItem(ESSAYS)) || {}; if (es[id]) { delete es[id]; localStorage.setItem(ESSAYS, JSON.stringify(es)); } } catch (e) {}
      showList();
    }
  });
  window.addEventListener("popstate", route);

  var status = $("[data-gen-status]");
  Promise.all([root.getAttribute("data-bank"), root.getAttribute("data-meta")].map(function (u) {
    return fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  })).then(function (d) {
    bank = d[0]; meta = d[1];
    bank.q.forEach(function (q) { byId[q.i] = q; });
    status.hidden = true;
    $("[data-gen-go]").disabled = false;
    route();
  }).catch(function () {
    status.textContent = "The question bank didn’t load. Check your connection and reload the page.";
  });
});
