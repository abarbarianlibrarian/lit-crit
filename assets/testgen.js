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
 *   "Official only" draws everything from released tests (Part 2 is one released test's whole Part 2, on
 *   an earlier reading list). "Practice only" uses only approved practice questions.
 *
 * Storage: litcrit-gen-v1 { "<test id>": {id, lv, mix, made, items: [[question id, section, passage id]],
 *   notes: [..], ans: {question id: letter}, scored: 0|1, res: {score, total, right, graded}, when} },
 * synced to the student's account by auth.js. Answering and scoring are quiz.js's (window.litcritInitQuiz),
 * with this test's own store, so generated tests never touch the released tests' answers or scores.
 */
(window.litcritReady || Promise.resolve()).then(function () {
  var root = document.querySelector("[data-testgen]");
  if (!root) return;
  var KEY = "litcrit-gen-v1";
  var MIXES = { uil: "UIL mix", official: "Official only", practice: "Practice only" };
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

  function part2(ctx, lv, mix, notes) {
    var out = [];
    if (mix === "official") {
      // One released test's whole Part 2 (an earlier year's reading list), from this level if possible.
      var tests = {};
      bank.q.forEach(function (q) { if (q.p === 2 && !q.pr && q.t >= 0) (tests[q.t] = tests[q.t] || []).push(q); });
      var ids = Object.keys(tests).filter(function (t) { return tests[t].length >= 18; });
      var same = ids.filter(function (t) { return meta.tl[t] === lv; });
      var t = shuffle(same.length ? same : ids)[0];
      if (t == null) return out;
      var last = "";
      tests[t].sort(function (a, b) { return (+a.n || 0) - (+b.n || 0); }).forEach(function (q) {
        if (ctx.ids[q.i]) return;
        ctx.add(q);
        var pa = q.po[0] && q.po[0] !== last && hasText(q.po[0]) ? q.po[0] : "";
        if (q.po[0]) last = q.po[0];
        out.push({ q: q, sec: m(q)[3], pa: pa });
      });
      notes.push("Part 2 is the Part 2 of the " + bank.tests[t][0] + " test, on that year’s reading list.");
      return out;
    }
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

  function build(lv, mix) {
    bank.q.forEach(function (q) { q._picked = false; });
    var ctx = new Ctx(), notes = [];
    // Part 2 is chosen first: it has the fewest questions to choose from (and in "Official only" it is a
    // released test's whole Part 2), so Parts 1 and 3 avoid its answers rather than the other way round.
    var p2 = part2(ctx, lv, mix, notes), p1 = part1(ctx, lv, mix, notes), p3 = part3(ctx, lv, mix, notes);
    var items = p1.concat(p2, p3);
    fixRuns(items);
    var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    return { id: id, lv: lv, mix: mix, made: Date.now(), notes: notes, ans: {}, scored: 0,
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
      '<p class="lede">Built ' + dateLabel(t.made) + " · " + MIXES[t.mix] + " · " + c.n + " questions · " + c.pts +
      " points. Choose an answer for each one, then press “Score test” in the score bar.</p>" +
      (t.notes.length || missing ? '<ul class="gen-notes">' + t.notes.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") +
        (missing ? "<li>" + missing + " question" + (missing === 1 ? " has" : "s have") + " since been taken off the site, so " + (missing === 1 ? "it’s" : "they’re") + " left out.</li>" : "") + "</ul>" : "") +
      '<p class="gen-back"><a href="./">← Build another test</a></p>' +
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
    $("[data-gen-builder]").hidden = true;
    var box = $("[data-gen-test]");
    box.innerHTML = html;
    box.hidden = false;
    var quiz = box.querySelector(".quiz");
    quiz.litcritStore = storeFor(t.id);
    whenQuiz(function () { window.litcritInitQuiz(quiz); });
    document.title = title(t) + " · " + document.title.split(" · ").pop();
    window.scrollTo(0, 0);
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
      return '<li><a href="?t=' + esc(t.id) + '"><b>' + esc(title(t)) + "</b><span>" + dateLabel(t.made) + " · " + MIXES[t.mix] + " · " + status +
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
    var f = ev.target, lv = +f.querySelector("[name=level]:checked").value, mix = f.querySelector("[name=mix]:checked").value;
    var t = build(lv, mix), all = load();
    all[t.id] = t;
    save(all);
    history.pushState(null, "", "?t=" + t.id);
    showTest(t);
  });
  root.addEventListener("click", function (ev) {
    var del = ev.target.closest("[data-del]");
    if (del && confirm("Delete this test and your answers to it?")) {
      var all = load(); delete all[del.getAttribute("data-del")]; save(all); showList();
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
