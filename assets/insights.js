/*
 * One student's progress insights (Dec 4, 2026), shared by the Coach page (assets/coach.js, a coach looking at a
 * student) and the Account page (assets/account.js, the student looking at their own progress), so both see the
 * same thing: summary tiles, test scores over time, weak areas, flashcards and essays.
 *
 * window.litcritInsights:
 *   load(url)          fetch assets/data/coach.json (coach_data in build.py): question -> weak area and correct
 *                      answer, test and essay titles. Resolves when ready.
 *   html(d, updated)   the insights for one student's saved progress `d` (the data auth.js syncs) as HTML.
 *   fill(el, d)        after inserting html(): puts each essay's text in place, as plain paragraphs (never HTML).
 *   summary(st), tests(d), areas(d), boxes(d), streak(d), essays(d), tile(...), esc, pct, date, today, dayDate
 */
(function () {
  var BASE = window.SITE_BASE || "/";
  var MAP = { areas: [], q: {}, tests: {}, essays: {} };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(o) { return Object.keys(o || {}).length; }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function date(t) { return t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""; }
  function today() { var d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 864e5); }
  function dayDate(day) { var dt = new Date(day * 864e5); return new Date(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()); }

  // ---- reading one student's saved progress
  function slugOf(path) {
    var p = String(path || "").split("#")[0];
    if (p.indexOf(BASE) === 0) p = p.slice(BASE.length);
    var m = p.match(/^tests\/([^\/]+)\/?$/);
    return m ? m[1] : null;
  }
  function testTitle(path) {
    var s = slugOf(path);
    return (s && MAP.tests[s]) || String(path || "").replace(BASE, "/").replace(/\/$/, "") || "Practice page";
  }
  function tests(d) {      // every scored test or timed mock, newest first: {when, title, kind, score, total}
    var out = [];
    var sc = d.scores || {};
    Object.keys(sc).forEach(function (p) {
      var t = sc[p] || {};
      if (!t.total) return;
      out.push({ when: t.when || 0, title: testTitle(p), kind: slugOf(p) ? "Released test" : "Practice", score: t.score || 0, total: t.total });
    });
    var g = d.gen || {};
    Object.keys(g).forEach(function (id) {
      var t = g[id] || {};
      if (!t.res || !t.res.total) return;
      out.push({ when: t.when || t.made || 0, title: "Built practice test", kind: "Built test", score: t.res.score || 0, total: t.res.total });
    });
    var att = d.mockAttempts || {};
    Object.keys(att).forEach(function (id) {
      var a = att[id] || {};
      if (a.score == null || !a.points) return;
      out.push({ when: a.end || a.start || 0, title: testTitle(a.p), kind: "Timed mock", score: a.score, total: a.points,
                 mins: a.used ? Math.round(a.used / 60000) : null, timeUp: !!a.timeUp });
    });
    return out.sort(function (a, b) { return b.when - a.when; });
  }
  function areas(d) {      // [{name, right, n}] lowest first; only areas with 5+ answers count as "weakest"
    var tally = {};
    function add(qid, ok) {
      var m = MAP.q[qid];
      if (!m) return;
      var t = tally[m[0]] || (tally[m[0]] = { right: 0, n: 0 });
      t.n++; if (ok) t.right++;
    }
    var ans = d.answers || {};
    Object.keys(ans).forEach(function (q) { var m = MAP.q[q]; if (m) add(q, m[1].indexOf(ans[q]) >= 0); });
    var qz = d.quiz || {};
    Object.keys(qz).forEach(function (q) { add(q, qz[q] === 1); });
    var g = d.gen || {};
    Object.keys(g).forEach(function (id) {
      var t = g[id] || {};
      if (!t.scored) return;
      Object.keys(t.ans || {}).forEach(function (q) { var m = MAP.q[q]; if (m) add(q, m[1].indexOf(t.ans[q]) >= 0); });
    });
    return Object.keys(tally).map(function (i) { return { name: MAP.areas[i], right: tally[i].right, n: tally[i].n }; })
      .sort(function (a, b) { return (a.n < 5) - (b.n < 5) || a.right / a.n - b.right / b.n || b.n - a.n; });
  }
  function boxes(d) {
    var b = [0, 0, 0, 0, 0], c = d.fcCards || {};
    Object.keys(c).forEach(function (id) { var x = (c[id] || [])[0]; if (x >= 0 && x <= 4) b[x]++; });
    return b;   // waiting, daily, weekly, monthly, mastered
  }
  function streak(d) {
    var s = (d.fcMeta && d.fcMeta.streak) || {};
    var live = s.n && s.last != null && s.last >= today() - 3;   // weekends may be skipped without breaking it
    return { n: live ? s.n : 0, best: s.best || 0, days: s.days || [], last: s.last };
  }
  function essays(d) {
    var out = [];
    [["essays", ""], ["mockEssays", "written in a timed mock"], ["genEssays", "written in a built test"]].forEach(function (k) {
      var all = d[k[0]] || {};
      Object.keys(all).forEach(function (id) {
        var x = all[id] || {};
        if (!x.html && !x.words) return;
        out.push({ title: x.title || MAP.essays[id] || "Essay", words: x.words || 0, when: x.updated || 0, note: k[1], html: x.html || "" });
      });
    });
    return out.sort(function (a, b) { return b.when - a.when; });
  }
  function summary(st) {
    var d = st.data || {}, ts = tests(d), ar = areas(d).filter(function (a) { return a.n >= 5; });
    var scored = ts.filter(function (t) { return t.kind !== "Timed mock"; });
    var mocks = ts.filter(function (t) { return t.kind === "Timed mock"; });
    var avg = scored.length ? Math.round(scored.reduce(function (s, t) { return s + 100 * t.score / t.total; }, 0) / scored.length) : null;
    var best = mocks.reduce(function (b, t) { return !b || t.score / t.total > b.score / b.total ? t : b; }, null);
    return { tests: scored.length, avg: avg, best: best, weak: ar[0] || null, streak: streak(d), mastered: boxes(d)[4],
             essays: essays(d).length, active: st.updated };
  }

  function tile(label, value, sub, words) {
    return '<div class="coach-tile"><div class="coach-tile-label">' + label + '</div><div class="coach-tile-value' + (words ? " words" : "") + '">' + value +
      "</div>" + (sub ? '<div class="muted small">' + sub + "</div>" : "") + "</div>";
  }


  function html(d, updated) {
    d = d || {};
    var x = summary({ data: d, updated: updated }), ts = tests(d), ar = areas(d), b = boxes(d), es = essays(d);
    var answered = ar.reduce(function (s, a) { return s + a.n; }, 0), right = ar.reduce(function (s, a) { return s + a.right; }, 0);
    var mocks = ts.filter(function (t) { return t.kind === "Timed mock"; });
    var html = "";
    html += '<section class="coach-tiles" aria-label="Summary">' +
      tile("Tests scored", x.tests + (x.avg != null ? " <small>avg " + x.avg + "%</small>" : "")) +
      tile("Timed mocks", mocks.length + (x.best ? " <small>best " + x.best.score + "</small>" : "")) +
      tile("Questions answered", answered.toLocaleString() + (answered ? " <small>" + pct(right, answered) + "% right</small>" : "")) +
      tile("Flashcard streak", x.streak.n + (x.streak.n === 1 ? " day" : " days") + (x.streak.best ? " <small>best " + x.streak.best + "</small>" : "")) + "</section>";

    // tests over time (oldest to newest, last 12)
    html += '<section aria-labelledby="cs-tests"><h2 id="cs-tests">Test scores over time</h2>';
    if (!ts.length) html += '<p class="muted">No scored tests yet.</p>';
    else {
      var last = ts.slice(0, 12).reverse();
      html += '<div class="coach-chart" role="img" aria-label="' + esc("Scores for the last " + last.length + " tests: " + last.map(function (t) { return pct(t.score, t.total) + "%"; }).join(", ")) + '">' +
        last.map(function (t) {
          var p = pct(t.score, t.total);
          return '<div class="coach-bar"><span>' + p + '</span><i class="k-' + (t.kind === "Timed mock" ? "mock" : t.kind === "Built test" ? "built" : "rel") + '" style="height:' + Math.max(2, p * 1.5) + 'px"></i><b>' + esc(date(t.when)) + "</b></div>";
        }).join("") + "</div>" +
        '<p class="coach-legend"><span><i class="k-rel"></i>Released test or practice page</span><span><i class="k-built"></i>Built practice test</span><span><i class="k-mock"></i>Timed mock</span></p>' +
        '<div class="coach-scroll"><table class="coach-table"><thead><tr><th scope="col">Date</th><th scope="col">Test</th><th scope="col">Kind</th><th scope="col">Score</th></tr></thead><tbody>' +
        ts.map(function (t) {
          return "<tr><td>" + esc(date(t.when)) + "</td><td>" + esc(t.title) + "</td><td>" + esc(t.kind) + (t.mins != null ? " · " + (t.timeUp ? "time ran out" : t.mins + " min") : "") +
            '</td><td class="num">' + (t.kind === "Timed mock" ? t.score + " / " + t.total : pct(t.score, t.total) + "%") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    html += "</section>";

    html += '<section aria-labelledby="cs-weak"><div class="coach-head"><h2 id="cs-weak">Weak areas</h2><span class="muted small">Every question answered: practice pages, tests and quick quizzes. Lowest first; areas with fewer than 5 answers last.</span></div>';
    html += ar.length ? '<div class="coach-areas">' + ar.map(function (a) {
      var p = pct(a.right, a.n);
      return '<div class="coach-area"><span>' + esc(a.name) + '</span><span class="coach-meter"><i class="' + (p < 60 ? "lo" : p < 75 ? "mid" : "hi") + '" style="width:' + p + '%"></i></span>' +
        '<span class="num"><strong>' + p + "%</strong> of " + a.n + (a.n < 5 ? ' <span class="muted">(few)</span>' : "") + "</span></div>";
    }).join("") + "</div>" : '<p class="muted">No answers yet.</p>';
    html += "</section>";

    var total = b.reduce(function (s, v) { return s + v; }, 0), st14 = [];
    var have = {}; x.streak.days.forEach(function (dd) { have[dd] = 1; });
    for (var i = 13; i >= 0; i--) { var dn = today() - i; st14.push({ on: !!have[dn], label: dayDate(dn).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) }); }
    html += '<div class="coach-panels"><section class="coach-panel" aria-labelledby="cs-fc"><h2 id="cs-fc">Flashcards</h2>' +
      (total ? '<div class="coach-boxes" role="img" aria-label="' + total + " cards: " + b[0] + " waiting, " + b[1] + " daily, " + b[2] + " weekly, " + b[3] + " monthly, " + b[4] + ' mastered">' +
        b.map(function (v, k) { return v ? '<i class="b' + k + '" style="flex:' + v + '"></i>' : ""; }).join("") + "</div>" +
        '<div class="coach-boxnums">' + ["Waiting", "Daily", "Weekly", "Monthly", "Mastered"].map(function (l, k) { return "<span><strong>" + b[k] + "</strong>" + l + "</span>"; }).join("") + "</div>"
        : '<p class="muted">No flashcards yet.</p>') +
      '<h3>Last 14 days</h3><div class="coach-days">' + st14.map(function (s) { return '<span class="' + (s.on ? "on" : "") + '" title="' + esc(s.label + (s.on ? ": studied" : "")) + '"></span>'; }).join("") +
      '</div><p class="muted small">Filled = studied flashcards that day.</p></section>';

    html += '<section class="coach-panel" aria-labelledby="cs-es"><h2 id="cs-es">Essays</h2>' +
      (es.length ? es.map(function (e, k) {
        return '<details class="coach-essay"><summary><span>' + esc(e.title) + '</span><span class="muted small">' +
          esc([date(e.when), e.words + " words", e.note].filter(Boolean).join(" · ")) + '</span></summary><div class="coach-essay-text" data-essay="' + k + '"></div></details>';
      }).join("") : '<p class="muted">No essays yet.</p>') + "</section></div>";

    return html;
  }
  function fill(el, d) {
    var es = essays(d || {});
    el.querySelectorAll("[data-essay]").forEach(function (box) {
      var doc = new DOMParser().parseFromString(es[+box.getAttribute("data-essay")].html, "text/html");
      doc.querySelectorAll("script, style, template, noscript").forEach(function (x) { x.remove(); });
      var blocks = doc.body.querySelectorAll("p, div, li, h1, h2, h3, blockquote");
      var parts = blocks.length ? [].map.call(blocks, function (p) { return p.textContent; }) : [doc.body.textContent];
      parts.filter(function (t) { return t.trim(); }).forEach(function (t) { var p = document.createElement("p"); p.textContent = t; box.appendChild(p); });
    });
  }
  var ready = null;
  function load(url) {
    ready = ready || fetch(url).then(function (r) { if (!r.ok) throw new Error("map"); return r.json(); }).then(function (m) { MAP = m; });
    return ready;
  }
  window.litcritInsights = { load: load, html: html, fill: fill, summary: summary, tests: tests, areas: areas, boxes: boxes,
                             streak: streak, essays: essays, tile: tile, esc: esc, pct: pct, date: date, today: today, dayDate: dayDate };
})();
