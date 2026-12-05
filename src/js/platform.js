/* ============================================================
   Where the game is running, and what that allows.

   The app (the Capacitor build in the stores) is the whole game.
   The browser at cozylathe.com becomes a demo once the app is out:
   play up to rank 5 (DEMO_RANK), then new customers wait in the app,
   and the mine stays closed (web pages can't show the store's
   rewarded ads, and free browser diamonds would ride the save code
   into the app).

   DEMO_LIVE stays false until the app is in both stores, so nobody
   playing in a browser today hits a wall with nowhere to go.
   ?demo turns the demo on for one visit, to preview or test it.
   ============================================================ */
(function (root) {
  "use strict";
  var DEMO_LIVE = false;
  var DEMO_RANK = 5;
  var APP_URL = null;   // the store page (or a cozylathe.com page linking both stores), once it exists

  function isApp() {
    var C = root.Capacitor;
    try { return !!(C && C.isNativePlatform && C.isNativePlatform()); } catch (e) { return false; }
  }
  function forced() {
    try { return /[?&]demo(?:[=&]|$)/.test(root.location.search); } catch (e) { return false; }
  }
  var demo = !isApp() && (DEMO_LIVE || forced());

  /* A GET THE APP button for any screen ("" until APP_URL exists). One click handler for all of them. */
  function appButton(desc) {
    if (!APP_URL) return "";
    return '<div class="row"><button type="button" class="act primary" data-app-link><span class="an">GET THE APP</span><span class="ad">' + desc + "</span></button></div>";
  }
  try {
    root.document.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-app-link]") : null;
      if (b && APP_URL) root.open(APP_URL, "_blank", "noopener");
    });
  } catch (e) {}

  root.Game = root.Game || {};
  root.Game.Platform = {
    isApp: isApp(),
    demo: demo,
    DEMO_RANK: DEMO_RANK,
    /* the board takes no new customers past this rank in the demo */
    boardClosed: function (rank) { return demo && rank >= DEMO_RANK; },
    mineOpen: !demo,
    APP_URL: APP_URL,
    appButton: appButton
  };
})(window);
