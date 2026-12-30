/* VAlex browser error monitoring. No session replay, tracing, request payloads, or user identity. */
(() => {
  "use strict";

  const redact = (value) => String(value || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\bBearer\s+[A-Z0-9._~+/-]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sb_secret_|sk-|AIza)[A-Z0-9_-]{12,}\b/gi, "[secret]")
    .replace(/\b(?:\+?509[\s.-]?)?(?:\d[\s.-]?){8,12}\b/g, "[number]");

  window.sentryOnLoad = function () {
    if (!window.Sentry || typeof window.Sentry.init !== "function") return;

    window.Sentry.init({
      environment: "production",
      release: "valex-boutique@2026.12.10",
      sendDefaultPii: false,
      maxBreadcrumbs: 0,
      tracesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      beforeSend(event) {
        delete event.user;
        delete event.request;
        delete event.extra;
        delete event.fingerprint;
        delete event.culprit;
        event.breadcrumbs = [];
        const route = String(event.tags?.route || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 60);
        const area = String(event.tags?.area || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40);
        event.tags = { app: "valex", ...(route ? { route } : {}), ...(area ? { area } : {}) };
        event.transaction = "VAlex browser error";

        if (event.message) event.message = redact(event.message);
        if (event.logentry?.message) event.logentry.message = redact(event.logentry.message);
        if (Array.isArray(event.exception?.values)) {
          for (const item of event.exception.values) {
            if (item?.value) item.value = redact(item.value);
          }
        }
        if (event.contexts?.user) delete event.contexts.user;
        return event;
      },
    });
  };
})();
