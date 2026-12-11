/* Route bridge loaded as an external classic script so it remains compatible with VAlex CSP. */
(function () {
  "use strict";
  const isChallengeRoute = () => /^#\/defis-influenceur(?:[/?]|$)/i.test(location.hash || "");
  try {
    if (typeof V !== "undefined" && V && typeof V.home === "function" && !V.__vxChallengeHomeGuard) {
      const originalHome = V.home;
      V.home = function () {
        if (isChallengeRoute()) return Promise.resolve();
        return originalHome.apply(this, arguments);
      };
      V.__vxChallengeHomeGuard = true;
    }
  } catch (_) {}
})();
