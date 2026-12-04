/*
 * The Coach page (/coach/, Dec 4, 2026): a coach's students and their saved progress.
 *
 * Data: the database function coach_dashboard (supabase/coaches.sql) returns the coach's join code, the students
 * connected or waiting for approval (with each connected student's saved progress, the same `data` auth.js
 * syncs, minus custom flashcard sets) and unanswered invites. assets/data/coach.json (coach_data in build.py)
 * maps question IDs to weak areas and correct answers, and test slugs to titles.
 * Invites are sent by the Edge Function coach-invite (supabase/functions/coach-invite), which emails the student.
 *
 * Views: the team list, and one student's page (#student=<id>). Coaches only read; nothing here changes a
 * student's progress. Student text (emails, essays) is always shown as text, never as HTML.
 */
(function () {
  var root = document.querySelector("[data-coach]");
  if (!root) return;
  var body = root.querySelector("[data-coach-body]");
  var auth = window.litcritAuth, cfg = window.LITCRIT_AUTH || {}, BASE = window.SITE_BASE || "/";
  var MAP = null, DASH = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(o) { return Object.keys(o || {}).length; }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function date(t) { return t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""; }
  function today() { var d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 864e5); }
  function dayDate(day) { var dt = new Date(day * 864e5); return new Date(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()); }
  function ago(iso) {
    if (!iso) return "never";
    var d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
    return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 7 ? d + " days ago" : date(iso);
  }
  function rpc(fn, args) {
    return auth.client().then(function (sb) { return sb.rpc(fn, args || {}); }).then(function (r) {
      if (r.error) throw r.error;
      return r.data;
    });
  }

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

  // ---- the team list
  function drawTeam() {
    var all = DASH.students || [];
    var active = all.filter(function (s) { return s.status === "active"; });
    var waiting = all.filter(function (s) { return s.status !== "active"; });
    var sums = active.map(function (s) { return { s: s, x: summary(s) }; });

    var week = sums.filter(function (r) { return r.x.active && Date.now() - Date.parse(r.x.active) < 7 * 864e5; }).length;
    var recent = [], tally = {};
    active.forEach(function (s) {
      tests(s.data || {}).forEach(function (t) { if (t.kind !== "Timed mock" && Date.now() - t.when < 30 * 864e5) recent.push(100 * t.score / t.total); });
      areas(s.data || {}).forEach(function (a) { var t = tally[a.name] || (tally[a.name] = { right: 0, n: 0 }); t.right += a.right; t.n += a.n; });
    });
    var weakAll = Object.keys(tally).filter(function (k) { return tally[k].n >= 10; })
      .sort(function (a, b) { return tally[a].right / tally[a].n - tally[b].right / tally[b].n; })[0];
    var going = sums.filter(function (r) { return r.x.streak.n > 0; }).length;

    var html = "";
    if (active.length) {
      html += '<section class="coach-tiles" aria-label="At a glance">' +
        tile("Active this week", week + ' <small>of ' + active.length + "</small>") +
        tile("Average test score", recent.length ? Math.round(recent.reduce(function (a, b) { return a + b; }, 0) / recent.length) + "%" : "—", "last 30 days") +
        tile("Weakest area overall", weakAll ? esc(weakAll) : "—", weakAll ? pct(tally[weakAll].right, tally[weakAll].n) + "% right across your students" : "not enough answers yet", true) +
        tile("Flashcard streaks going", String(going)) + "</section>";
    }
    html += '<section aria-labelledby="coach-roster-h"><div class="coach-head"><h2 id="coach-roster-h">Your students · ' + active.length + "</h2>" +
      (active.length ? '<span class="muted small">Click a student to see their tests, weak areas, flashcards and essays.</span>' : "") + "</div>";
    if (!active.length) {
      html += '<p class="coach-empty">No students yet. Give students your join code below, or invite them by email.</p>';
    } else {
      html += '<div class="coach-scroll"><table class="coach-table"><thead><tr><th scope="col">Student</th><th scope="col">Class of</th>' +
        '<th scope="col">Last active</th><th scope="col">Tests scored</th><th scope="col">Best timed mock</th><th scope="col">Weakest area</th>' +
        '<th scope="col">Streak</th><th scope="col">Cards mastered</th><th scope="col">Essays</th></tr></thead><tbody>' +
        sums.map(function (r) {
          var x = r.x;
          return "<tr><td><a href=\"#student=" + esc(r.s.id) + '">' + esc(r.s.email) + "</a></td><td>" + esc(r.s.grad || "—") + "</td><td>" +
            esc(ago(x.active)) + "</td><td>" + (x.tests ? x.tests + " · avg " + x.avg + "%" : "—") + "</td><td>" +
            (x.best ? x.best.score + " / " + x.best.total : "—") + "</td><td>" + (x.weak ? esc(x.weak.name) : "—") + "</td><td>" +
            (x.streak.n ? x.streak.n + (x.streak.n === 1 ? " day" : " days") : "—") + "</td><td>" + x.mastered + "</td><td>" + x.essays + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    html += "</section>";

    html += '<div class="coach-panels"><section class="coach-panel" aria-labelledby="coach-code-h"><h2 id="coach-code-h">Your join code</h2>' +
      '<div class="coach-row"><span class="coach-code" data-code>' + esc(DASH.code) + '</span>' +
      '<button type="button" class="acct-btn coach-btn" data-copy>Copy code</button>' +
      '<button type="button" class="linkish" data-newcode>Make a new code</button></div>' +
      '<p class="muted small">Students type this on their Account page, under Your coaches. Each one waits for your OK before you can see their work. A new code stops the old one; students already connected stay.</p>' +
      '<div class="coach-sub"><h3>Waiting for your OK</h3>' +
      (waiting.length ? '<ul class="coach-list">' + waiting.map(function (s) {
        return '<li><span>' + esc(s.email) + ' <span class="muted">· ' + (s.grad ? "class of " + esc(s.grad) + " · " : "") + "asked " + esc(date(s.since)) +
          '</span></span><span class="coach-row"><button type="button" class="acct-btn coach-btn" data-approve="' + esc(s.id) + '">Approve</button>' +
          '<button type="button" class="acct-btn sync-alt" data-decline="' + esc(s.id) + '" data-email="' + esc(s.email) + '">Decline</button></span></li>';
      }).join("") + "</ul>" : '<p class="muted small">Nobody is waiting.</p>') + "</div></section>";

    var inv = DASH.invites || [];
    html += '<section class="coach-panel" aria-labelledby="coach-inv-h"><h2 id="coach-inv-h">Invite by email</h2>' +
      '<form class="coach-invite" data-invite novalidate><label for="coach-inv-email">Student’s email</label>' +
      '<div class="coach-row"><input type="email" id="coach-inv-email" name="email" placeholder="name@example.org" autocomplete="off" required>' +
      '<button type="submit" class="acct-btn coach-btn">Send invite</button></div><p class="acct-msg" role="status"></p></form>' +
      '<p class="muted small">We email the student a link to accept or decline. If they don’t have an account yet, they make one with that email, and the invite is waiting. Invites expire after 14 days.</p>' +
      '<div class="coach-sub"><h3>Invites not answered yet</h3>' +
      (inv.length ? '<ul class="coach-list">' + inv.map(function (i) {
        return '<li><span>' + esc(i.email) + ' <span class="muted">· ' + (i.sent ? "emailed " + esc(date(i.sent)) : "not sent yet") + "</span></span>" +
          '<span class="coach-row"><button type="button" class="linkish" data-resend="' + esc(i.id) + '">' + (i.sent ? "Resend" : "Send") + "</button>" +
          '<button type="button" class="linkish" data-cancel="' + esc(i.id) + '">Cancel</button></span></li>';
      }).join("") + "</ul>" : '<p class="muted small">None.</p>') + "</div></section></div>";

    html += '<p class="muted small coach-foot">Coaches can look but not change anything. A student can stop sharing with you at any time on their Account page, and you can remove a student from their page.</p>';
    body.innerHTML = html;
  }
  function tile(label, value, sub, words) {
    return '<div class="coach-tile"><div class="coach-tile-label">' + label + '</div><div class="coach-tile-value' + (words ? " words" : "") + '">' + value +
      "</div>" + (sub ? '<div class="muted small">' + sub + "</div>" : "") + "</div>";
  }

  // ---- one student
  function drawStudent(st) {
    var d = st.data || {}, x = summary(st), ts = tests(d), ar = areas(d), b = boxes(d), es = essays(d);
    var answered = ar.reduce(function (s, a) { return s + a.n; }, 0), right = ar.reduce(function (s, a) { return s + a.right; }, 0);
    var mocks = ts.filter(function (t) { return t.kind === "Timed mock"; });
    var html = '<p class="crumbs"><a href="#">Coach dashboard</a></p>' +
      '<h2 class="coach-name">' + esc(st.email) + "</h2>" +
      '<p class="muted">' + [st.grad ? "Class of " + esc(st.grad) : "", st.school ? esc(st.school) : "", "sharing since " + esc(date(st.since)),
        "last active " + esc(ago(st.updated)).toLowerCase()].filter(Boolean).join(" · ") + "</p>";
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

    html += '<div class="coach-end"><span class="muted small">You can see this student’s work but can’t change it.</span>' +
      '<button type="button" class="acct-btn sync-alt" data-decline="' + esc(st.id) + '" data-email="' + esc(st.email) + '">Remove student</button></div>';
    body.innerHTML = html;
    // Essays: the student's text only, as paragraphs (never their HTML).
    body.querySelectorAll("[data-essay]").forEach(function (el) {
      var doc = new DOMParser().parseFromString(es[+el.getAttribute("data-essay")].html, "text/html");
      doc.querySelectorAll("script, style, template, noscript").forEach(function (x) { x.remove(); });
      var blocks = doc.body.querySelectorAll("p, div, li, h1, h2, h3, blockquote");
      var parts = blocks.length ? [].map.call(blocks, function (p) { return p.textContent; }) : [doc.body.textContent];
      parts.filter(function (t) { return t.trim(); }).forEach(function (t) { var p = document.createElement("p"); p.textContent = t; el.appendChild(p); });
    });
    window.scrollTo(0, 0);
  }

  // ---- routing and loading
  function route() {
    if (!DASH) return;
    var m = location.hash.match(/^#student=([0-9a-f-]{36})$/);
    var st = m && (DASH.students || []).filter(function (s) { return s.id === m[1] && s.status === "active"; })[0];
    if (st) drawStudent(st); else drawTeam();
  }
  function load() {
    return rpc("coach_dashboard").then(function (d) { DASH = d; route(); });
  }
  function fail(e) {
    var m = (e && e.message) || "";
    body.innerHTML = /not_a_coach/.test(m)
      ? '<p>This page is for coach accounts. If you coach UIL Literary Criticism, choose <strong>Coach</strong> under Your profile on your <a href="' + BASE + 'account/">Account page</a>, then come back.</p>'
      : '<p>Couldn’t load your students. Check your connection and reload the page.</p>';
  }
  window.addEventListener("hashchange", route);

  body.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (!b) return;
    var job = null;
    if (b.hasAttribute("data-copy")) {
      var code = DASH.code;
      (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy code"; }, 1500); })
        .catch(function () { window.prompt("Copy your join code:", code); });
      return;
    }
    if (b.hasAttribute("data-newcode")) {
      if (!window.confirm("Make a new join code? The old code stops working. Students already connected stay connected.")) return;
      job = rpc("coach_new_code");
    } else if (b.hasAttribute("data-approve")) job = rpc("coach_approve", { p_student: b.getAttribute("data-approve") });
    else if (b.hasAttribute("data-decline")) {
      if (!window.confirm("Remove " + b.getAttribute("data-email") + "? You'll no longer see their work. They can connect again with your code.")) return;
      job = rpc("coach_remove", { p_student: b.getAttribute("data-decline") }).then(function () { if (location.hash) history.replaceState(null, "", location.pathname); });
    } else if (b.hasAttribute("data-cancel")) job = rpc("coach_cancel_invite", { p_invite: b.getAttribute("data-cancel") });
    else if (b.hasAttribute("data-resend")) job = invite({ id: b.getAttribute("data-resend") });
    if (!job) return;
    b.disabled = true;
    job.then(load).catch(function (e) { b.disabled = false; window.alert((e && e.message && !/^[a-z_]+$/.test(e.message)) ? e.message : "Something went wrong. Please try again."); });
  });
  body.addEventListener("submit", function (ev) {
    var f = ev.target.closest("[data-invite]");
    if (!f) return;
    ev.preventDefault();
    var msg = f.querySelector(".acct-msg"), btn = f.querySelector("button"), email = f.email.value.trim();
    function say(t, ok) { msg.textContent = t; msg.className = "acct-msg" + (ok ? " ok" : " err"); }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return say("Type the student’s email address.");
    btn.disabled = true; say("Sending…", true);
    invite({ email: email }).then(function () { return load(); }).then(function () {
      var m2 = body.querySelector("[data-invite] .acct-msg");
      if (m2) { m2.textContent = "Invite emailed to " + email + "."; m2.className = "acct-msg ok"; }
    }).catch(function (e) { btn.disabled = false; say((e && e.message) || "Couldn’t send the invite."); });
  });
  function invite(payload) {
    return auth.client().then(function (sb) { return sb.auth.getSession(); }).then(function (r) {
      var s = r && r.data && r.data.session;
      if (!s) throw new Error("Please sign in again.");
      return fetch(cfg.url + "/functions/v1/coach-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + s.access_token, "apikey": cfg.key },
        body: JSON.stringify(payload)
      });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok) throw new Error(j.error || "Couldn’t send the invite.");
        return j;
      });
    });
  }

  (window.litcritReady || Promise.resolve()).then(function () {
    if (!auth || !auth.enabled) { body.innerHTML = "<p>Accounts aren’t switched on.</p>"; return; }
    if (!window.litcritUser) {
      body.innerHTML = '<p>Sign in with your coach account to see your students.</p><p><a class="acct-btn" href="' + BASE + "account/?next=" + encodeURIComponent(location.pathname) + '">Sign in</a></p>';
      return;
    }
    return Promise.all([
      fetch(root.getAttribute("data-map")).then(function (r) { if (!r.ok) throw new Error("map"); return r.json(); }).then(function (m) { MAP = m; }),
      rpc("coach_dashboard").then(function (d) { DASH = d; })
    ]).then(route).catch(fail);
  });
})();
