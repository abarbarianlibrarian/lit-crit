/*
 * Account page, "Your coaches" (Dec 4, 2026): the coaches who can see this student's progress or are waiting to
 * approve them (remove / cancel), and "Connect to a coach with a code". A name in Your profile is needed first.
 * Talks to the database functions in supabase/coaches.sql (my_coaches, join_coach, remove_coach).
 * Starts when account.js shows the signed-in account ("litcrit-account").
 */
(function () {
  var box = document.querySelector("[data-coaches]");
  if (!box) return;
  var auth = window.litcritAuth;
  var list = box.querySelector("[data-coaches-list]");
  var form = box.querySelector("[data-coaches-join]"), msg = form.querySelector(".acct-msg");

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function day(iso) { return iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""; }
  function say(text, ok) { msg.textContent = text || ""; msg.className = "acct-msg" + (text ? (ok ? " ok" : " err") : ""); }
  function call(fn, args) {
    return auth.client().then(function (sb) { return sb.rpc(fn, args || {}); }).then(function (r) {
      if (r.error) throw r.error;
      return r.data;
    });
  }
  function why(e) {
    var m = (e && e.message) || "";
    if (/need_name/.test(m)) return "Add your name under Your profile first, so the coach knows who you are.";
    if (/bad_code/.test(m)) return "That code didn't match a coach. Check it and try again.";
    if (/too_many_tries/.test(m)) return "Too many tries. Please wait an hour and try again.";
    if (/own_code/.test(m)) return "That's your own code.";
    if (/fetch|network/i.test(m)) return "Couldn't reach the server. Check your connection.";
    return "Something went wrong. Please try again.";
  }

  function who(c) { return c.name ? "<strong>" + esc(c.name) + '</strong> <span class="muted">(' + esc(c.email) + ")</span>" : "<strong>" + esc(c.email) + "</strong>"; }
  var noName = box.querySelector("[data-coaches-noname]");
  function draw(d) {
    var cs = (d && d.coaches) || [];
    if (noName) noName.hidden = !!(d && d.has_name);
    list.innerHTML = cs.length
      ? '<p class="coaches-sub">Coaches who can see your progress</p><ul class="coaches-list">' + cs.map(function (c) {
          var waiting = c.status !== "active";
          return '<li><span>' + who(c) + ' <span class="muted">· ' + (c.school ? esc(c.school) + " · " : "") +
            (waiting ? "waiting for the coach to approve you" : "since " + esc(day(c.since))) + "</span></span>" +
            '<button type="button" class="linkish" data-remove="' + esc(c.id) + '" data-email="' + esc(c.name || c.email) + '">' +
            (waiting ? "Cancel" : "Remove coach") + "</button></li>";
        }).join("") + "</ul>"
      : '<p class="muted small">No coach can see your progress. Only you can.</p>';
  }
  function load() {
    return call("my_coaches").then(draw).catch(function () {
      list.innerHTML = '<p class="muted small">Couldn’t load your coaches. Reload the page to try again.</p>';
    });
  }

  box.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (!b) return;
    var job = null;
    if (b.hasAttribute("data-remove")) {
      if (!window.confirm("Stop sharing your progress with " + b.getAttribute("data-email") + "?")) return;
      job = call("remove_coach", { p_coach: b.getAttribute("data-remove") });
    }
    if (!job) return;
    b.disabled = true;
    job.then(load).catch(function (e) { b.disabled = false; window.alert(why(e)); });
  });

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var code = form.code.value.trim();
    if (!code) return say("Type the code your coach gave you.");
    say(""); form.querySelector("button").disabled = true;
    call("join_coach", { p_code: code }).then(function (email) {
      form.code.value = "";
      say("Request sent to " + email + ". They'll see your work once they approve you.", true);
      return load();
    }).catch(function (e) { say(why(e)); })
      .then(function () { form.querySelector("button").disabled = false; });
  });

  var started = false;
  function start() {
    box.hidden = false;
    if (started) return;
    started = true;
    load().then(function () {
      if (location.hash === "#coaches") box.scrollIntoView({ block: "start" });
    });
  }
  window.addEventListener("litcrit-account", start);
  window.addEventListener("litcrit-profile", function () { if (started) load(); });
  if (window.litcritAccountUser) start();   // the account was already showing when this script ran
})();
