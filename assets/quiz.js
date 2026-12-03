/*
 * Practice questions:
 *   - clicking a choice selects it; the selection can be changed freely;
 *   - the score bar's "Score test" button grades every question on the page at once:
 *     each choice is marked right or wrong, links appear, and the bar shows the score;
 *     after scoring, answers are locked until "Clear my answers";
 *   - unanswered questions score 0; redacted questions score their points automatically.
 * Part 1 questions are worth 1 point, Parts 2 and 3 are worth 2.
 * Selections, and whether a page has been scored, are remembered in this browser (localStorage);
 * for signed-in visitors auth.js also saves them to their account.
 * Outside practice tests (term, author, work and poem pages: .quiz[data-instant]) each question is
 * marked the moment a choice is clicked, its links appear, and nothing is saved or restored.
 *
 * Quizzes drawn after the page loads (generated tests, /test/build/, Dec 2026) are started with
 * window.litcritInitQuiz(quiz). Such a quiz may carry its own storage as quiz.litcritStore
 * ({get, save, forget, isScored, setScored, record, unrecord, last, cleared}), so its answers and
 * score are kept apart from the released tests' (see defaultStore for what each one does).
 */
// Signed-in visitors: wait until their saved progress has been loaded (auth.js).
(window.litcritReady || Promise.resolve()).then(function () {
  var quizzes = document.querySelectorAll(".quiz");
  document.documentElement.classList.add("quiz-ready");

  // ---- remembering answers and scored pages
  var KEY = "litcrit-answers-v1", SCORED = "litcrit-scored-v1", SCORES = "litcrit-test-scores-v1";
  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; }
  }
  function store(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
  }
  function saveAnswer(id, letter) { var a = load(KEY); a[id] = letter; store(KEY, a); }
  function forget(ids) { var a = load(KEY); ids.forEach(function (id) { delete a[id]; }); store(KEY, a); }
  function quizKey(quiz, i) { return location.pathname + "#" + i; }
  function setScored(key, on) { var s = load(SCORED); if (on) s[key] = 1; else delete s[key]; store(SCORED, s); }
  // Where a quiz keeps its answers and score: released tests and every other page use the shared keys.
  function defaultStore(quiz) {
    var key = function () { return quiz.getAttribute("data-key"); };
    var cache = null;
    return {
      get: function (id) { cache = cache || load(KEY); return cache[id]; },   // read once, at start-up
      save: saveAnswer,
      forget: forget,
      isScored: function () { return !!load(SCORED)[key()]; },
      setScored: function (on) { setScored(key(), on); },
      record: function (r) {
        var all = load(SCORES), prev = all[location.pathname];
        r.key = key(); r.when = prev && prev.when || Date.now();
        all[location.pathname] = r;
        store(SCORES, all);
      },
      unrecord: function () {
        var scores = load(SCORES);
        if (scores[location.pathname] && scores[location.pathname].key === key()) {
          delete scores[location.pathname];
          store(SCORES, scores);
        }
      },
      last: function () { saveLast(quiz); },
      cleared: function () { if (load(LAST).p === location.pathname) saveLast(quiz); }
    };
  }
  function storeOf(quiz) { return quiz.litcritStore || (quiz.litcritDefault = quiz.litcritDefault || defaultStore(quiz)); }
  // The practice test answered most recently, for the Study page's "Pick up where you left off".
  var LAST = "litcrit-last-v1";
  function saveLast(quiz) {
    var bar = quiz.querySelector("[data-scorebar]");
    if (!bar || bar.getAttribute("data-test") !== "1") return;
    var h1 = document.querySelector("h1");
    store(LAST, { p: location.pathname, t: h1 ? h1.textContent.trim() : document.title,
                  a: quiz.querySelectorAll(".q.answered:not([data-auto])").length,
                  n: quiz.querySelectorAll(".q:not([data-auto])").length, when: Date.now() });
  }

  // ---- keep the score bar just under the sticky site header
  function setOffset() {
    var top = document.querySelector(".top");
    var sticky = top && getComputedStyle(top).position === "sticky";
    document.documentElement.style.setProperty("--quiz-top", (sticky ? top.offsetHeight : 0) + "px");
  }
  setOffset();
  window.addEventListener("resize", setOffset);

  function points(q) { return parseInt(q.getAttribute("data-points"), 10) || 1; }
  function correctOf(q) { return (q.getAttribute("data-correct") || "").split("").filter(Boolean); }

  function select(q, letter, restoring) {
    q.querySelectorAll(".choice").forEach(function (b) {
      var on = b.getAttribute("data-letter") === letter;
      b.classList.toggle("selected", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    q.setAttribute("data-answer", letter);
    q.classList.add("answered");
    if (!restoring) storeOf(q.closest(".quiz")).save(q.getAttribute("data-qid"), letter);
  }

  function grade(q) {
    if (q.hasAttribute("data-auto")) return;
    var picked = q.getAttribute("data-answer") || "", correct = correctOf(q);
    var right = !!picked && correct.indexOf(picked) >= 0;
    q.classList.add("graded", right ? "got-it" : "missed");
    q.querySelectorAll(".choice").forEach(function (b) {
      var letter = b.getAttribute("data-letter");
      var isRight = correct.indexOf(letter) >= 0;
      b.classList.add(isRight ? "right" : "wrong");
      if (letter === picked) b.classList.add("picked");
      b.disabled = true;
      b.querySelector(".cmark").textContent = isRight ? "✓" : "✗";
      b.setAttribute("aria-label", letter + ". " + b.querySelector(".ctext").textContent +
        (isRight ? " (correct answer)" : " (incorrect)") + (letter === picked ? ", your choice" : ""));
    });
    var p = points(q), word = p === 1 ? " point" : " points";
    if (q.closest("[data-instant]")) {
      q.querySelector(".qresult").innerHTML = right ? "<strong>Correct.</strong>"
        : "<strong>Not quite.</strong> The answer is " + correct.join(", ") + ".";
      return;
    }
    q.querySelector(".qresult").innerHTML = right
      ? "<strong>Correct.</strong> +" + p + word
      : picked
        ? "<strong>Not quite.</strong> The answer is " + correct.join(", ") + ". 0 of " + p + word
        : "<strong>Not answered.</strong> The answer is " + correct.join(", ") + ". 0 of " + p + word;
  }

  // ---- score report: points by part, with Part 2 split into novel, play and poetry
  function renderReport(quiz) {
    var box = quiz.querySelector("[data-report]");
    if (!box) return;
    if (!quiz.classList.contains("scored")) { box.hidden = true; box.innerHTML = ""; return; }
    var groups = {}, order = [];
    function tally(key, label, q) {
      if (!groups[key]) { groups[key] = { label: label, earned: 0, possible: 0, right: 0, count: 0 }; order.push(key); }
      var g = groups[key], p = points(q);
      g.possible += p; g.count++;
      if (q.hasAttribute("data-auto") || q.classList.contains("got-it")) { g.earned += p; g.right++; }
    }
    var total = { earned: 0, possible: 0, right: 0, count: 0 };
    quiz.querySelectorAll(".q").forEach(function (q) {
      var part = q.getAttribute("data-part") || "";
      tally("p" + part, part ? "Part " + part : "Other", q);
      var sec = q.getAttribute("data-section");
      if (part === "2" && sec) tally("p2-" + sec, sec, q);
      var p = points(q);
      total.possible += p; total.count++;
      if (q.hasAttribute("data-auto") || q.classList.contains("got-it")) { total.earned += p; total.right++; }
    });
    function pct(g) { return g.possible ? Math.round(100 * g.earned / g.possible) : 0; }
    function row(g, cls) {
      return '<tr class="' + (cls || "") + '"><th scope="row">' + g.label + "</th>" +
        "<td>" + g.right + " of " + g.count + "</td>" +
        "<td><strong>" + g.earned + "</strong> / " + g.possible + "</td>" +
        '<td class="rp-bar"><span style="width:' + pct(g) + '%"></span><em>' + pct(g) + "%</em></td></tr>";
    }
    var rows = "";
    order.filter(function (k) { return k.indexOf("-") < 0; }).sort().forEach(function (k) {
      rows += row(groups[k]);
      if (k === "p2") {
        ["Novel", "Play", "Poetry"].forEach(function (sec) {
          if (groups["p2-" + sec]) rows += row(groups["p2-" + sec], "sub");
        });
      }
    });
    total.label = "Total";
    box.innerHTML = "<h2>Score report</h2>" +
      '<table class="rp"><thead><tr><th>Section</th><th>Correct</th><th>Points</th><th>Score</th></tr></thead>' +
      "<tbody>" + rows + "</tbody><tfoot>" + row(total, "total") + "</tfoot></table>";
    box.hidden = false;
  }

  function update(quiz) {
    renderReport(quiz);
    var bar = quiz.querySelector("[data-scorebar]");
    if (!bar) return;
    var qs = quiz.querySelectorAll(".q");
    var scored = quiz.classList.contains("scored");
    var total = 0, earned = 0, lost = 0, answered = 0, right = 0, graded = 0;
    qs.forEach(function (q) {
      var p = points(q);
      total += p;
      if (q.hasAttribute("data-auto")) { earned += p; answered++; return; }
      if (q.classList.contains("answered")) answered++;
      if (q.classList.contains("graded")) {
        graded++;
        if (q.classList.contains("got-it")) { earned += p; right++; } else lost += p;
      }
    });
    bar.classList.toggle("revealed", scored);
    bar.classList.toggle("done", scored);
    bar.querySelector("[data-sb-score]").textContent = earned;
    bar.querySelector("[data-sb-answered]").textContent = answered + " of " + qs.length + " answered";
    bar.querySelector("[data-sb-acc]").textContent = scored && graded
      ? right + " of " + graded + " correct (" + Math.round(100 * right / graded) + "%)" : "";
    bar.querySelector("[data-sb-right]").style.width = (100 * (scored ? earned / total : answered / qs.length)) + "%";
    bar.querySelector("[data-sb-wrong]").style.width = (scored ? 100 * lost / total : 0) + "%";
    bar.querySelector("[data-sb-go]").hidden = scored;
    bar.querySelector("[data-sb-clear]").hidden = !scored && answered === quiz.querySelectorAll(".q[data-auto]").length;
  }

  // A scored test's result is kept for the Tests page (score and the questions to reset).
  function recordTest(quiz) {
    var bar = quiz.querySelector("[data-scorebar]");
    if (!bar || bar.getAttribute("data-test") !== "1") return;
    var earned = 0, total = 0, right = 0, graded = 0, qids = [];
    quiz.querySelectorAll(".q").forEach(function (q) {
      var p = points(q);
      total += p;
      if (q.hasAttribute("data-auto")) { earned += p; return; }
      qids.push(q.getAttribute("data-qid"));
      graded++;
      if (q.classList.contains("got-it")) { earned += p; right++; }
    });
    storeOf(quiz).record({ score: earned, total: total, right: right, graded: graded, qids: qids });
  }

  function scoreQuiz(quiz, restoring) {
    quiz.classList.add("scored");
    quiz.querySelectorAll(".q").forEach(grade);
    if (!restoring) storeOf(quiz).setScored(true);
    recordTest(quiz);
    update(quiz);
  }

  function clearQuiz(quiz) {
    var ids = [];
    quiz.querySelectorAll(".q:not([data-auto])").forEach(function (q) {
      if (q.classList.contains("answered")) ids.push(q.getAttribute("data-qid"));
      q.classList.remove("answered", "graded", "got-it", "missed");
      q.removeAttribute("data-answer");
      q.querySelector(".qresult").innerHTML = "";
      q.querySelectorAll(".choice").forEach(function (b) {
        b.classList.remove("right", "wrong", "picked", "selected");
        b.disabled = false;
        b.setAttribute("aria-pressed", "false");
        b.removeAttribute("aria-label");
        b.querySelector(".cmark").textContent = "";
      });
    });
    quiz.classList.remove("scored");
    var st = storeOf(quiz);
    st.setScored(false);
    st.unrecord();
    st.forget(ids);
    update(quiz);
    st.cleared();
    quiz.dispatchEvent(new CustomEvent("litcrit:cleared", { detail: { answered: ids.length } }));   // mock.js
  }

  // ---- start up
  function initQuiz(quiz, i) {
    if (quiz.hasAttribute("data-instant")) return;   // instant questions: nothing to restore
    if (!quiz.hasAttribute("data-key")) quiz.setAttribute("data-key", quizKey(quiz, i));
    quiz.litcritClear = function () { clearQuiz(quiz); };   // used by mock.js to start a timed test fresh
    var st = storeOf(quiz);
    quiz.querySelectorAll(".q:not([data-auto])").forEach(function (q) {
      var letter = st.get(q.getAttribute("data-qid"));
      if (letter && q.querySelector('.choice[data-letter="' + letter + '"]')) select(q, letter, true);
    });
    var bar = quiz.querySelector("[data-scorebar]");
    if (bar) {
      var go = document.createElement("button");
      go.type = "button";
      go.className = "sb-go";
      go.setAttribute("data-sb-go", "");
      go.textContent = bar.getAttribute("data-test") === "1" ? "Score test" : "Score answers";
      bar.querySelector("[data-sb-clear]").insertAdjacentElement("beforebegin", go);
      go.addEventListener("click", function () {
        var left = quiz.querySelectorAll(".q:not([data-auto]):not(.answered)").length;
        if (left && !confirm(left + (left === 1 ? " question is" : " questions are") +
            " unanswered and will score 0. Score anyway?")) return;
        scoreQuiz(quiz, false);
      });
      bar.querySelector("[data-sb-clear]").addEventListener("click", function () {
        if (confirm("Clear your answers to the questions on this page? You can then answer them again.")) clearQuiz(quiz);
      });
      bar.hidden = false;
    }
    if (st.isScored()) scoreQuiz(quiz, true);
    else update(quiz);
  }
  quizzes.forEach(initQuiz);
  window.litcritInitQuiz = function (quiz) { initQuiz(quiz, document.querySelectorAll(".quiz").length); };
  document.dispatchEvent(new Event("litcrit:quizjs"));

  document.addEventListener("click", function (ev) {
    var choice = ev.target.closest(".choice");
    if (!choice) return;
    var q = choice.closest(".q"), quiz = q.closest(".quiz");
    if (quiz.hasAttribute("data-instant")) {
      if (q.classList.contains("graded")) return;
      select(q, choice.getAttribute("data-letter"), true);   // true: don't save
      grade(q);
      return;
    }
    if (quiz.classList.contains("scored")) return;
    select(q, choice.getAttribute("data-letter"), false);
    update(quiz);
    storeOf(quiz).last();
  });
});
