/*
 * The Coach page (/coach/, Dec 4, 2026): a coach's students and their saved progress.
 *
 * Data: the database function coach_dashboard (supabase/coaches.sql) returns the coach's join code, the students
 * connected or waiting for approval (with each connected student's saved progress, the same `data` auth.js
 * syncs, minus custom flashcard sets). assets/data/coach.json (coach_data in build.py)
 * maps question IDs to weak areas and correct answers, and test slugs to titles. One student's page is drawn by
 * assets/insights.js, which the Account page also uses for a student's own progress.
 * Students connect by typing the coach's join code on their Account page; the coach approves them here.
 *
 * Views: the team list, and one student's page (#student=<id>). Coaches only read; nothing here changes a
 * student's progress. Student text (emails, essays) is always shown as text, never as HTML.
 */
(function () {
  var root = document.querySelector("[data-coach]");
  if (!root) return;
  var body = root.querySelector("[data-coach-body]");
  var auth = window.litcritAuth, BASE = window.SITE_BASE || "/";
  var DASH = null;

  var I = window.litcritInsights;
  var esc = I.esc, pct = I.pct, date = I.date, summary = I.summary, tests = I.tests, areas = I.areas, tile = I.tile;
  function ago(iso) {
    if (!iso) return "never";
    var d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
    return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 7 ? d + " days ago" : date(iso);
  }
  function nameOf(s) { return s.name || s.email; }
  function rpc(fn, args) {
    return auth.client().then(function (sb) { return sb.rpc(fn, args || {}); }).then(function (r) {
      if (r.error) throw r.error;
      return r.data;
    });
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
      html += '<p class="coach-empty">No students yet. Give students your join code below.</p>';
    } else {
      html += '<div class="coach-scroll"><table class="coach-table"><thead><tr><th scope="col">Student</th><th scope="col">Class of</th>' +
        '<th scope="col">Last active</th><th scope="col">Tests scored</th><th scope="col">Best timed mock</th><th scope="col">Weakest area</th>' +
        '<th scope="col">Streak</th><th scope="col">Cards mastered</th><th scope="col">Essays</th></tr></thead><tbody>' +
        sums.map(function (r) {
          var x = r.x;
          return "<tr><td><a href=\"#student=" + esc(r.s.id) + '">' + esc(nameOf(r.s)) + "</a>" +
            (r.s.name ? '<span class="coach-email">' + esc(r.s.email) + "</span>" : "") + "</td><td>" + esc(r.s.grad || "—") + "</td><td>" +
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
        return '<li><span>' + (s.name ? "<strong>" + esc(s.name) + "</strong> " : "") + esc(s.email) + ' <span class="muted">· ' + (s.grad ? "class of " + esc(s.grad) + " · " : "") + "asked " + esc(date(s.since)) +
          '</span></span><span class="coach-row"><button type="button" class="acct-btn coach-btn" data-approve="' + esc(s.id) + '">Approve</button>' +
          '<button type="button" class="acct-btn sync-alt" data-decline="' + esc(s.id) + '" data-email="' + esc(nameOf(s)) + '">Decline</button></span></li>';
      }).join("") + "</ul>" : '<p class="muted small">Nobody is waiting.</p>') + "</div></section>" +
      '<section class="coach-panel" aria-labelledby="coach-how-h"><h2 id="coach-how-h">How students connect</h2>' +
      '<ol class="coach-steps"><li>Give students your join code.</li><li>Each student signs in, adds their name under Your profile, and types the code under Your coaches on their Account page.</li>' +
      '<li>They show up under Waiting for your OK. Approve them, and their work appears in your list.</li></ol>' +
      '<p class="muted small">Students without an account make one first (Sign in, then Create an account). Their progress is saved to the account from then on.</p></section>';

    html += "</div>";
    html += '<p class="muted small coach-foot">Coaches can look but not change anything. A student can stop sharing with you at any time on their Account page, and you can remove a student from their page.</p>';
    body.innerHTML = html;
  }

  // ---- one student
  function drawStudent(st) {
    var html = '<p class="crumbs"><a href="#">Coach dashboard</a></p>' +
      '<h2 class="coach-name">' + esc(nameOf(st)) + "</h2>" +
      '<p class="muted">' + [st.name ? esc(st.email) : "", st.grad ? "Class of " + esc(st.grad) : "", st.school ? esc(st.school) : "", "sharing since " + esc(date(st.since)),
        "last active " + esc(ago(st.updated)).toLowerCase()].filter(Boolean).join(" · ") + "</p>" +
      I.html(st.data, st.updated) +
      '<div class="coach-end"><span class="muted small">You can see this student\u2019s work but can\u2019t change it.</span>' +
      '<button type="button" class="acct-btn sync-alt" data-decline="' + esc(st.id) + '" data-email="' + esc(nameOf(st)) + '">Remove student</button></div>';
    body.innerHTML = html;
    I.fill(body, st.data);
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
    }
    if (!job) return;
    b.disabled = true;
    job.then(load).catch(function (e) { b.disabled = false; window.alert((e && e.message && !/^[a-z_]+$/.test(e.message)) ? e.message : "Something went wrong. Please try again."); });
  });
  (window.litcritReady || Promise.resolve()).then(function () {
    if (!auth || !auth.enabled) { body.innerHTML = "<p>Accounts aren’t switched on.</p>"; return; }
    if (!window.litcritUser) {
      body.innerHTML = '<p>Sign in with your coach account to see your students.</p><p><a class="acct-btn" href="' + BASE + "account/?next=" + encodeURIComponent(location.pathname) + '">Sign in</a></p>';
      return;
    }
    return Promise.all([
      I.load(root.getAttribute("data-map")),
      rpc("coach_dashboard").then(function (d) { DASH = d; })
    ]).then(route).catch(fail);
  });
})();
