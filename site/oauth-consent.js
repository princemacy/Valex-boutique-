(() => {
  "use strict";

  const SUPABASE_URL = "https://amigpgmtbyfobbcjlave.supabase.co";
  const SUPABASE_PUBLIC_KEY = "sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q";
  const API = "/api/product/oauth/connection";
  const params = new URLSearchParams(window.location.search);
  const authorizationId = params.get("authorization_id") || "";
  const supabaseFactory = window.supabase;
  let client = null;
  let authorizationDetails = null;
  let previousRedirectUrl = "";
  let activeSession = null;

  const byId = (id) => document.getElementById(id);
  const sections = ["loading", "login", "consent", "error"];
  const show = (name) => sections.forEach((id) => byId(id)?.classList.toggle("hidden", id !== name));
  const setStatus = (id, message, kind = "") => {
    const node = byId(id);
    if (!node) return;
    node.textContent = message || "";
    node.className = "status" + (kind ? " " + kind : "") + (message ? "" : " hidden");
  };
  const safeRedirect = (url) => {
    if (typeof url !== "string" || !url) throw new Error("L’autorisation n’a pas fourni d’adresse de retour valide.");
    const parsed = new URL(url);
    const secure = parsed.protocol === "https:";
    const loopback = parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1" || parsed.hostname === "[::1]");
    if (!secure && !loopback) throw new Error("L’adresse de retour doit utiliser HTTPS ou une adresse locale de bouclage OAuth.");
    if (parsed.username || parsed.password) throw new Error("Adresse de retour invalide.");
    return parsed.toString();
  };
  const showError = (message) => {
    byId("error-text").textContent = message || "Une erreur empêche de terminer la connexion.";
    show("error");
  };
  const session = async () => {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    activeSession = data?.session || null;
    return activeSession;
  };
  const loadUser = async () => {
    const { data, error } = await client.auth.getUser();
    if (error) return null;
    return data?.user || null;
  };
  const maskAccountEmail = (email) => {
    if (typeof email !== "string" || !email.includes("@")) return "Compte VAlex connecté";
    const [local, domain] = email.split("@");
    const visible = local.length < 3
      ? (local[0] || "") + "•••"
      : local[0] + "•••" + local.slice(-1);
    return "Compte : " + visible + "@" + domain;
  };

  const describeIdentityScopes = (scopeString) => {
    const scopes = String(scopeString || "").split(/\s+/).filter(Boolean);
    const details = [];
    if (scopes.includes("email")) details.push("l’adresse e-mail associée à ce compte est transmise à l’application");
    if (scopes.includes("offline_access")) details.push("la connexion peut être maintenue jusqu’à sa révocation");
    const known = new Set(["email", "offline_access"]);
    const extra = scopes.filter((scope) => !known.has(scope));
    if (extra.length) details.push("des informations de compte supplémentaires sont demandées");
    if (!details.length) return "Vérifiez que vous avez lancé cette demande depuis l’application attendue.";
    return details.join(" ; ") + ". Les droits sur vos boutiques sont listés séparément ci-dessous.";
  };

  const showConsentDetails = (details, alreadyApproved = false) => {
    const name = details?.client?.name || details?.client_name || "Assistant IA";
    byId("client-name").textContent = name;

    const redirect = details?.redirect_uri;
    const redirectNode = byId("client-redirect");
    const redirectDetails = byId("redirect-details");
    const domainNode = byId("client-domain");
    if (redirect) {
      try {
        const parsed = new URL(redirect);
        const domain = parsed.hostname.replace(/^www\./i, "");
        domainNode.textContent = domain;
        domainNode.classList.remove("hidden");
        redirectNode.textContent = parsed.toString();
        redirectDetails.classList.remove("hidden");
      } catch {
        domainNode.textContent = "Destination à vérifier";
        domainNode.classList.remove("hidden");
        redirectNode.textContent = "";
        redirectDetails.classList.add("hidden");
      }
    } else {
      domainNode.textContent = "";
      domainNode.classList.add("hidden");
      redirectNode.textContent = "";
      redirectDetails.classList.add("hidden");
    }

    const requestedScope = typeof details?.scope === "string" ? details.scope :
      (typeof details?.requested_scope === "string" ? details.requested_scope : "");
    byId("client-scope").textContent = alreadyApproved
      ? "La connexion d’identité a déjà été autorisée. Vérifiez les accès VAlex ci-dessous."
      : describeIdentityScopes(requestedScope);
    show("consent");
  };
  const connectionStatus = async () => {
    const current = await session();
    if (!current?.access_token) throw new Error("Votre session VAlex a expiré. Reconnectez-vous.");
    const url = API + "/status?authorization_id=" + encodeURIComponent(authorizationId);
    const response = await fetch(url, {
      method: "GET",
      headers: { "Authorization": "Bearer " + current.access_token, "Accept": "application/json" },
      cache: "no-store",
      credentials: "omit"
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || "VAlex n’a pas pu vérifier cette connexion.");
    return body;
  };
  const activate = async () => {
    const current = await session();
    if (!current?.access_token) throw new Error("Votre session VAlex a expiré. Reconnectez-vous.");
    const response = await fetch(API + "/activate", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + current.access_token,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        authorization_id: authorizationId,
        allow_create: byId("allow-create").checked,
        allow_publish: byId("allow-publish").checked,
        allow_update: byId("allow-update").checked,
        allow_videos: byId("allow-videos").checked
      }),
      cache: "no-store",
      credentials: "omit"
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || "VAlex n’a pas pu activer cette autorisation.");
    return body;
  };
  const redirectToAssistant = (url) => {
    window.location.replace(safeRedirect(url));
  };
  const refreshAuthorization = async () => {
    if (!authorizationId || authorizationId.length < 12 || authorizationId.length > 256) {
      throw new Error("La demande d’autorisation est incomplète. Revenez dans Claude et relancez la connexion.");
    }
    const user = await loadUser();
    if (!user) {
      show("login");
      return;
    }
    const current = await session();
    if (!current?.access_token) {
      show("login");
      return;
    }
    byId("account-email").textContent = maskAccountEmail(user.email);
    const { data, error } = await client.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error || !data) throw new Error(error?.message || "Cette demande d’autorisation est invalide ou expirée.");
    if (Object.prototype.hasOwnProperty.call(data, "authorization_id")) {
      authorizationDetails = data;
      previousRedirectUrl = "";
      showConsentDetails(data, false);
      return;
    }
    if (typeof data.redirect_url !== "string") throw new Error("La réponse du serveur OAuth est incomplète.");
    previousRedirectUrl = data.redirect_url;
    const status = await connectionStatus();
    if (status?.connected === true) {
      redirectToAssistant(previousRedirectUrl);
      return;
    }
    authorizationDetails = status?.connection || null;
    showConsentDetails(authorizationDetails, true);
  };

  const start = async () => {
    if (!supabaseFactory?.createClient) throw new Error("Le service d’authentification VAlex n’est pas disponible. Rechargez la page.");
    client = supabaseFactory.createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    await refreshAuthorization();
  };

  byId("allow-create")?.addEventListener("change", () => {
    if (!byId("allow-create").checked && byId("allow-publish").checked) {
      byId("allow-publish").checked = false;
      setStatus("consent-status", "La publication a été désactivée, car elle nécessite aussi le droit de créer des brouillons.", "success");
    }
  });
  byId("allow-publish")?.addEventListener("change", () => {
    if (byId("allow-publish").checked && !byId("allow-create").checked) {
      byId("allow-create").checked = true;
      setStatus("consent-status", "La création de brouillons est également activée, car elle est nécessaire à la publication.", "success");
    }
  });

  byId("login-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("login-submit");
    const email = byId("email").value.trim();
    const password = byId("password").value;
    if (!email || !password) return setStatus("login-status", "Saisissez votre adresse e-mail et votre mot de passe.", "error");
    button.disabled = true;
    button.textContent = "Connexion en cours…";
    setStatus("login-status", "");
    try {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await refreshAuthorization();
    } catch (error) {
      setStatus("login-status", error?.message || "Connexion impossible. Vérifiez vos identifiants.", "error");
    } finally {
      button.disabled = false;
      button.textContent = "Se connecter";
    }
  });

  byId("google-login")?.addEventListener("click", async () => {
    const button = byId("google-login");
    button.disabled = true;
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.href }
      });
      if (error) throw error;
      setStatus("login-status", "Redirection vers Google…", "success");
    } catch (error) {
      setStatus("login-status", error?.message || "La connexion Google n’est pas disponible. Utilisez votre adresse e-mail et votre mot de passe VAlex.", "error");
      button.disabled = false;
    }
  });

  byId("switch-account")?.addEventListener("click", async () => {
    const button = byId("switch-account");
    button.disabled = true;
    try {
      await client.auth.signOut({ scope: "local" });
      activeSession = null;
      byId("password").value = "";
      show("login");
    } catch (error) {
      setStatus("consent-status", error?.message || "Impossible de changer de compte.", "error");
    } finally {
      button.disabled = false;
    }
  });

  byId("approve")?.addEventListener("click", async () => {
    const button = byId("approve");
    const deny = byId("deny");
    button.disabled = true;
    deny.disabled = true;
    button.textContent = "Activation sécurisée…";
    setStatus("consent-status", "VAlex enregistre vos autorisations et vérifie les droits de votre compte.");
    try {
      let redirectUrl = previousRedirectUrl;
      if (authorizationDetails && authorizationDetails.authorization_id) {
        const { data, error } = await client.auth.oauth.approveAuthorization(authorizationId);
        if (error) throw error;
        redirectUrl = data?.redirect_url || "";
        previousRedirectUrl = redirectUrl;
        authorizationDetails = null;
      }
      await activate();
      setStatus("consent-status", "Connexion autorisée. Retour vers l’assistant…", "success");
      redirectToAssistant(redirectUrl);
    } catch (error) {
      setStatus("consent-status", error?.message || "Impossible d’activer cette connexion. Relancez l’autorisation depuis Claude.", "error");
      button.disabled = false;
      deny.disabled = false;
      button.textContent = "Réessayer l’autorisation";
    }
  });

  byId("deny")?.addEventListener("click", async () => {
    const button = byId("deny");
    button.disabled = true;
    try {
      if (authorizationDetails && authorizationDetails.authorization_id) {
        const { data, error } = await client.auth.oauth.denyAuthorization(authorizationId);
        if (error) throw error;
        redirectToAssistant(data?.redirect_url || "");
      } else {
        setStatus("consent-status", "Accès VAlex refusé. Aucun droit de lecture ou d’écriture n’a été accordé à cet assistant.", "success");
        byId("approve").disabled = true;
        button.textContent = "Accès refusé";
      }
    } catch (error) {
      setStatus("consent-status", error?.message || "Impossible de refuser la demande.", "error");
      button.disabled = false;
    }
  });

  byId("retry")?.addEventListener("click", () => {
    show("loading");
    start().catch((error) => showError(error?.message));
  });

  start().catch((error) => showError(error?.message));
})();