/*
 * The Reference and Study menus at the top of every page.
 * Mouse: the menu opens on hover (CSS) and a click goes to the Reference or Study page.
 * Tap (touch screens): toggles the menu. Keyboard: Enter opens it, Tab moves through it, Escape closes it. Without JavaScript the menu names are plain links
 * to the Reference and Study pages.
 */
(function () {
  var dds = document.querySelectorAll("[data-dd]");
  if (!dds.length) return;
  document.documentElement.classList.add("nav-js");
  var hover = matchMedia("(hover: hover) and (pointer: fine)");
  function close(except) {
    dds.forEach(function (dd) {
      if (dd === except) return;
      dd.classList.remove("open");
      dd.querySelector(".ddbtn").setAttribute("aria-expanded", "false");
    });
  }
  dds.forEach(function (dd) {
    var btn = dd.querySelector(".ddbtn");
    btn.setAttribute("role", "button");
    btn.addEventListener("click", function (ev) {
      if (hover.matches && ev.detail > 0) return;   // mouse click: follow the link
      ev.preventDefault();
      var open = !dd.classList.contains("open");
      close(dd);
      dd.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) { var first = dd.querySelector(".menu a"); if (first && ev.detail === 0) first.focus(); }
    });
    // Leaving a menu with the mouse closes one opened by a click.
    dd.addEventListener("mouseleave", function () {
      if (hover.matches && dd.classList.contains("open")) {
        dd.classList.remove("open"); btn.setAttribute("aria-expanded", "false");
      }
    });
    dd.addEventListener("focusout", function (ev) {
      if (!dd.contains(ev.relatedTarget)) { dd.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); }
    });
  });
  document.addEventListener("click", function (ev) { if (!ev.target.closest("[data-dd]")) close(); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    var openDd = document.querySelector("[data-dd].open");
    if (openDd) { close(); openDd.querySelector(".ddbtn").focus(); }
  });
})();

/*
 * Poem footnotes (build.py poem_html): each * in a poem is a button.fn whose data-note holds its note.
 * Tap or click shows the note in a small popup beside it; a second tap, Escape, or a tap elsewhere
 * closes it. Delegated from the document, so poems added later (quick quiz) work too.
 */
(function () {
  var tip = null, owner = null;
  function hide() {
    if (tip) { tip.remove(); tip = null; }
    if (owner) { owner.setAttribute("aria-expanded", "false"); owner = null; }
  }
  function show(btn) {
    hide();
    owner = btn;
    btn.setAttribute("aria-expanded", "true");
    tip = document.createElement("div");
    tip.className = "fn-tip";
    tip.setAttribute("role", "note");
    tip.textContent = btn.getAttribute("data-note");
    document.body.appendChild(tip);
    var r = btn.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24);
    tip.style.maxWidth = w + "px";
    var left = Math.max(12, Math.min(r.left + window.scrollX - 12, window.scrollX + window.innerWidth - tip.offsetWidth - 12));
    tip.style.left = left + "px";
    tip.style.top = (r.bottom + window.scrollY + 6) + "px";
  }
  document.addEventListener("click", function (ev) {
    var btn = ev.target.closest && ev.target.closest("button.fn");
    if (btn) { ev.preventDefault(); if (btn === owner) hide(); else show(btn); return; }
    if (tip && !ev.target.closest(".fn-tip")) hide();
  });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && tip) { var b = owner; hide(); b.focus(); } });
  window.addEventListener("resize", hide);
})();
