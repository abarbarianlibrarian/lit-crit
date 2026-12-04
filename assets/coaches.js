/*
 * Account page, "Your coaches" (Dec 4, 2026): invites from coaches (accept / decline), the coaches who can see
 * this student's progress or are waiting to approve them (remove), and "Connect to a coach with a code".
 * Talks to the database functions in supabase/coaches.sql (my_coaches, join_coach, accept_coach_invite,
 * decline_coach_invite, remove_coach). Starts when account.js shows the signed-in account ("litcrit-account").
 * A coach invite email links to /account/?coach-invite=1#coaches.
 */
(function () {
  var box = document.querySelector("[data-coaches]");
  if (!box) return;
  var auth = window.litcritAuth;
  var params = new URLSearchParams(location.search);
  var invites = box.querySelector("[data-coaches-invites]"), list = box.querySelector("[data-coaches-list]");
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
    if (/bad_code/.test(m)) return "That code didn't match a coach. Check it and try again.";
    if (/too_many_tries/.test(m)) return "Too many tries. Please wait an hour and try again.";
    if (/own_code/.test(m)) return "That's your own code.";
    if (/no_invite/.test(m)) return "That invite has expired or was cancelled.";
    if (/fetch|network/i.test(m)) return "Couldn't reach the server. Check your connection.";
    return "Something went wrong. Please try again.";
  }

  // Signed out and arriving from an invite email: say what to do.
  if (params.get("coach-invite") && !window.litcritUser) {
    var acct = document.querySelector("[data-account]");
    if (acct) {
      var note = document.createElement("p");
      note.className = "coaches-note";
      note.textContent = "A coach invited you to share your progress. Sign in, or create an account, with the email address the invite was sent to. The invite will be waiting under Your coaches.";
      acct.insertBefore(note, acct.firstChild);
    }
  }

  function draw(d) {
    var inv = (d && d.invites) || [], cs = (d && d.coaches) || [];
    invites.innerHTML = inv.map(function (i) {
      return '<div class="coaches-invite"><p><strong>' + esc(i.email) + "</strong>" + (i.school ? " (" + esc(i.school) + ")" : "") +
        " wants to see your Lit Crit progress.</p><p class=\"muted small\">If you accept, this coach can see your work (listed below) but can't change it.</p>" +
        '<div class="coaches-row"><button type="button" class="acct-btn" data-accept="' + esc(i.id) + '">Accept</button>' +
        '<button type="button" class="acct-btn sync-alt" data-decline="' + esc(i.id) + '">Decline</button></div></div>';
    }).join("");
    list.innerHTML = cs.length
      ? '<p class="coaches-sub">Coaches who can see your progress</p><ul class="coaches-list">' + cs.map(function (c) {
          var waiting = c.status !== "active";
          return '<li><span>' + esc(c.email) + ' <span class="muted">· ' + (c.school ? esc(c.school) + " · " : "") +
            (waiting ? "waiting for the coach to approve you" : "since " + esc(day(c.since))) + "</span></span>" +
            '<button type="button" class="linkish" data-remove="' + esc(c.id) + '" data-email="' + esc(c.email) + '">' +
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
    if (b.hasAttribute("data-accept")) job = call("accept_coach_invite", { p_invite: b.getAttribute("data-accept") });
    else if (b.hasAttribute("data-decline")) job = call("decline_coach_invite", { p_invite: b.getAttribute("data-decline") });
    else if (b.hasAttribute("data-remove")) {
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
      if (location.hash === "#coaches" || params.get("coach-invite")) box.scrollIntoView({ block: "start" });
    });
  }
  window.addEventListener("litcrit-account", start);
  if (window.litcritAccountUser) start();   // the account was already showing when this script ran
})();
