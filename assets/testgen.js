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
 * Printing (Katy, Dec 3, 2026; matched to the practice-test PDF builder Dec 4, 2026): "Print test" and "Print answer
 *   key" follow the same formatting rules as the uil-practice-test skill: claude/practice-test-tools/build.py and the
 *   Style Guide's "Print format" (measured from the released 2021 District test), point for point. Same page
 *   geometry, fonts (assets/fonts), cover, first test page with no running header, items, Part 2 lines in the
 *   released order (play, stories or novel, poet), poem blocks, essay page (glosses beside their lines, long poems
 *   in two columns), key page (fold lines, grading notes, blank page-reference columns) and judges' notes page.
 *   Before the print dialog opens, printTest lays the test out off screen (ptLayout) to fill Part 1's first page to
 *   build.py's frame and set each poem's indent. Not done here, as in build.py: reordering Part 1 to pack three
 *   pages (a long test runs onto a short fourth page). The running header and page numbers need @page margin
 *   boxes (Chrome and Edge 131+); elsewhere they're left off. "Print answer key" adds the judges' notes for the
 *   test's essay prompt (scoring-guides/essay-notes.json or the Judges' Notes field) after the key.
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
    // Released order: the play (or novel) first, then the stories, then the poet.
    // Play: plot 2, quotation 2, character 1, device 1, spread across scenes.
    var play = pr.filter(function (q) { return m(q)[3] === "Y"; });
    var yg = choose(ctx, play, 6, [{ of: story, each: 2 }, { of: kind, want: { plot: 2, quote: 2, char: 1, dev: 1 } }]);
    yg.sort(function (a, b) { return story(a).localeCompare(story(b), undefined, { numeric: true }) || byLines(a, b); });
    yg.forEach(function (q) { out.push({ q: q, sec: "Y", pa: "" }); });
    // Short stories: one question per story, early-season stories only before Region.
    var nov = pr.filter(function (q) { return m(q)[3] === "N" && (lv > 2 || m(q)[5]); });
    var nWant = { plot: 2, char: 2, quote: 1, dev: 1 };
    var got = choose(ctx, nov, 6, [{ of: story, each: 1 }, { of: kind, want: nWant }]);
    if (got.length < 6) got = got.concat(choose(ctx, nov, 6 - got.length, [{ of: story, each: 2 }, { of: kind, want: nWant }]));
    got.sort(function (a, b) { return story(a) < story(b) ? -1 : story(a) > story(b) ? 1 : 0; });
    got.forEach(function (q) { out.push({ q: q, sec: "N", pa: "" }); });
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
  // ---------------------------------------------------------------- printing
  // "Print test" and "Print answer key" follow the practice-test PDF builder (claude/practice-test-tools/build.py)
  // and the Style Guide's "Print format", as the uil-practice-test skill requires (Katy, Dec 4, 2026). Coordinates
  // and sizes are build.py's, in points; the cover and key are drawn at its coordinates as page-sized SVGs.
  // The editions the key's page references refer to, as build.py prints them: [line, italic]. Update every school
  // year with the reading list (next to CONTEST_DATES, TEST_LEVELS and PRIZE_RANGES in build.py).
  var KEY_EDITIONS = [["Page numbers refer", 0], ["to the Handbook 12e,", 1], ["", 0], ["Concord Theatricals", 0], ["Lost in Yonkers,", 1], ["", 0],
    ["Vintage", 0], ["Hawthorne's Short Stories,", 1], ["and", 0], ["", 0], ["Belknap Press", 0], ["The Works of Anne Bradstreet", 1], ["", 0],
    ["(fill in page numbers", 0], ["from your own copies)", 0]];
  var PT_CW = 242, PT_GUT = 27, PT_FULLW = 511, PT_FIRST_TOP = 40, PT_BOT = 42, PT_PAGE_H = 792, PX = 96 / 72;
  function poss(name) { return name ? name + (/s$/.test(name) ? "'" : "'s") : "the following"; }
  function choiceText(c) { c = esc(c); return /[.?!]["”’]?$/.test(c) ? c : c + "."; }
  function shortSeason() { var y = String(meta.season).match(/(\d{4})\D+(\d{2,4})/); return y ? y[1] + "–" + y[2].slice(-2) : meta.season; }
  function printItem(q, n, lead) {
    return '<div class="pt-item">' + (lead || "") + '<p class="pt-stem"><span class="pt-n">' + n + ". </span>" + lines(q.q) + '</p><ol class="pt-ch">' +
      q.c.map(function (c, k) { return "<li>" + q.l.charAt(k) + ")&nbsp;" + choiceText(c) + "</li>"; }).join("") + "</ol></div>";
  }
  function printPassage(pid, first, last, tag) {
    var p = bank.poems[pid];
    if (!p) return "";
    var who = (p[3] || []).map(function (a) { return bank.authors[a] ? bank.authors[a][0] : ""; }).filter(Boolean)[0] || "";
    // build.py's poem_block: thick rule, "Items x-y refer to", centered title, then the poem (testgen.js moves the
    // block heading and the poem's first stanza together when it lays the test out)
    return '<div class="pt-block">' + (tag ? '<hr class="pt-rule r3">' + tag : '<hr class="pt-rule">') +
      '<p class="pt-refer">Items ' + first + "-" + last + " refer to " + esc(poss(who)) + '</p><p class="pt-ptitle">' + esc(p[0]) + "</p>" +
      (p[2] || "") + "</div>";
  }
  // Reading-list line and cover box for each Part 2 section (meta.rl rows: [kind, title HTML, author])
  function rlFor(sec) {
    var rl = meta.rl || [];
    var kind = sec === "Y" ? /^play/i : sec === "B" ? /^poe/i : /^(?!play|poe)/i;
    for (var i = 0; i < rl.length; i++) if (kind.test(rl[i][0])) return rl[i];
    return null;
  }
  function rlLine(sec, a, b) {
    var r = rlFor(sec), head = "Items " + a + "-" + b + " are associated with ";
    if (!r) return head + "this year's reading list.";
    if (sec === "B") return head + esc(poss(r[2] || r[1].replace(/<[^>]+>/g, ""))) + " poetry (selected).";
    if (/stor/i.test(r[0])) return head + esc(poss(r[2])) + " short stories (selected).";
    return head + esc(poss(r[2])) + " " + r[1] + ".";
  }
  function coverBox(r) {
    if (/^poe/i.test(r[0])) return [r[2] || r[1].replace(/<[^>]+>/g, ""), "Poems"];
    if (/stor/i.test(r[0])) return [r[2], "Short Stories"];
    return [r[2], r[1]];
  }
  function svgText(x, y, cls, size, s, anchor, extra) {
    return '<text x="' + x + '" y="' + y + '" class="' + cls + '" font-size="' + size + '"' + (anchor ? ' text-anchor="' + anchor + '"' : "") + (extra || "") + ">" + s + "</text>";
  }
  function coverSvg(lv, season) {
    var rl = meta.rl || [], xs = rl.length === 3 ? [77, 225, 378] : rl.map(function (r, k) { return Math.round(306 - rl.length * 76 + k * 152 + 22); });
    var boxes = rl.map(function (r, k) {
      var b = coverBox(r), x = xs[k];
      return '<rect x="' + x + '" y="320" width="107" height="175" fill="#ededed"/><rect x="' + x + '" y="449" width="107" height="46" fill="#000"/>' +
        '<foreignObject x="' + (x + 5) + '" y="449" width="97" height="46"><div xmlns="http://www.w3.org/1999/xhtml" class="fo fo-band"><div><b>' +
        esc(String(b[0] || "").toUpperCase()) + "</b><br/>" + b[1] + "</div></div></foreignObject>" +
        '<foreignObject x="' + (x + 7) + '" y="320" width="93" height="129"><div xmlns="http://www.w3.org/1999/xhtml" class="fo fo-title"><div>' + b[1] + "</div></div></foreignObject>";
    }).join("");
    return '<section class="pt-svgpage pt-cover"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 612 792">' +
      svgText(306, 146, "c", 12, "LIT CRIT APP  •  PRACTICE TEST", "middle") +
      svgText(306, 210, "c", 54, "Literary Criticism", "middle", ' font-weight="bold"') +
      svgText(306, 252, "c", 26, esc(lv) + " • " + esc(season), "middle") + boxes +
      svgText(306, 675, "c", 14, "DO NOT TURN THIS PAGE UNTIL YOU ARE INSTRUCTED TO DO SO!", "middle") +
      svgText(306, 745, "c", 9, "Written for the Lit Crit App study site. Not an official UIL test.", "middle", ' font-style="italic"') +
      "</svg></section>";
  }
  function keySvg(rows, lv, season) {
    var o = [], i;
    o.push('<text x="95.9" y="42" class="d" font-weight="bold" font-size="9">DO <tspan font-size="16">NOT</tspan> DISTRIBUTE THIS <tspan font-size="21">KEY</tspan> TO STUDENTS BEFORE OR DURING THE TEST.</text>');
    o.push(svgText(145, 68, "d", 13, "Lit Crit App Practice Test", "middle", ' font-weight="bold"'));
    o.push(svgText(145, 89, "d", 13, esc(lv) + " • " + esc(season), "middle", ' font-weight="bold"'));
    o.push('<text x="80.8" y="114" class="s" font-size="10" font-style="italic">line arrows up <tspan class="y" font-style="normal">➔</tspan></text>');
    for (i = 0; i < rows.length; i++) {
      var n = i + 1, left = n <= 30, y = left ? 165 + i * 20.75 : 61 + (n - 31) * 20.75;
      o.push(svgText(left ? 130 : 301.5, y, "s", 12, n + ".", "end") + svgText(left ? 148 : 318, y, "s", 12, esc(rows[i].q.a), "middle"));
    }
    [[159, 148, 159, 770], [330, 44, 330, 770], [482, 44, 482, 130], [482, 412, 482, 715]].forEach(function (l) {
      o.push('<line x1="' + l[0] + '" y1="' + l[1] + '" x2="' + l[2] + '" y2="' + l[3] + '" stroke="#000" stroke-width="0.8"/>');
    });
    o.push(svgText(384, 66, "d", 24, "FOLD"));
    o.push('<text x="373" y="80" class="s" font-size="10.5">along the <tspan font-weight="bold">three</tspan></text>');
    o.push(svgText(426, 93, "s", 10.5, "longitudinal", "middle") + svgText(424, 105, "s", 10.5, "lines for ease", "middle"));
    o.push('<text x="407" y="118" class="s" font-size="10.5">in grading. <tspan class="y" font-size="10">➔</tspan></text>');
    o.push('<text x="386" y="166" class="s" font-size="10.5"><tspan font-size="11.5" font-weight="bold" font-style="italic">Please</tspan> note that the objective</text>');
    o.push(svgText(385, 180, "s", 10.5, "scores should not be altered to") + svgText(384, 194, "s", 10.5, "reflect the breaking of any ties."));
    o.push(svgText(455, 209, "s", 10.5, "Simply adjust ranking.", "middle", ' font-weight="bold" font-style="italic"'));
    [["thirty", "1", "one point"], ["twenty", "2", "two points"], ["fifteen", "3", "two points"]].forEach(function (p, k) {
      var y0 = 247 + k * 41.6;
      o.push(svgText(392.6, y0, "s", 10.5, "The " + p[0] + " items in Part " + p[1]) + svgText(392.6, y0 + 12.5, "s", 10.5, "are worth " + p[2] + " each."));
    });
    o.push(svgText(451, 373, "s", 10.5, "DO NOT", "middle", ' font-weight="bold"'));
    o.push(svgText(451, 385, "s", 10.5, "mark (cross out)", "middle") + svgText(451, 398, "s", 10.5, "actual LETTER answer;", "middle") +
      svgText(451, 411, "s", 10.5, "mark the answer NUMERAL.", "middle"));
    var y = 540;
    KEY_EDITIONS.forEach(function (r) {
      if (r[0]) o.push(svgText(477, y, "s", 7.5, esc(r[0]), "end", r[1] ? ' font-style="italic"' : ""));
      y += r[0] ? 9.5 : 5;
    });
    return '<section class="pt-svgpage pt-key"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 612 792">' + o.join("") + "</svg></section>";
  }
  function printDoc(t, mode) {
    var lv = meta.levels[t.lv], season = shortSeason(), rows = [];
    var num = 0;
    t.items.forEach(function (it) { var q = byId[it[0]]; if (q) rows.push({ q: q, sec: it[1], pa: it[2], n: ++num }); });
    var ex = t.essay && essayOf(t.essay);
    if (mode === "key") {
      // The key page, then (when the test has an essay) the judges' notes on their own page
      return "<style>@page { size: letter; margin: 0; } @page ptnotes { margin: 40pt 72pt 50pt; }</style>" + keySvg(rows, lv, season) +
        (ex && ex[8] ? '<section class="pt-notes">' + notesHtml(ex) + "</section>" : "");
    }
    // Pages: running header from the second test page on (the first test page is the named page ptfirst),
    // small-caps footer and page number, none on the cover; the cover isn't counted, so the first test page is page 1.
    var head = ("Literary Criticism Practice Test  •  " + lv + " " + season + "  •  page ").replace(/"/g, "").replace(/ /g, "\\0000a0");  // six hex digits, so the next letter isn't read as part of the escape
    // The page area starts 4 pt left of build.py's 57.6-pt margin and the document is padded back by 4 pt
    // (.pt-test), so two-digit item numbers can hang into the margin as they do in the released tests.
    var html = "<style>@page { size: letter; margin: 61pt 43.4pt " + PT_BOT + "pt 53.6pt; " +
      '@top-center { content: "' + head + '" counter(page); font: bold 11pt "LC Print Display", "Palatino Linotype", Palatino, serif; vertical-align: bottom; padding-bottom: 5.3pt; padding-right: 10.2pt; } ' +  // centered on the page (x 306), as build.py draws it
      '@bottom-left { content: "Lit Crit App Practice Test"; font: 10pt/0 "LC Print Display", "Palatino Linotype", Palatino, serif; font-variant: small-caps; vertical-align: top; padding-top: 0.4pt; padding-left: 4pt; } ' +
      '@bottom-right { content: "PAGE " counter(page); font: 9.5pt/0 "LC Print Display", "Palatino Linotype", Palatino, serif; vertical-align: top; padding-top: 0.4pt; padding-right: 42.9pt; } } ' +
      "@page :first { margin: 0; counter-reset: page 0; @top-center { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } } " +
      "@page ptfirst { margin-top: " + PT_FIRST_TOP + "pt; @top-center { content: none; } }</style>";
    html += coverSvg(lv, season);
    // Part 1: the first test page (titles, Part 1 heading, its two columns), then the rest of Part 1
    var p1 = rows.filter(function (r) { return r.q.p === 1; }), p23 = rows.filter(function (r) { return r.q.p !== 1; });
    html += '<section class="pt-first"><div class="pt-firsthead"><p class="pt-title t1">Lit Crit App Practice Test</p>' +
      '<p class="pt-title t2">Literary Criticism • ' + esc(lv) + " • " + esc(season) + "</p>" +
      '<div class="pt-parthead"><b>Part 1: Knowledge of Literary Terms and of Literary History</b><b>' + p1.length + " items (1 point each)</b></div></div>" +
      '<div class="pt-cols pt-p1a">' + p1.map(function (r) { return printItem(r.q, r.n); }).join("") + "</div></section>" +
      '<section class="pt-p1b"><div class="pt-cols"></div></section>';
    // Parts 2 and 3 run on in one pair of columns, as in the released tests
    var p2 = p23.filter(function (r) { return r.q.p === 2; }), n3 = p23.length - p2.length, secs = [];
    p2.forEach(function (r) { var s = secs[secs.length - 1]; if (!s || s.sec !== r.sec) secs.push({ sec: r.sec, a: r.n, b: r.n }); else s.b = r.n; });
    var steps = [23.2, 82.1, 141.0];
    html += '<section class="pt-newpage"><div class="pt-p2head"><div class="pt-parthead"><b>Part 2: The UIL Reading List</b><b>' + p2.length + " items (2 points each)</b></div>" +
      '<div class="pt-rl">' + secs.map(function (s, k) { return '<p style="padding-left:' + steps[Math.min(k, 2)] + 'pt">' + rlLine(s.sec, s.a, s.b) + "</p>"; }).join("") + "</div></div>" +
      '<div class="pt-cols">';
    var lastSec = "", partShown = false;
    p23.forEach(function (r, i) {
      var tag = "";
      if (r.q.p === 3 && !partShown) {
        partShown = true;
        tag = '<p class="pt-p3"><span>Part 3: Ability in Literary Criticism</span><span>' + n3 + " items (2 points each)</span></p>";
      }
      if (r.pa) {
        var last = r.n;
        for (var j = i + 1; j < p23.length && !p23[j].pa && p23[j].q.p === r.q.p; j++) last = p23[j].n;
        html += printPassage(r.pa, r.n, last, tag) + printItem(r.q, r.n);
      } else if (tag) {
        html += printItem(r.q, r.n, '<hr class="pt-rule r3">' + tag);
      } else if (r.q.p === 2 && r.sec !== lastSec && lastSec) {
        html += printItem(r.q, r.n, '<hr class="pt-rule r0">');
      } else {
        html += printItem(r.q, r.n);
      }
      lastSec = r.sec;
    });
    html += "</div>" + (ex ? '<p class="pt-next">The required tie-breaking essay prompt is found on the next page.</p>' : "") + "</section>";
    if (ex) {
      html += '<section class="pt-essay pt-newpage"><h2>Required Tie-Breaking Essay</h2>' +
        '<p class="pt-nw"><b>Note well: Contestants who do not write an essay will be disqualified even if they are not involved in any tie. ' +
        "Any essay that does not demonstrate a sincere effort to discuss the assigned topic will be disqualified. " +
        "The judge(s) should note carefully this criterion when breaking ties: ranking of essays for tie-breaking purposes " +
        "should be based primarily on how well the topic has been addressed.</b></p>" +
        "<p>Three sheets of paper have been provided; your written response should reflect the <i>Handbook</i>'s notion that " +
        "an essay is a \"moderately brief discussion of a restricted topic\": something more than just a few sentences.</p><hr>" +
        '<div class="pt-prompt">' + ex[5] + "</div>" + ex[6] + "</section>";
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
  // Wait for the print fonts (assets/fonts), so the off-screen layout below measures what will print.
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var faces = ['11pt "LC Print Serif"', 'bold 11pt "LC Print Serif"', 'italic 11pt "LC Print Serif"', 'bold italic 11pt "LC Print Serif"',
      '11pt "LC Print Display"', 'bold 11pt "LC Print Display"', 'italic 11pt "LC Print Display"',
      '11pt "LC Print Cover"', 'bold 11pt "LC Print Cover"', 'italic 11pt "LC Print Cover"'];
    var all = Promise.all(faces.map(function (f) { return document.fonts.load(f).catch(function () {}); })
      .concat([document.fonts.load('10pt "LC Print Symbol"', "➔").catch(function () {})]));
    return Promise.race([all, new Promise(function (r) { setTimeout(r, 6000); })]);
  }
  function ptWidth(el) {   // width in points of an element's text, as laid out
    var r = document.createRange(); r.selectNodeContents(el);
    return r.getBoundingClientRect().width / PX;
  }
  function rowIndent(row) { return (parseFloat(row.style.getPropertyValue("--i")) || 0) * 5.5; }
  function isLine(row) { return /\bpl\b/.test(row.className) && !/\bpgl\b/.test(row.className); }
  // Lay the document out the way build.py does. Runs with the document shown off screen (html.pt-measure).
  function ptLayout(doc) {
    // Poems in the columns: indented 0.5", less when the longest line needs the room (build.py poem_tables).
    // As there, the poem is cut into unbreakable groups of up to four lines (a stanza break always ends one,
    // and a turnover never leaves its line), and the block heading stays with the first group.
    doc.querySelectorAll(".pt-cols .poem").forEach(function (poem) {
      var rows = [].slice.call(poem.children).filter(function (r) { return /\bp[lg]\b/.test(r.className); });
      var ind = 0;
      if (!poem.classList.contains("prose")) {
        var longest = 0;
        rows.forEach(function (r) { var pt = r.querySelector(".pt"); if (isLine(r) && pt) longest = Math.max(longest, ptWidth(pt) + rowIndent(r)); });
        ind = Math.max(0, Math.min(36, PT_CW - 14 - 4 - longest));
      }
      var chunks = [], cur = null;
      rows.forEach(function (r) {
        if (r.classList.contains("pg")) { cur = null; chunks.push(r); return; }
        if (!cur || (cur.children.length >= 4 && !r.classList.contains("pc"))) { cur = document.createElement("div"); cur.className = "pt-chunk"; chunks.push(cur); }
        cur.appendChild(r);
      });
      chunks.forEach(function (c) { poem.insertBefore(c, poem.querySelector(".fnotes")); });
      poem.style.marginLeft = ind + "pt";
      var block = poem.closest(".pt-block"), first = poem.querySelector(".pt-chunk");
      if (block && first) {
        var keep = document.createElement("div"), head = document.createElement("div");
        keep.className = "pt-keep"; head.className = poem.className; head.style.marginLeft = ind + "pt"; head.style.marginBottom = "0";
        [].slice.call(block.children).forEach(function (el) { if (el !== poem) keep.appendChild(el); });
        // the first group that holds a poem line (a label such as "Sonnet VII" alone doesn't count)
        while (first.nextElementSibling && ![].some.call(first.children, function (r) { return isLine(r) && !r.classList.contains("plb"); })) first = first.nextElementSibling;
        while (poem.firstChild && poem.firstChild !== first) head.appendChild(poem.firstChild);
        head.appendChild(first);
        keep.appendChild(head);
        block.insertBefore(keep, poem);
      }
    });
    // The essay poem: a centered block with its numbers in a 30-pt column and each gloss beside its starred
    // line; over 40 lines it prints in two columns split at the stanza break nearest the middle, glosses beneath.
    doc.querySelectorAll(".pt-essay .poem").forEach(function (poem) {
      var rows = [].slice.call(poem.children).filter(function (r) { return /\bp[lg]\b/.test(r.className); });
      var glossRows = rows.filter(function (r) { return r.classList.contains("pgl"); });
      var starred = rows.filter(function (r) { return isLine(r) && /\*/.test(r.textContent); });
      var stars = starred.reduce(function (n, r) { return n + (r.querySelector(".pt").textContent.match(/\*/g) || []).length; }, 0);
      var glossOf = new Map();
      poem.querySelectorAll("button.fn").forEach(function (b) {
        var row = b.closest(".pl");
        glossOf.set(row, (glossOf.get(row) ? glossOf.get(row) + "; " : "") + (b.getAttribute("data-note") || ""));
        b.replaceWith(document.createTextNode("*"));
      });
      if (glossOf.size) {
        // the marked notes now sit beside their lines; general notes (on the title or the whole poem) stay below
        var fl = poem.querySelector(".fnotes"), marks = poem.querySelectorAll(".pt").length ? [].reduce.call(poem.querySelectorAll(".pt"), function (n, p) { return n + (p.textContent.match(/\*/g) || []).length; }, 0) : 0;
        if (fl) { [].slice.call(fl.children, 0, marks).forEach(function (li) { li.remove(); }); if (!fl.children.length) fl.remove(); }
      }
      else if (glossRows.length && stars === glossRows.length) {
        var g = 0;
        starred.forEach(function (r) {
          var n = (r.querySelector(".pt").textContent.match(/\*/g) || []).length, parts = [];
          for (var x = 0; x < n; x++) parts.push(glossRows[g++].querySelector(".pt").textContent.trim());
          glossOf.set(r, parts.join("; "));
        });
        glossRows.forEach(function (r) { r.remove(); });
        rows = rows.filter(function (r) { return glossRows.indexOf(r) < 0; });
      }
      var longest = 0;
      rows.forEach(function (r) { var pt = r.querySelector(".pt"); if (isLine(r) && pt) longest = Math.max(longest, ptWidth(pt) + rowIndent(r)); });
      var lineCount = rows.filter(function (r) { return isLine(r) && !r.classList.contains("pc") && !r.classList.contains("plb"); }).length;
      if (lineCount <= 40) {
        var tw = longest + 8;
        rows.forEach(function (r) {
          var pt = r.querySelector(".pt"); if (pt) pt.style.width = tw + "pt";
          if (!r.classList.contains("pg")) {
            var eg = document.createElement("span"); eg.className = "pt-eg"; eg.textContent = glossOf.get(r) || ""; r.appendChild(eg);
          }
        });
        poem.style.marginLeft = Math.max(0, Math.min((PT_FULLW - tw) / 2 - 10, PT_FULLW - tw - 30 - 120)) + "pt";
      } else {
        var gaps = rows.map(function (r, i) { return r.classList.contains("pg") ? i : -1; }).filter(function (i) { return i >= 0; });
        var mid = rows.length / 2, cut = gaps.length ? gaps.reduce(function (a, b) { return Math.abs(b - mid) < Math.abs(a - mid) ? b : a; }) : Math.round(mid);
        var colw = PT_FULLW / 2 - 6, tw2 = Math.min(longest + 8, colw - 22 - 8), pad = Math.max(0, (colw - tw2 - 22) / 2);
        var wrap = document.createElement("div"); wrap.className = "pt-ecols";
        [rows.slice(0, cut), rows.slice(gaps.length ? cut + 1 : cut)].forEach(function (part) {
          var col = document.createElement("div"), p = document.createElement("div");
          p.className = poem.className; p.style.marginLeft = pad + "pt";
          part.forEach(function (r) { var pt = r.querySelector(".pt"); if (pt) pt.style.width = tw2 + "pt"; p.appendChild(r); });
          col.appendChild(p); wrap.appendChild(col);
        });
        var gl = rows.map(function (r) { return glossOf.get(r); }).filter(Boolean);
        poem.replaceWith(wrap);
        if (gl.length) {
          var list = document.createElement("p"); list.className = "pt-eglist";
          list.textContent = gl.join("    ");
          wrap.after(list);
        }
      }
    });
    // Part 1's first page: fill its two columns, the first then the second, to build.py's frame (636 pt, from
    // 114 pt below the top edge to 42 above the bottom); the questions that don't fit run on to the next page.
    var a = doc.querySelector(".pt-p1a"), b = doc.querySelector(".pt-p1b .pt-cols");
    if (a && b) {
      var top = a.getBoundingClientRect().top - a.parentNode.getBoundingClientRect().top;
      var h = PT_PAGE_H - PT_FIRST_TOP - PT_BOT - top / PX - 0.5;
      a.style.height = h + "pt";
      var right = a.getBoundingClientRect().left + (2 * PT_CW + PT_GUT - 2) * PX;
      [].slice.call(a.children).forEach(function (it) { if (it.getBoundingClientRect().left > right) b.appendChild(it); });
      if (!b.children.length) b.parentNode.remove();
    }
  }
  function printTest(t, mode) {
    var old = document.querySelector(".pt-doc");
    if (old) old.remove();
    var doc = document.createElement("div");
    doc.className = "pt-doc" + (mode === "key" ? "" : " pt-test");
    doc.lang = "en";
    doc.innerHTML = printDoc(t, mode);
    document.body.appendChild(doc);
    var root = document.documentElement;
    root.classList.add("pt-measure");
    fontsReady().then(function () {
      try { ptLayout(doc); } catch (e) { if (window.console) console.warn("Print layout:", e); }
      root.classList.remove("pt-measure");
      root.classList.add("pt-printing");
      var done = function () { root.classList.remove("pt-printing"); doc.remove(); window.removeEventListener("afterprint", done); };
      window.addEventListener("afterprint", done);
      window.print();
    });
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
