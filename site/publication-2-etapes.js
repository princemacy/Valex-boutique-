/* VAlex : publication d'un NOUVEAU produit en 2 étapes.
   La modification d'un produit existant garde l'ancien formulaire.
   Ordre d'enregistrement : brouillon, photos, variantes, puis publication en dernier :
   une coupure ne laisse jamais un produit incomplet en ligne. */
(function () {
  "use strict";
  var WORDS = { "sacs-bijoux": "montre mont bague chaine bijou bracelet collier", "mode-robes": "rob jipon jupe", "chaussures-baskets": "tenis soulye", "chaussures-femme": "soulye talon", "chaussures-homme": "soulye mocassin", "chaussures-sandales": "sapat", "tech-telephones": "telefon iphone samsung", "mode-hauts-homme": "chemiz mayo maillot polo", "mode-hauts-femme": "blouz", "mode-bas-homme": "pantalon jean bout", "mode-bas-femme": "pantalon jean", "sacs-main": "sak", "sacs-dos": "sak lekol", "beaute-cheveux": "cheve meche perik", "beaute-parfums": "pafen", "autre-livres": "liv kaye", "tech-audio": "ekoute airpods", "sacs-lunettes": "linet kasket sentiwon", "bebe-jouets": "jwet", "bebe-soins": "kouch bibwon" };
  var MORE_COLORS = [["Gris clair", "#CCCCCC"], ["Anthracite", "#383838"], ["Corail", "#FF7F6E"], ["Moutarde", "#C9A23A"], ["Vert clair", "#8BC34A"], ["Olive", "#808000"], ["Menthe", "#98E0C0"], ["Turquoise", "#26C6DA"], ["Bleu roi", "#2346C8"], ["Lilas", "#C8A2D8"], ["Crème", "#FFF3D6"], ["Ivoire", "#FFFBE8"], ["Or rose", "#D8A39D"]];
  var DEPS = ["Artibonite", "Centre", "Grand'Anse", "Nippes", "Nord", "Nord-Est", "Nord-Ouest", "Ouest", "Sud", "Sud-Est"];
  var CONDITIONS = ["Neuf avec étiquette", "Neuf sans étiquette", "Comme neuf", "Très bon état", "Bon état", "Usé"];
  var UNITS = [["piece", "à la pièce"], ["paire", "à la paire"], ["paquet", "au paquet"], ["douzaine", "à la douzaine"], ["carton", "au carton"], ["caisse", "à la caisse"], ["sac", "au sac"], ["lot", "au lot"]];
  var AUDIENCES = [["femme", "Femme"], ["homme", "Homme"], ["mixte", "Unisexe"], ["enfant", "Enfant"]];

  function norm(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " "); }
  function near(a, b) {
    if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, e = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++e > 1) return false;
      if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
    }
    return e + (a.length - i) + (b.length - j) <= 1;
  }
  function match(q, text) {
    var words = norm(text).split(/\s+/);
    return norm(q).split(/\s+/).filter(Boolean).every(function (x) {
      return words.some(function (y) { return y.indexOf(x) === 0 || near(x, y.slice(0, x.length)) || near(x, y); });
    });
  }

  function blank() {
    return { pid: null, title: "", category_id: "", audience: "", age_group: "", kid_gender: "", plus_size: false, condition: "Neuf sans étiquette", description: "", barcode: "",
      price: "", stock: "", min: "1", colors: [], sizes: [], v: {}, lot3: "", lot12: "", unit: "piece", per: "", set: false, pieces: "", deps: [], max: "", occasions: [], imgs: [], imageBrand: "", imageModel: "" };
  }


  // Même détection que public.ht_language_guess en base de données.
  // Elle bloque le français/l'anglais avant toute écriture de publication.
  function guessDescriptionLanguage(text) {
    var tokens = String(text == null ? "" : text).toLowerCase().split(/[^a-zà-ÿœæ]+/);
    var htWords = ["yon","nan","pou","ak","ki","mwen","nou","yo","pa","te","ap","tou","avèk","gen","ye","anpil","tankou","kote","lè","konsa","epi","oswa","nenpòt","chak","bèl","fè","fèt","pi","plis","menm","sèlman","toujou","kounye","apre","avan","anba","anlè","pran","kapab","dwe","vle","konnen","wè","jwenn","itilize","bezwen","paske","pwodwi","atik","pri","kalite","gwo","piti","nouvo","koulè","nwa","blan","wouj","vèt","jòn","twal","isit","li","lan"];
    var frWords = ["le","les","un","une","des","du","et","est","sont","pour","avec","dans","sur","qui","que","cette","ces","aux","il","elle","ils","elles","pas","très","plus","comme","mais","son","ses","votre","vos","notre","nos","être","avoir","par","où","ainsi","idéal","idéale","convient","possède","possèdent","offre","pratique","qualité","manches","coupe","couleur","confortable","matière","disponible","disponibles"];
    var enWords = ["the","and","with","for","are","this","that","your","you","from","has","have","can","will","these","those","of","is","to"];
    var n = 0, ht = 0, fr = 0, en = 0;
    tokens.forEach(function (word) {
      if (!word) return;
      n++;
      if (htWords.indexOf(word) >= 0) ht++;
      if (frWords.indexOf(word) >= 0) fr++;
      if (enWords.indexOf(word) >= 0) en++;
    });
    if (n < 8) return "unknown";
    if (ht >= 3 && ht >= fr) return "ht";
    if (fr >= 4 && fr >= 2 * ht) return "fr";
    if (en >= 4 && en >= 2 * ht && en >= fr) return "en";
    return "unknown";
  }


  function createPublicationQueueModel(onChange, scheduleLater) {
    var jobs = [], sequence = 0;
    var emit = function () { if (typeof onChange === "function") onChange(jobs.slice()); };
    var defer = typeof scheduleLater === "function" ? scheduleLater : function (fn, delay) { return setTimeout(fn, delay); };
    var api = {
      add: function (title) {
        var job = { id: "vx-pub-" + (++sequence), title: String(title || "Produit").slice(0, 100), status: "running", progress: 4, phase: "Préparation de la publication", message: "", retryFn: null };
        jobs.push(job); emit(); return job;
      },
      update: function (job, progress, phase) {
        if (!job || job.status !== "running") return;
        job.progress = Math.max(job.progress || 0, Math.min(97, Math.max(4, Number(progress) || 4)));
        if (phase) job.phase = String(phase);
        emit();
      },
      setRetry: function (job, callback) { if (job) job.retryFn = typeof callback === "function" ? callback : null; },
      complete: function (job, message) {
        if (!job) return;
        job.status = "done"; job.progress = 100; job.phase = "Terminée";
        job.message = String(message || "La publication de « " + job.title + " » est terminée.");
        emit(); defer(function () { api.dismiss(job); }, 9000);
      },
      review: function (job, message) {
        if (!job) return;
        job.status = "review"; job.progress = 100; job.phase = "À vérifier";
        job.message = String(message || "Produit enregistré, en attente de vérification.");
        emit(); defer(function () { api.dismiss(job); }, 14000);
      },
      fail: function (job, message) {
        if (!job) return;
        job.status = "failed"; job.phase = "Publication interrompue";
        job.message = String(message || "La publication a été interrompue. Réessayez.");
        emit();
      },
      retry: function (job) {
        if (!job || job.status !== "failed" || typeof job.retryFn !== "function") return false;
        job.status = "running"; job.progress = 4; job.phase = "Nouvelle tentative"; job.message = "";
        emit();
        try {
          Promise.resolve(job.retryFn()).catch(function (err) {
            api.fail(job, err && err.message ? err.message : "La nouvelle tentative a échoué.");
          });
        } catch (err) {
          api.fail(job, err && err.message ? err.message : "La nouvelle tentative a échoué.");
        }
        return true;
      },
      dismiss: function (job) {
        var index = jobs.indexOf(job);
        if (index < 0) return;
        jobs.splice(index, 1); emit();
      },
      find: function (id) { return jobs.find(function (job) { return job.id === id; }) || null; },
      list: function () { return jobs.slice(); }
    };
    return api;
  }

  function createPublicationQueueUI() {
    var host = null, model = null;
    function escapeText(value) {
      return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; });
    }
    function ensureHost() {
      if (host && host.isConnected) return host;
      if (!document.body) return null;
      if (!document.getElementById("vx-publish-queue-style")) {
        var style = document.createElement("style");
        style.id = "vx-publish-queue-style";
        style.textContent = [
          "#vx-publish-queue{position:fixed;z-index:7000;right:12px;bottom:calc(86px + env(safe-area-inset-bottom,0px));width:min(352px,calc(100vw - 24px));max-height:38vh;overflow:auto;pointer-events:auto;color:#171717;font-family:inherit}",
          "#vx-publish-queue[hidden]{display:none!important}",
          ".vx-pq-shell{border:1px solid rgba(20,20,20,.12);border-radius:15px;background:#fffdf9;box-shadow:0 8px 30px rgba(0,0,0,.16);padding:10px}",
          ".vx-pq-heading{font-size:12px;font-weight:800;letter-spacing:.03em;color:#5a514a;margin:0 0 7px}",
          ".vx-pq-item{display:flex;align-items:center;gap:10px;padding:9px 2px;border-top:1px solid #eee9e2}",
          ".vx-pq-item:first-child{border-top:0}",
          ".vx-pq-copy{flex:1;min-width:0}",
          ".vx-pq-title{display:block;font-size:13px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
          ".vx-pq-status{display:block;margin-top:3px;font-size:11px;line-height:1.35;color:#716b65;overflow-wrap:anywhere}",
          ".vx-pq-meter{width:43px;flex:0 0 43px;display:flex;flex-direction:column;align-items:center;gap:3px}",
          ".vx-pq-percent{font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;color:#b45309;line-height:1}",
          ".vx-pq-wheel{width:23px;height:23px;border-radius:50%;border:3px solid #f4dfcf;border-top-color:#f36b08;animation:vx-pq-spin .75s linear infinite}",
          ".vx-pq-check,.vx-pq-alert{width:23px;height:23px;border-radius:50%;display:grid;place-items:center;font-size:14px;font-weight:900;background:#e9f7ed;color:#19713a}",
          ".vx-pq-alert{background:#fff1e8;color:#b45309}",
          ".vx-pq-track{height:3px;border-radius:99px;background:#eee8e1;margin-top:7px;overflow:hidden}",
          ".vx-pq-track>i{display:block;height:100%;background:#f36b08;border-radius:inherit;transition:width .22s ease}",
          ".vx-pq-actions{display:flex;gap:6px;margin-top:6px}",
          ".vx-pq-action{border:0;border-radius:7px;padding:5px 8px;background:#fff0e4;color:#9a4100;font:inherit;font-size:11px;font-weight:700}",
          ".vx-pq-action--quiet{background:transparent;color:#716b65}",
          "@keyframes vx-pq-spin{to{transform:rotate(360deg)}}",
          "@media(min-width:700px){#vx-publish-queue{right:20px;bottom:20px}}",
          "@media(prefers-reduced-motion:reduce){.vx-pq-wheel{animation:none}.vx-pq-track>i{transition:none}}"
        ].join("");
        document.head.appendChild(style);
      }
      host = document.createElement("aside");
      host.id = "vx-publish-queue";
      host.setAttribute("aria-label", "État des publications de produits");
      host.setAttribute("aria-live", "polite");
      host.hidden = true;
      host.addEventListener("click", function (event) {
        var retry = event.target.closest("[data-pq-retry]");
        if (retry && model) { model.retry(model.find(retry.getAttribute("data-pq-retry"))); return; }
        var dismiss = event.target.closest("[data-pq-dismiss]");
        if (dismiss && model) model.dismiss(model.find(dismiss.getAttribute("data-pq-dismiss")));
      });
      document.body.appendChild(host);
      return host;
    }
    function render(jobs) {
      var panel = ensureHost();
      if (!panel) return;
      if (!jobs.length) { panel.hidden = true; panel.innerHTML = ""; return; }
      panel.hidden = false;
      panel.innerHTML = '<div class="vx-pq-shell"><div class="vx-pq-heading">PUBLICATIONS</div>' +
        jobs.slice(-4).map(function (job) {
          var active = job.status === "running";
          var indicator = active ? '<span class="vx-pq-wheel" aria-hidden="true"></span>' :
            job.status === "done" ? '<span class="vx-pq-check" aria-hidden="true">✓</span>' :
            '<span class="vx-pq-alert" aria-hidden="true">!</span>';
          var controls = job.status === "failed" ?
            '<div class="vx-pq-actions"><button type="button" class="vx-pq-action" data-pq-retry="' + escapeText(job.id) + '">Réessayer</button><button type="button" class="vx-pq-action vx-pq-action--quiet" data-pq-dismiss="' + escapeText(job.id) + '">Fermer</button></div>' :
            job.status !== "running" ?
            '<div class="vx-pq-actions"><button type="button" class="vx-pq-action vx-pq-action--quiet" data-pq-dismiss="' + escapeText(job.id) + '">Fermer</button></div>' : "";
          var message = active ? "Publication en cours · " + (job.phase || "Préparation") : (job.message || job.phase || "");
          return '<div class="vx-pq-item"><div class="vx-pq-copy"><span class="vx-pq-title">' + escapeText(job.title) + '</span><span class="vx-pq-status">' + escapeText(message) + '</span>' +
            '<div class="vx-pq-track" aria-hidden="true"><i style="width:' + Math.max(0, Math.min(100, Number(job.progress) || 0)) + '%"></i></div>' + controls +
            '</div><div class="vx-pq-meter"><span class="vx-pq-percent">' + Math.round(Number(job.progress) || 0) + '%</span>' + indicator + '</div></div>';
        }).join("") + '</div>';
    }
    model = createPublicationQueueModel(render);
    return model;
  }

  var publicationQueue = window.VAlexPublishingQueue;
  if (!publicationQueue || typeof publicationQueue.add !== "function") {
    publicationQueue = createPublicationQueueUI();
    window.VAlexPublishingQueue = publicationQueue;
  }

  async function view(ctx) {
    var S = ctx.S, sb = ctx.sb;
    var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
    var partner = !!S.partnerContext;
    var canMedia = !partner || ctx.partnerPerms.has("media.manage");
    var key = "product2:" + ((S.user && S.user.id) || "") + ":" + ((S.shop && S.shop.id) || "");
    var resume = window.VAlexResume;
    var d = blank(), step = 1, uploading = false, saving = false, done = false;
    var classificationFile = null, classificationPath = null, uploadedSellerFiles = new Map(), imageSearchBusy = false;
    var saved = resume && resume.load(key);
    if (saved && saved.d) { Object.assign(d, saved.d); step = saved.step || 1; await ctx.hydrate(d.imgs.map(function (i) { return i.path; })); }

    var cats = [];
    S.rayons.forEach(function (r) { ctx.subsOf(r.id).forEach(function (c) { cats.push({ id: c.id, slug: c.slug, label: c.label, profile: c.measure_profile, root: r.slug, rootLabel: r.label }); }); });
    var palette = ctx.colors.map(function (c) { return [c[0], c[1]]; });
    MORE_COLORS.forEach(function (c) { if (!palette.some(function (x) { return x[0] === c[0]; })) palette.push(c); });
    var hex = function (n) { var f = palette.find(function (c) { return norm(c[0]) === norm(n); }); return f && f[1] !== "conic" ? f[1] : null; };
    var dot = function (n) { var h = hex(n); return h ? '<span class="p2-dot" style="background:' + h + '"></span>' : ""; };
    var cat = function () { return cats.find(function (c) { return c.id === d.category_id; }) || null; };
    var needsAudience = function () { var c = cat(); return !!c && (c.root === "mode" || c.root === "chaussures"); };
    var forcedAudience = function () { var c = cat(); if (!c) return ""; if (ctx.female.has(c.slug)) return "femme"; if (ctx.male.has(c.slug)) return "homme"; return c.root === "bebe" ? "enfant" : ""; };

    function normalizeSearchTag(value) {
      return String(value == null ? "" : value).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/#/g, "").replace(/[^a-z0-9 -]/g, " ")
        .replace(/\s+/g, " ").trim().slice(0, 48);
    }
    function imageForAI(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onerror = function () { reject(reader.error || new Error("Lecture de la photo impossible.")); };
        reader.onload = function () {
          var image = new Image();
          image.onerror = function () { reject(new Error("La photo ne peut pas être analysée.")); };
          image.onload = function () {
            try {
              var width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
              var scale = Math.min(1, 900 / Math.max(width, height));
              var canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.round(width * scale));
              canvas.height = Math.max(1, Math.round(height * scale));
              canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL("image/jpeg", 0.78));
            } catch (err) { reject(err); }
          };
          image.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
      });
    }
    function imageForComposite(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onerror = function () { reject(reader.error || new Error("Lecture de la photo impossible.")); };
        reader.onload = function () {
          var image = new Image();
          image.onerror = function () { reject(new Error("La photo réelle ne peut pas être préparée.")); };
          image.onload = function () {
            try {
              function encode(maxDimension, quality) {
                var width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
                var scale = Math.min(1, maxDimension / Math.max(width, height));
                var canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(width * scale));
                canvas.height = Math.max(1, Math.round(height * scale));
                var context = canvas.getContext("2d", { alpha: false });
                if (!context) throw new Error("Préparation de la photo impossible.");
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                return canvas.toDataURL("image/jpeg", quality);
              }
              var result = encode(680, 0.62);
              if (result.length > 820000) result = encode(520, 0.5);
              if (result.length > 900000) throw new Error("La photo réelle est encore trop volumineuse. Choisissez une image plus légère.");
              resolve(result);
            } catch (err) { reject(err); }
          };
          image.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
      });
    }

    async function buildSearchTags(task) {
      var selected = cat() || {}, parent = selected.parent_id ? (S.subs[selected.parent_id] || {}) : {}, generated = [];
      if (classificationFile && d.imgs.length && classificationPath === d.imgs[0].path) {
        try {
          var image = await imageForAI(classificationFile);
          var result = await ctx.callAI("classify_product", {
            title: d.title.trim(), details: d.description.trim(), image: image, language: "fr",
            selected_category_id: d.category_id, selected_category_label: selected.label || "",
            selected_category_parent_label: parent.label || ""
          });
          if (result && result.error) throw new Error(String(result.error));
          if (result && Array.isArray(result.search_tags)) generated = result.search_tags;
        } catch (err) {
          console.warn("[VAlex] génération des mots-clés IA", err);
          if (!task) ctx.toast("L’IA n’a pas pu proposer les mots-clés. Le nom et la catégorie seront indexés.");
        }
      }
      var titleWords = d.title.split(/[^a-z0-9à-ÿ]+/i).filter(function (word) { return word.length >= 3; });
      var seeds = [d.title, selected.label || "", parent.label || ""].concat(titleWords);
      var tags = [], seen = new Set();
      generated.concat(seeds).forEach(function (value) {
        var tag = normalizeSearchTag(value);
        if (tag.length < 2 || seen.has(tag) || ["produit", "article", "objet", "nouveau", "new"].indexOf(tag) >= 0) return;
        seen.add(tag); tags.push(tag);
      });
      return tags.slice(0, 20);
    }

    ctx.set('<div id="p2" class="p2">' +
      '<style>.p2{max-width:640px;margin:0 auto}.p2 [hidden]{display:none!important}.p2 h1{font-size:20px;margin:0 0 6px}.p2 h2{font-size:15px;margin:20px 0 8px}' +
      '.p2 label{display:block;font-weight:600;font-size:14px;margin:14px 0 5px}.p2 input:not([type=checkbox]):not([type=file]),.p2 select,.p2 textarea{width:100%;font:inherit;font-size:16px;padding:12px;border:1px solid var(--line);border-radius:12px;background:#fff;color:var(--ink)}' +
      '.p2 textarea{min-height:90px}.p2-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}.p2-row>*{min-width:0}.p2 .hint{font-weight:400;color:var(--ink-3);font-size:13px}' +
      '.p2-photos{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.p2-ph{position:relative;aspect-ratio:1;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;padding:0}.p2-ph img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.p2-ph b{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.65);color:#fff;font-size:11px;text-align:center}.p2-ph .x{position:absolute;top:3px;right:3px;width:26px;height:26px;border-radius:50%;border:0;background:#fff}.p2-ph.sel{border:3px solid #ff6a00}' +
      '.p2-add{display:flex;align-items:center;justify-content:center;border:2px dashed #ffc79e;color:#ff6a00;font-size:28px}.p2-sug{border:1px solid var(--line);border-radius:12px;background:#fff;margin-top:4px;max-height:232px;overflow:auto}' +
      '.p2-sug button{display:block;width:100%;text-align:left;padding:11px 12px;border:0;border-bottom:1px solid var(--line);background:none;font:inherit;color:var(--ink)}.p2-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}' +
      '.p2-chip{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:99px;padding:7px 12px;font:inherit;font-size:14px}.p2-chip.on{background:#111;border-color:#111;color:#fff}' +
      '.p2-ph--illustration{border-color:#b48a4a}.p2-ph .p2-photo-kind{position:absolute;left:0;right:0;bottom:0;background:rgba(122,90,39,.92);color:#fff;font-size:10px;line-height:1.25;text-align:center;padding:4px 2px;font-weight:700}' +
      '.p2-image-finder{margin:14px 0;padding:13px;border:1px solid var(--line);border-radius:14px;background:var(--card)}.p2-image-finder h2{margin:0 0 5px}.p2-image-finder .p2-image-note{font-size:12px;line-height:1.45;color:var(--ink-3);margin:6px 0 10px}' +
      '.p2-image-results{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}.p2-image-card{min-width:0;border:1px solid var(--line);border-radius:10px;padding:7px;background:#fff;display:flex;flex-direction:column;gap:5px}.p2-image-card img{width:100%;aspect-ratio:1.2;object-fit:contain;background:#f7f4ee;border-radius:7px}.p2-image-card strong{font-size:12px;line-height:1.3;overflow-wrap:anywhere}.p2-image-card small{font-size:10px;line-height:1.35;color:var(--ink-3);overflow-wrap:anywhere}.p2-image-card button{border:1px solid var(--line);border-radius:8px;background:#faf7f1;padding:8px 6px;font:inherit;font-size:11px;color:var(--ink);font-weight:700}.p2-image-card button:disabled{opacity:.55}.p2-image-card a{font-size:11px;color:var(--ink-2);overflow-wrap:anywhere}.p2-image-confirm{grid-column:1/-1;background:#faf7f1;border-radius:8px;padding:9px;margin-top:5px}.p2-image-confirm .check{font-size:11px;line-height:1.4}.p2-image-status{font-size:12px;line-height:1.4;margin-top:7px;color:var(--ink-2)}' +
      '.p2-dot{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:6px;border:1px solid #0002}.p2-card,.p2 details{border:1px solid var(--line);border-radius:12px;padding:12px;margin-top:10px;background:#fff}.p2 summary{font-weight:600;cursor:pointer}' +
      '.p2 #p2-price:disabled{background:#ececec;color:#9a9a9a;-webkit-text-fill-color:#9a9a9a}.p2 .p2-off{color:var(--ink-3)}.p2 .bad{border-color:#c62828!important}.p2-err{color:#c62828;font-weight:600;margin:14px 0 0}.p2-actions{display:flex;gap:8px;margin:18px 0 8px;align-items:stretch}.p2-actions .btn{flex:.9;min-width:0;justify-content:center;padding:12px 8px;white-space:normal;line-height:1.2}.p2-actions #p2-draft{flex:1}.p2-actions #p2-next{flex:1.55;min-height:54px;font-weight:700}.p2-ai-needed{border-color:#c62828!important;background:#fff5f5!important;color:#b42318!important;box-shadow:0 0 0 2px #c6282822}.p2 .check{display:flex;gap:8px;align-items:center;font-weight:400}</style>' +
      '<h1>Nouveau produit · <span id="p2-n"></span></h1><a href="#/produits" class="hint">Retour aux produits</a>' +
      '<section id="p2-s1">' +
        (canMedia ? '<h2>Photos <span class="hint">8 maximum, la première est la couverture</span></h2><p class="hint">Conseil visibilité : ajoutez idéalement 4 à 6 photos nettes et réelles. La première photo réelle sera affichée dans le catalogue.</p><div class="p2-photos" id="p2-photos"></div><input type="file" id="p2-file" accept="image/*" multiple hidden>' +
          '<div class="p2-image-finder" id="p2-image-finder"><h2>Rechercher des images complémentaires</h2><p class="p2-image-note">Recherche par nom, marque et modèle dans Pixabay, Openverse et Google Images. Google et Openverse servent de références à consulter ; une illustration Pixabay ne sera ajoutée qu’en composition avec votre photo réelle.</p>' +
          '<div class="p2-row"><div><label for="p2-image-brand">Marque (facultatif)</label><input id="p2-image-brand" maxlength="80" placeholder="Ex. Samsung"></div><div><label for="p2-image-model">Modèle (facultatif)</label><input id="p2-image-model" maxlength="100" placeholder="Ex. Galaxy A55"></div></div>' +
          '<button type="button" class="p2-chip" id="p2-image-search">Rechercher des images</button><p id="p2-image-status" class="p2-image-status" role="status" aria-live="polite"></p><div id="p2-image-results"></div></div>' : '') +
        '<label for="p2-title">Nom du produit</label><input id="p2-title" data-k="title" maxlength="100"><p class="hint">Soyez précis : type de produit, marque si elle est authentique, couleur ou modèle. Évitez les promotions et les mots-clés répétés.</p>' +
        '<label for="p2-cat">Catégorie</label><input id="p2-cat" placeholder="Écrivez : mont, soulye, rob…" autocomplete="off"><div id="p2-catSug" class="p2-sug" hidden></div>' +
        '<div id="p2-aud"><label>Pour qui ?</label><div class="p2-chips" id="p2-audChips"></div><div id="p2-kid"><div class="p2-row"><div><label for="p2-age">Âge</label><select id="p2-age" data-k="age_group"><option value="">Choisir</option>' + ctx.ages.map(function (a) { return '<option value="' + a[0] + '">' + a[1] + '</option>'; }).join("") + '</select></div>' +
          '<div><label for="p2-kg">Fille ou garçon</label><select id="p2-kg" data-k="kid_gender"><option value="">Choisir</option><option value="mixte">Les deux</option><option value="fille">Fille</option><option value="garcon">Garçon</option></select></div></div></div>' +
          '<label class="check"><input type="checkbox" data-k="plus_size"> Grande taille</label></div>' +
        '<label for="p2-cond">État</label><select id="p2-cond" data-k="condition">' + CONDITIONS.map(function (c) { return "<option>" + c + "</option>"; }).join("") + '</select>' +
        '<label for="p2-desc">Description en créole haïtien</label><textarea id="p2-desc" data-k="description" maxlength="2000"></textarea>' +
        '<button type="button" class="p2-chip" id="p2-ai">✦ Rédiger en kreyòl avec l’IA</button>' +
      '</section><section id="p2-s2">' +
        '<label for="p2-price">Prix d’une pièce (GDS)</label><input id="p2-price" data-k="price" type="number" inputmode="decimal" min="0">' +
        '<p class="hint" id="p2-priceHint" hidden>Ce prix n’est plus utilisé : mettez le prix sur chaque variante, plus bas.</p>' +
        '<div class="p2-row"><div id="p2-stockBox"><label for="p2-stock">Stock</label><input id="p2-stock" data-k="stock" type="number" inputmode="numeric" min="0"></div><div><label for="p2-min">Minimum par commande</label><input id="p2-min" data-k="min" type="number" inputmode="numeric" min="1"></div></div><p class="hint" id="p2-minHint"></p>' +
        '<label for="p2-col">Couleurs <span class="hint">facultatif</span></label><input id="p2-col" placeholder="Chercher une couleur" autocomplete="off"><div id="p2-colSug" class="p2-sug" hidden></div><div class="p2-chips" id="p2-colChips"></div>' +
        '<label for="p2-siz">Tailles ou modèles <span class="hint">facultatif</span></label><input id="p2-siz" placeholder="Chercher ou ajouter" autocomplete="off"><div id="p2-sizSug" class="p2-sug" hidden></div><div class="p2-chips" id="p2-sizChips"></div>' +
        '<div id="p2-colorPhotos"></div><div id="p2-vars"></div>' +
        '<details id="p2-lots"><summary>Prix par lot (3 ou 12 pièces)</summary><div class="p2-row"><div><label for="p2-l3">Prix pour 3</label><input id="p2-l3" data-k="lot3" type="number" min="0" inputmode="numeric"></div><div><label for="p2-l12">Prix pour 12</label><input id="p2-l12" data-k="lot12" type="number" min="0" inputmode="numeric"></div></div></details>' +
        '<details><summary>Plus d’options</summary><div class="p2-row"><div><label for="p2-unit">Vendu</label><select id="p2-unit" data-k="unit">' + UNITS.map(function (u) { return '<option value="' + u[0] + '">' + u[1] + '</option>'; }).join("") + '</select></div><div id="p2-perBox"><label for="p2-per">Unités dedans</label><input id="p2-per" data-k="per" type="number" min="2" inputmode="numeric"></div></div>' +
          '<label class="check"><input type="checkbox" data-k="set"> C’est un ensemble de plusieurs pièces</label><input id="p2-pieces" data-k="pieces" placeholder="Pièces incluses : chemise, pantalon">' +
          '<label>Départements où vous vendez</label><div class="p2-chips" id="p2-deps"></div>' +
          '<label for="p2-max">Maximum par client et par jour</label><input id="p2-max" data-k="max" type="number" min="1" inputmode="numeric" placeholder="Pas de limite">' +
          '<label>Occasions</label><div class="p2-chips" id="p2-occ"></div>' +
          '<label for="p2-bar">Code-barres</label><input id="p2-bar" data-k="barcode" inputmode="numeric"><button type="button" class="p2-chip" id="p2-scan">Scanner</button></details>' +
      '</section>' +
      '<p class="p2-err" id="p2-err" role="alert" hidden></p>' +
      '<div class="p2-actions"><button type="button" class="btn" id="p2-back">Retour</button><button type="button" class="btn" id="p2-draft">Brouillon</button><button type="button" class="btn btn--pri" id="p2-next"></button></div></div>');

    var root = document.getElementById("p2");
    var $ = function (s) { return root.querySelector(s); };
    var persistLocal = function () { if (resume && !done && root.isConnected) resume.save(key, { d: d, step: step }); };

    function combos() {
      if (!d.colors.length && !d.sizes.length) return [];
      var colors = d.colors.length ? d.colors : [""], sizes = d.sizes.length ? d.sizes : [""], out = [];
      colors.forEach(function (c) { sizes.forEach(function (s) { out.push({ k: c + "|" + s, color: c, size: s }); }); });
      return out;
    }
    function vd(k) { return d.v[k] || (d.v[k] = { stock: "", price: "", lot3: "", lot12: "" }); }
    function total() { var c = combos(); return c.length ? c.reduce(function (a, x) { return a + (+vd(x.k).stock || 0); }, 0) : +d.stock || 0; }
    function autoPhoto() { var first = d.imgs.find(function (im) { return im && im.sourceKind !== "pixabay_illustration"; }); if (first && d.colors[0] && !first.color && !d.imgs.some(function (i) { return i.color === d.colors[0]; })) first.color = d.colors[0]; }
    function chips(id, list, selected, attr) {
      $(id).innerHTML = list.map(function (x) { var on = selected.indexOf(x[0]) >= 0; return '<button type="button" class="p2-chip' + (on ? " on" : "") + '" aria-pressed="' + on + '" data-' + attr + '="' + esc(x[0]) + '">' + esc(x[1]) + "</button>"; }).join("");
    }
    function hasSellerPhoto() {
      return d.imgs.some(function (im) { return im && im.sourceKind !== "pixabay_illustration"; });
    }
    function photos() {
      if (!canMedia) return;
      $("#p2-photos").innerHTML = d.imgs.map(function (im, i) {
        var illustration = im && im.sourceKind === "pixabay_illustration";
        var label = illustration ? '<small class="p2-photo-kind">ILLUSTRATION</small>' : (i === 0 ? "<b>Couverture réelle</b>" : "");
        return '<div class="p2-ph' + (illustration ? " p2-ph--illustration" : "") + '"><img src="' + esc(ctx.img(im.path)) + '" alt="' + (illustration ? "Composition d’illustration" : "Photo réelle du produit") + '">' + label + '<button type="button" class="x" data-rm="' + i + '" aria-label="Retirer">×</button></div>';
      }).join("") +
        (d.imgs.length < 8 ? '<button type="button" class="p2-ph p2-add" id="p2-add" aria-label="Ajouter des photos"' + (uploading ? " disabled" : "") + ">+</button>" : "");
    }
    function field(k, f, label, ph) { return "<div><label>" + label + '</label><input type="number" min="0" inputmode="numeric" data-v="' + esc(k) + '" data-f="' + f + '" value="' + esc(vd(k)[f]) + '" placeholder="' + esc(ph || "") + '"></div>'; }
    function variants() {
      var list = combos();
      /* Le prix déjà tapé en haut est repris sur chaque variante : le vendeur ne le retape pas. */
      if (+d.price > 0) list.forEach(function (x) { if (vd(x.k).price === "") vd(x.k).price = d.price; });
      $("#p2-price").disabled = !!list.length;
      $("#p2-priceHint").hidden = !list.length;
      root.querySelector('label[for="p2-price"]').classList.toggle("p2-off", !!list.length);
      var realPhotos = d.imgs.filter(function (im) { return im && im.sourceKind !== "pixabay_illustration"; });
      $("#p2-colorPhotos").innerHTML = d.colors.length && realPhotos.length ? '<h2>Photos par couleur <span class="hint">touchez les photos réelles déjà ajoutées</span></h2>' + d.colors.map(function (c) {
        return '<div class="p2-card"><b>' + dot(c) + esc(c) + '</b><div class="p2-photos">' + realPhotos.map(function (im, i) { return '<button type="button" class="p2-ph' + (im.color === c ? " sel" : "") + '" aria-pressed="' + (im.color === c) + '" data-color="' + esc(c) + '" data-i="' + d.imgs.indexOf(im) + '"><img src="' + esc(ctx.img(im.path)) + '" alt="Photo réelle"></button>'; }).join("") + "</div></div>";
      }).join("") : "";
      $("#p2-vars").innerHTML = list.length ? "<h2>Prix et stock par variante</h2>" + list.map(function (x) {
        return '<div class="p2-card"><b>' + dot(x.color) + esc([x.color, x.size].filter(Boolean).join(" · ")) + '</b><div class="p2-row">' + field(x.k, "price", "Prix (GDS)") + field(x.k, "stock", "Stock") + '</div><details><summary>Prix par lot</summary><div class="p2-row">' + field(x.k, "lot3", "Prix pour 3") + field(x.k, "lot12", "Prix pour 12") + '</div></details></div>';
      }).join("") : "";
      $("#p2-stockBox").hidden = !!list.length; $("#p2-lots").hidden = !!list.length;
    }
    /* Prix affiché : le prix unique, ou le plus élevé des variantes. */
    function shownPrice() { var c = combos(); return c.length ? Math.max.apply(null, c.map(function (x) { return +vd(x.k).price || 0; })) : +d.price || 0; }
    function light() {
      $("#p2-aud").hidden = !needsAudience() && d.audience !== "enfant";
      $("#p2-kid").hidden = d.audience !== "enfant";
      $("#p2-perBox").hidden = d.unit === "piece" || d.unit === "paire";
      $("#p2-pieces").hidden = !d.set;
      var m = +d.min || 1, c = combos().length;
      $("#p2-minHint").textContent = (m > 1 ? "Sur la fiche : « Minimum " + m + " pièces ». " : "") + (c ? "Stock total : " + total() + "." + (m > 1 ? " L’acheteur peut mélanger les couleurs et les tailles." : "") : "");
    }
    function render() {
      $("#p2-s1").hidden = step !== 1; $("#p2-s2").hidden = step !== 2; $("#p2-back").hidden = step === 1; $("#p2-err").hidden = true;
      $("#p2-n").textContent = step + "/2";
      $("#p2-next").textContent = step === 1 ? "Continuer" : partner ? "Enregistrer" : "Publier";
      $("#p2-draft").hidden = partner && step === 2;
      photos();
      root.querySelectorAll("[data-k]").forEach(function (e) { var v = d[e.dataset.k]; if (e.type === "checkbox") e.checked = !!v; else e.value = v == null ? "" : v; });
      $("#p2-cat").value = cat() ? cat().label : ""; $("#p2-catSug").hidden = true;
      if ($("#p2-image-brand")) $("#p2-image-brand").value = d.imageBrand || "";
      if ($("#p2-image-model")) $("#p2-image-model").value = d.imageModel || "";
      chips("#p2-audChips", AUDIENCES, [d.audience], "aud");
      chips("#p2-deps", [["ALL", "Tous"]].concat(DEPS.map(function (x) { return [x, x]; })), d.deps.length ? d.deps : ["ALL"], "dep");
      chips("#p2-occ", ctx.occasions.map(function (o) { return [o[0], o[1]]; }), d.occasions, "occ");
      [["#p2-colChips", "colors"], ["#p2-sizChips", "sizes"]].forEach(function (p) { $(p[0]).innerHTML = d[p[1]].map(function (x) { return '<button type="button" class="p2-chip on" data-un="' + p[1] + '" data-val="' + esc(x) + '">' + (p[1] === "colors" ? dot(x) : "") + esc(x) + " ×</button>"; }).join(""); });
      variants(); light(); persistLocal();
    }
    function sizeList() { var c = cat(), own = c ? ctx.profileSizes(c.profile) : ctx.sizes; return c && c.root === "tech" ? ["32 Go", "64 Go", "128 Go", "256 Go", "Taille unique"] : own; }
    function suggest(input, box, k, list) {
      var q = input.value.trim();
      var r = list.filter(function (x) { return d[k].indexOf(x) < 0 && (!q || match(q, x) || norm(x).indexOf(norm(q)) === 0); });
      var exact = list.concat(d[k]).some(function (x) { return norm(x) === norm(q); });
      box.innerHTML = r.map(function (x) { return '<button type="button" data-pick="' + k + '" data-val="' + esc(x) + '">' + (k === "colors" ? dot(x) : "") + esc(x) + "</button>"; }).join("") +
        (q && !exact ? '<button type="button" data-pick="' + k + '" data-val="' + esc(q.slice(0, 40)) + '">+ Ajouter « ' + esc(q.slice(0, 40)) + " »</button>" : "");
      box.hidden = !box.innerHTML;
    }
    $("#p2-col").onfocus = $("#p2-col").oninput = function () { suggest($("#p2-col"), $("#p2-colSug"), "colors", palette.map(function (c) { return c[0]; })); };
    $("#p2-siz").onfocus = $("#p2-siz").oninput = function () { suggest($("#p2-siz"), $("#p2-sizSug"), "sizes", sizeList()); };
    $("#p2-cat").oninput = function () {
      var q = $("#p2-cat").value, box = $("#p2-catSug"); d.category_id = "";
      var r = cats.filter(function (c) { return match(q, c.label + " " + c.rootLabel + " " + (WORDS[c.slug] || "")); }).slice(0, 8);
      if (!r.length) r = cats.filter(function (c) { return c.slug === "autre-divers"; });
      box.innerHTML = r.map(function (c) { return '<button type="button" data-cat="' + esc(c.id) + '">' + esc(c.label) + ' <span class="hint">' + esc(c.rootLabel) + "</span></button>"; }).join("");
      box.hidden = !q; persistLocal();
    };
    function chooseCategory(id) {
      d.category_id = id;
      d.audience = forcedAudience() || (needsAudience() ? d.audience : "");
      if (d.audience !== "enfant") { d.age_group = ""; d.kid_gender = ""; }
      if (!needsAudience() && d.audience !== "enfant") d.plus_size = false;
      render();
    }

    root.addEventListener("input", function (e) {
      var x = e.target; x.classList.remove("bad"); $("#p2-ai").classList.remove("p2-ai-needed");
      if (x.dataset.k) d[x.dataset.k] = x.type === "checkbox" ? x.checked : x.value;
      else if (x.dataset.v) vd(x.dataset.v)[x.dataset.f] = x.value;
      else if (x.id === "p2-image-brand") d.imageBrand = x.value;
      else if (x.id === "p2-image-model") d.imageModel = x.value;
      else return;
      light(); persistLocal();
    });
    /* Un prix saisi sur une variante complète les autres tailles de la même couleur encore vides. */
    root.addEventListener("change", function (e) {
      var x = e.target;
      if (!x.dataset.v || x.dataset.f !== "price" || !(+x.value > 0)) return;
      var color = x.dataset.v.split("|")[0];
      if (!color) return;
      combos().forEach(function (o) {
        if (o.color !== color || vd(o.k).price !== "") return;
        vd(o.k).price = x.value;
        var el = root.querySelector(vsel(o.k, "price")); if (el) el.value = x.value;
      });
      persistLocal();
    });
    function flip(a, x) { return a.indexOf(x) >= 0 ? a.filter(function (y) { return y !== x; }) : a.concat([x]); }
    root.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!e.target.closest(".p2-sug,#p2-cat,#p2-col,#p2-siz")) root.querySelectorAll(".p2-sug").forEach(function (s) { s.hidden = true; });
      if (!b) return;
      var a = b.dataset;
      if (b.id === "p2-add") $("#p2-file").click();
      else if (a.rm !== undefined) {
        var gone = d.imgs.splice(+a.rm, 1)[0];
        if (gone) {
          ctx.release([gone.path], "photo retiree");
          uploadedSellerFiles.delete(gone.path);
          if (classificationPath === gone.path) {
            var nextOriginal = d.imgs.find(function (im) { return im && im.sourceKind !== "pixabay_illustration" && uploadedSellerFiles.has(im.path); });
            classificationFile = nextOriginal ? uploadedSellerFiles.get(nextOriginal.path) : null;
            classificationPath = nextOriginal ? nextOriginal.path : null;
          }
        }
        render();
      }
      else if (a.cat) chooseCategory(a.cat);
      else if (a.pick) { if (d[a.pick].indexOf(a.val) < 0) d[a.pick].push(a.val); $("#p2-col").value = ""; $("#p2-siz").value = ""; root.querySelectorAll(".p2-sug").forEach(function (s) { s.hidden = true; }); autoPhoto(); render(); }
      else if (a.un) { d[a.un] = d[a.un].filter(function (x) { return x !== a.val; }); if (a.un === "colors") d.imgs.forEach(function (i) { if (i.color === a.val) i.color = ""; }); render(); }
      else if (a.color) { var im = d.imgs[+a.i]; im.color = im.color === a.color ? "" : a.color; render(); }
      else if (a.aud) { var forced = forcedAudience(); d.audience = forced || a.aud; if (d.audience !== "enfant") { d.age_group = ""; d.kid_gender = ""; } render(); if (forced && forced !== a.aud) ctx.toast("Cette catégorie impose ce public."); }
      else if (a.dep) { d.deps = a.dep === "ALL" ? [] : flip(d.deps, a.dep); if (d.deps.length === DEPS.length) d.deps = []; render(); }
      else if (a.occ) { d.occasions = flip(d.occasions, a.occ); render(); }
    });

    if (canMedia) $("#p2-file").onchange = async function (e) {
      var files = Array.from(e.target.files || []); e.target.value = "";
      if (!files.length || uploading) return;
      if (files.length > 8 - d.imgs.length) ctx.toast("8 photos maximum : les suivantes sont ignorées.");
      uploading = true; photos();
      try {
        var list = files.slice(0, 8 - d.imgs.length);
        for (var i = 0; i < list.length; i++) {
          ctx.toast("Envoi de la photo " + (i + 1) + " sur " + list.length + "…");
          try {
            var uploadedPath = await ctx.upload("product-images", list[i], 1100, 0.78, { productId: d.pid });
            uploadedSellerFiles.set(uploadedPath, list[i]);
            if (!classificationFile) { classificationFile = list[i]; classificationPath = uploadedPath; }
            d.imgs.push({ path: uploadedPath, color: "", sourceKind: "seller_photo" }); autoPhoto(); photos(); persistLocal();
          } catch (err) { ctx.fail(err, "Photo " + (i + 1)); }
        }
      } finally { uploading = false; if (root.isConnected) render(); }
    };
    function imageResultUrl(value, provider) {
      try {
        var url = new URL(String(value || ""));
        if (url.protocol !== "https:") return "";
        var host = url.hostname.toLowerCase();
        if (provider === "pixabay" && (host === "pixabay.com" || host.endsWith(".pixabay.com"))) return url.href;
        if (provider === "openverse" && host === "api.openverse.org") return url.href;
        if (provider === "google_images" && (host === "gstatic.com" || host.endsWith(".gstatic.com") || host === "googleusercontent.com" || host.endsWith(".googleusercontent.com"))) return url.href;
        return "";
      } catch (_) { return ""; }
    }
    function safeImageSourcePage(value) {
      try { var url = new URL(String(value || "")); return url.protocol === "https:" ? url.href : ""; }
      catch (_) { return ""; }
    }
    async function invokeImageDiscovery(body) {
      var result = await sb.functions.invoke("valex-image-discovery", { body: body });
      if (result.error) {
        var message = result.error.message || "La recherche d’images est indisponible.";
        try {
          var response = result.error.context;
          if (response && typeof response.json === "function") {
            var payload = await response.json();
            if (payload && payload.error) message = payload.error;
          }
        } catch (_) {}
        throw new Error(message);
      }
      if (result.data && result.data.error) throw new Error(result.data.error);
      return result.data || {};
    }
    function renderImageSearchResults(data) {
      var host = $("#p2-image-results"), status = $("#p2-image-status");
      if (!host || !status) return;
      host.textContent = "";
      var providers = data.providers || {};
      status.textContent = "Résultats : " + Number(data.result_count || 0) +
        " · Pixabay : " + String(providers.pixabay || "non utilisé") +
        " · Openverse : " + String(providers.openverse || "non utilisé") +
        " · Google Images : " + String(providers.google_images || "non utilisé") +
        (data.cache_hit ? " · cache" : "");
      if (!Array.isArray(data.images) || !data.images.length) {
        var empty = document.createElement("p");
        empty.className = "p2-image-note";
        empty.textContent = "Aucune image trouvée. Essayez un nom plus précis ou ajoutez la marque et le modèle.";
        host.appendChild(empty);
        return;
      }
      var note = document.createElement("p");
      note.className = "p2-image-note";
      note.textContent = String(data.rights_notice || "Vérifiez la source et les droits avant tout usage commercial.");
      host.appendChild(note);
      var grid = document.createElement("div");
      grid.className = "p2-image-results";
      data.images.slice(0, 18).forEach(function (item) {
        var card = document.createElement("article");
        card.className = "p2-image-card";
        var src = imageResultUrl(item.preview_url || item.thumbnail_url, item.provider);
        if (src) {
          var image = document.createElement("img");
          image.src = src;
          image.alt = String(item.title || "Image candidate").slice(0, 120);
          image.loading = "lazy";
          image.referrerPolicy = "no-referrer";
          card.appendChild(image);
        }
        var title = document.createElement("strong");
        title.textContent = String(item.title || "Image sans titre").slice(0, 160);
        var provider = document.createElement("small");
        var providerName = item.provider === "pixabay" ? "Pixabay · illustration" :
          item.provider === "openverse" ? "Openverse · licence à vérifier" :
          item.provider === "google_images" ? "Google Images · référence uniquement" : String(item.provider || "Source externe");
        provider.textContent = providerName + " · " + String(item.creator || "Auteur non indiqué") +
          " · " + String(item.license || "Licence inconnue");
        card.append(title, provider);
        var sourceUrl = safeImageSourcePage(item.page_url);
        if (sourceUrl) {
          var sourceLink = document.createElement("a");
          sourceLink.href = sourceUrl;
          sourceLink.target = "_blank";
          sourceLink.rel = "noopener noreferrer";
          sourceLink.textContent = "Ouvrir la source";
          card.appendChild(sourceLink);
        }
        if (item.provider === "pixabay" && item.can_prepare_illustration === true && Number.isSafeInteger(Number(item.image_id))) {
          var prepare = document.createElement("button");
          prepare.type = "button";
          prepare.textContent = "Composer avec ma photo réelle";
          prepare.addEventListener("click", function () { showPixabayImportConfirmation(item, card); });
          card.appendChild(prepare);
        }
        grid.appendChild(card);
      });
      host.appendChild(grid);
    }
    async function searchProductImages() {
      if (imageSearchBusy) return;
      var productName = String(d.title || "").trim();
      if (productName.length < 2) {
        $("#p2-image-status").textContent = "Indiquez d’abord le nom du produit.";
        $("#p2-title").focus();
        return;
      }
      imageSearchBusy = true;
      var button = $("#p2-image-search");
      if (button) { button.disabled = true; button.textContent = "Recherche en cours…"; }
      $("#p2-image-results").textContent = "";
      $("#p2-image-status").textContent = "Recherche dans Pixabay, Openverse et Google Images…";
      try {
        var data = await invokeImageDiscovery({
          action: "search_text",
          product_name: productName,
          brand: String(d.imageBrand || "").trim(),
          model: String(d.imageModel || "").trim(),
          category: String((cat() || {}).label || "")
        });
        renderImageSearchResults(data);
      } catch (err) {
        $("#p2-image-status").textContent = err && err.message ? err.message : "La recherche a échoué. Réessayez.";
      } finally {
        imageSearchBusy = false;
        if (button) { button.disabled = false; button.textContent = "Rechercher des images"; }
      }
    }
    function showPixabayImportConfirmation(item, card) {
      var old = card.querySelector(".p2-image-confirm");
      if (old) old.remove();
      var panel = document.createElement("div");
      panel.className = "p2-image-confirm";
      var warning = document.createElement("p");
      warning.className = "p2-image-note";
      warning.textContent = "VAlex va créer une composition avec une vraie photo que vous avez fournie et cette image Pixabay. L’illustration sera clairement séparée et créditée ; elle ne sera jamais la couverture.";
      var label = document.createElement("label");
      label.className = "check";
      var checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      var labelText = document.createElement("span");
      labelText.textContent = "J’ai vérifié l’image : elle ne montre pas de logo, de marque ni de personne identifiable. Je confirme qu’elle ne représente pas nécessairement le modèle exact vendu.";
      label.append(checkbox, labelText);
      var confirm = document.createElement("button");
      confirm.type = "button";
      confirm.disabled = true;
      confirm.textContent = "Confirmer et ajouter l’illustration";
      checkbox.addEventListener("change", function () { confirm.disabled = !checkbox.checked; });
      confirm.addEventListener("click", function () {
        if (!checkbox.checked) return;
        preparePixabayIllustration(item, confirm, panel);
      });
      panel.append(warning, label, confirm);
      card.appendChild(panel);
    }
    async function preparePixabayIllustration(item, button, feedback) {
      if (uploading || saving) {
        if (feedback) feedback.appendChild(document.createTextNode("Terminez d’abord l’opération en cours."));
        return;
      }
      if (d.imgs.length >= 8) {
        if (feedback) feedback.appendChild(document.createTextNode("La fiche contient déjà huit images."));
        return;
      }
      if (!hasSellerPhoto() || !classificationFile || !classificationPath || !d.imgs.some(function (im) { return im.path === classificationPath && im.sourceKind !== "pixabay_illustration"; })) {
        if (feedback) {
          var needPhoto = document.createElement("p");
          needPhoto.className = "p2-image-note";
          needPhoto.textContent = "Ajoutez ou rechargez d’abord une vraie photo du produit dans cette session. Elle sera intégrée à la composition.";
          feedback.appendChild(needPhoto);
        }
        return;
      }
      var priorText = button.textContent;
      button.disabled = true;
      button.textContent = "Préparation de la composition…";
      uploading = true;
      try {
        var sellerImage = await imageForComposite(classificationFile);
        var prepared = await invokeImageDiscovery({
          action: "prepare_pixabay_illustration",
          image_id: Number(item.image_id),
          product_name: d.title.trim(),
          seller_image: sellerImage,
          seller_confirmed: true
        });
        if (!prepared.image_base64 || prepared.mime_type !== "image/jpeg") throw new Error("La composition reçue n’est pas valide.");
        var binary = atob(prepared.image_base64);
        if (!binary.length || binary.length > 2800000) throw new Error("La composition dépasse la limite autorisée.");
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        var file = new File([bytes], String(prepared.filename || "valex-illustration.jpg"), { type: "image/jpeg", lastModified: Date.now() });
        var uploadedPath = await ctx.upload("product-images", file, 1100, 0.78, { productId: d.pid });
        d.imgs.push({
          path: uploadedPath,
          color: "",
          sourceKind: "pixabay_illustration",
          sourceCreator: String(item.creator || ""),
          sourceImageId: Number(item.image_id)
        });
        photos();
        variants();
        persistLocal();
        button.textContent = "Illustration ajoutée";
        button.disabled = true;
        if (feedback) {
          var done = document.createElement("p");
          done.className = "p2-image-note";
          done.textContent = "Composition ajoutée à la galerie. Elle reste secondaire ; votre photo réelle demeure la couverture et toutes les images passent par la modération VAlex.";
          feedback.appendChild(done);
        }
      } catch (err) {
        button.disabled = false;
        button.textContent = priorText;
        if (feedback) {
          var failed = document.createElement("p");
          failed.className = "p2-image-note";
          failed.textContent = err && err.message ? err.message : "Impossible d’ajouter cette illustration.";
          feedback.appendChild(failed);
        }
        ctx.fail(err, "Illustration Pixabay");
      } finally {
        uploading = false;
        if (root.isConnected) photos();
      }
    }
    var imageSearchButton = $("#p2-image-search");
    if (imageSearchButton) imageSearchButton.onclick = searchProductImages;

    
    $("#p2-ai").onclick = async function () {
      if (!d.title.trim()) return ctx.toast("Ajoutez d’abord le nom du produit.");
      var b = $("#p2-ai"); b.disabled = true;
      try {
        var out = await ctx.callAI("describe", { title: d.title, category: (cat() || {}).label || "", details: d.description || "", language: "ht" });
        if (out && out.error) throw new Error(String(out.error));
        if (out && out.description) {
          var proposed = String(out.description).trim();
          if (guessDescriptionLanguage(proposed) === "fr" || guessDescriptionLanguage(proposed) === "en") {
            ctx.toast("La proposition n’est pas encore en kreyòl. Réessayez.");
          } else {
            d.description = proposed; render(); ctx.toast("Description en kreyòl proposée. Relisez-la avant de publier.");
          }
        } else ctx.toast("L’IA n’a pas fourni de description. Réessayez.");
      } catch (err) {
        ctx.fail(err, "Description en kreyòl");
      } finally { b.disabled = false; }
    };
    $("#p2-scan").onclick = async function () { var c = await ctx.scan(); if (c) { d.barcode = c; render(); } };

    var CREOLE_REQUIRED_MESSAGE = "La description doit être en kreyòl ayisyen, pas en français ou en anglais. Appuyez sur « Rédiger en kreyòl avec l’IA », relisez le texte proposé, puis publiez. Deskripsyon an dwe an kreyòl ayisyen.";
    function checkDescriptionLanguage() {
      var language = guessDescriptionLanguage(d.description);
      if (language === "fr" || language === "en") {
        $("#p2-ai").classList.add("p2-ai-needed");
        return error(1, "#p2-desc", CREOLE_REQUIRED_MESSAGE);
      }
      return true;
    }
    function isCreoleGuardError(err) {
      var message = [err && err.message, err && err.details, err && err.hint].filter(Boolean).join(" ");
      return /description_not_creole|La description du produit doit être écrite en kreyòl ayisyen/i.test(message);
    }
    function error(n, sel, msg) {
      step = n; render();
      var box = $("#p2-err"); box.textContent = msg; box.hidden = false;
      var el = sel && $(sel);
      if (el) { for (var p = el.closest("details"); p; p = p.parentElement.closest("details")) p.open = true; el.classList.add("bad"); el.scrollIntoView({ block: "center" }); }
      else box.scrollIntoView({ block: "center" });
      ctx.toast(msg); return false;
    }
    var vsel = function (k, f) { return '[data-v="' + CSS.escape(k) + '"][data-f="' + f + '"]'; };
    function check1(publishing) {
      if (publishing && canMedia && !hasSellerPhoto()) return error(1, null, "Ajoutez au moins une vraie photo du produit. Une illustration externe ne peut pas remplacer la photo réelle.");
      if (d.title.trim().length < 2) return error(1, "#p2-title", "Écrivez le nom du produit.");
      if (!cat()) return error(1, "#p2-cat", "Choisissez une catégorie dans la liste.");
      if (publishing && needsAudience() && !d.audience) return error(1, null, "Choisissez « Pour qui ? ».");
      if (!d.description.trim()) return error(1, "#p2-desc", "Ajoutez la description en créole.");
      return true;
    }
    function check2() {
      var whole = function (v) { return v !== "" && Number.isInteger(+v) && +v >= 0; };
      var list = combos(), min = +d.min;
      if (!list.length && !(+d.price > 0)) return error(2, "#p2-price", "Indiquez le prix.");
      if (!Number.isInteger(min) || min < 1) return error(2, "#p2-min", "Le minimum est d’au moins 1 pièce.");
      if (!list.length && !whole(d.stock)) return error(2, "#p2-stock", "Indiquez le stock.");
      if (list.length > ctx.maxVariants) return error(2, "#p2-col", "Ce produit dépasse la limite de " + ctx.maxVariants + " variantes.");
      for (var i = 0; i < list.length; i++) if (!whole(vd(list[i].k).stock)) return error(2, vsel(list[i].k, "stock"), "Indiquez le stock de chaque variante (0 si épuisé).");
      if (min > total()) return error(2, "#p2-min", "Le minimum (" + min + ") dépasse le stock (" + total() + ").");
      if (d.max && (!(+d.max >= 1) || min > +d.max)) return error(2, "#p2-max", "Le maximum par client doit être au moins égal au minimum (" + min + ").");
      var rows = list.length ? list.map(function (x) { var v = vd(x.k); return { v: v, price: +v.price, sel: function (f) { return vsel(x.k, f); } }; }) : [{ v: d, price: +d.price, sel: function (f) { return f === "lot3" ? "#p2-l3" : "#p2-l12"; } }];
      for (var r = 0; r < rows.length; r++) {
        if (!(rows[r].price > 0)) return error(2, list.length ? vsel(list[r].k, "price") : "#p2-price", "Indiquez le prix de chaque variante.");
        for (var j = 0; j < 2; j++) {
          var f = j ? "lot12" : "lot3", n = j ? 12 : 3, lot = rows[r].v[f];
          if (lot && !(+lot > 0 && +lot < rows[r].price * n)) return error(2, rows[r].sel(f), "Le lot de " + n + " doit coûter moins que " + rows[r].price * n + " GDS.");
        }
      }
      if (d.unit !== "piece" && d.unit !== "paire" && !(+d.per >= 2)) return error(2, "#p2-per", "Indiquez combien d’unités il y a dedans.");
      if (d.set && d.pieces.split(",").filter(function (x) { return x.trim(); }).length < 2) return error(2, "#p2-pieces", "Un ensemble contient au moins deux pièces, séparées par une virgule.");
      return true;
    }

    function variantRows(pid) {
      var list = combos();
      if (!list.length) list = [{ k: null, color: "", size: "" }];
      return list.map(function (x, i) {
        var v = x.k ? vd(x.k) : { stock: d.stock, price: d.price, lot3: d.lot3, lot12: d.lot12 };
        return { product_id: pid, size: x.size || null, color: x.color || null, color_hex: x.color ? hex(x.color) : null, price_cents: ctx.toCents(v.price), stock: Number(v.stock) || 0,
          lot3_cents: v.lot3 ? ctx.toCents(v.lot3) : null, lot12_cents: v.lot12 ? ctx.toCents(v.lot12) : null, measures: {}, is_default: i === 0, position: i };
      });
    }
    var must = function (r) { if (r.error) throw r.error; return r.data; };

    async function runSave(publish, task) {
      if (saving) return;
      saving = true;
      d.imgs = d.imgs.slice().sort(function (a, b) {
        return Number(a && a.sourceKind === "pixabay_illustration") - Number(b && b.sourceKind === "pixabay_illustration");
      });
      var productTitle = d.title.trim();
      var progress = function (percent, phase) { if (task) publicationQueue.update(task, percent, phase); };
      if (!task) { ctx.busy("#p2-next", true, "Enregistrement…"); $("#p2-draft").disabled = true; }
      try {
        if (publish) {
          progress(10, "Vérification des paramètres de livraison");
          var ship = must(await sb.from("shop_delivery").select("mode,fee_cents").eq("shop_id", S.shop.id).maybeSingle());
          var lowest = Math.min.apply(null, variantRows("x").map(function (v) { return v.price_cents; }));
          if (ship && ship.mode === "separate" && Number(ship.fee_cents || 0) > Math.floor(lowest * 0.2)) throw new Error("Vos frais de livraison dépassent 20 % du prix de cet article. Baissez-les dans Livraison, puis publiez.");
        }
        progress(22, "Préparation de la fiche produit");
        var searchTags = publish ? await buildSearchTags(task) : [];
        var body = { shop_id: S.shop.id, category_id: d.category_id, declared_category_id: d.category_id, title: productTitle, description: d.description.trim(), search_tags: searchTags, condition: d.condition, barcode: d.barcode || null,
          audience: d.audience || null, occasions: d.occasions, age_group: d.age_group || null, kid_gender: d.kid_gender || null, plus_size: !!d.plus_size, status: "draft", published_at: null,
          has_variants: combos().length > 0, base_price_cents: ctx.toCents(shownPrice()), pay_mode: null, cod_ok: false, ship_mode: null, ship_fee_cents: null,
          sell_unit: d.unit, units_per_pack: d.unit === "piece" ? null : d.unit === "paire" ? 2 : Math.round(+d.per), max_per_buyer: +d.max >= 1 ? Math.round(+d.max) : null, minimum_order_quantity: Math.round(+d.min),
          piece_mode: d.set ? "multiple" : "single", included_pieces: d.set ? d.pieces.split(",").map(function (x) { return x.trim(); }).filter(Boolean) : [],
          delivery_scope: d.deps.length ? "limited" : "all", delivery_departments: d.deps };
        if (d.pid) {
          progress(32, "Vérification du brouillon existant");
          var current = must(await sb.from("products").select("status").eq("id", d.pid).maybeSingle());
          if (current && current.status !== "draft") {
            done = true; ctx.invalidate();
            if (task) publicationQueue.complete(task, "La publication de « " + productTitle + " » est déjà terminée.");
            else { if (resume) resume.clear(key); ctx.toast("Ce produit est déjà enregistré."); ctx.go("#/produits"); }
            return;
          }
          if (current) must(await sb.from("products").update(body).eq("id", d.pid).eq("status", "draft")); else d.pid = null;
        }
        if (!d.pid) { d.pid = must(await sb.from("products").insert(body).select("id").single()).id; if (!task) persistLocal(); }
        progress(43, "Produit enregistré, préparation des médias");
        progress(55, "Rattachement des photos");
        var media = await ctx.attach(d.imgs.map(function (i) { return i.path; }), d.pid);
        progress(68, "Enregistrement des variantes");
        var old = must(await sb.from("product_variants").select("id").eq("product_id", d.pid)) || [];
        must(await sb.from("product_variants").insert(variantRows(d.pid)));
        if (old.length) must(await sb.from("product_variants").delete().in("id", old.map(function (v) { return v.id; })));
        progress(80, "Enregistrement des photos du produit");
        must(await sb.from("product_images").delete().eq("product_id", d.pid));
        if (d.imgs.length) must(await sb.from("product_images").insert(d.imgs.map(function (im, i) { return { product_id: d.pid, storage_path: im.path, position: i, is_primary: i === 0, color: im.color || null, variant_id: null }; })));
        var waiting = (media.pending || 0) > 0, refused = (media.rejected || 0) > 0;
        if (publish && !waiting && !refused) {
          progress(94, "Mise en ligne du produit");
          must(await sb.from("products").update({ status: "published", published_at: new Date().toISOString() }).eq("id", d.pid).eq("status", "draft"));
        }
        done = true;
        if (!task && resume) resume.clear(key);
        ctx.invalidate();
        if (task) {
          if (refused) publicationQueue.review(task, "« " + productTitle + " » est enregistré en brouillon : une photo a été refusée.");
          else if (waiting) publicationQueue.review(task, "« " + productTitle + " » est enregistré en brouillon : ses photos sont encore en vérification.");
          else publicationQueue.complete(task, "La publication de « " + productTitle + " » est terminée.");
        } else {
          ctx.toast(!publish ? "Brouillon enregistré." : refused ? "Gardé en brouillon : une photo a été refusée." : waiting ? "Gardé en brouillon : photos en vérification." : "Produit publié.");
          ctx.go("#/produits");
        }
      } catch (err) {
        if (task) {
          var reason = isCreoleGuardError(err) ? CREOLE_REQUIRED_MESSAGE :
            (err && err.message ? String(err.message) : "Une erreur est survenue. Vous pouvez réessayer.");
          publicationQueue.fail(task, "Publication de « " + productTitle + " » interrompue. " + reason);
        } else {
          ctx.busy("#p2-next", false); $("#p2-draft").disabled = false;
          if (isCreoleGuardError(err)) {
            $("#p2-ai").classList.add("p2-ai-needed");
            error(1, "#p2-desc", CREOLE_REQUIRED_MESSAGE);
          } else {
            render(); var box = $("#p2-err"); box.textContent = "Rien n’est publié. Votre saisie est gardée."; box.hidden = false;
            ctx.fail(err, "Enregistrement");
          }
          persistLocal();
        }
      } finally {
        saving = false;
      }
    }

    function save(publish) {
      if (saving) return;
      if (uploading) return ctx.toast("Attendez la fin de l’envoi des photos.");
      if (!check1(publish) || !check2()) return;
      if (publish && !checkDescriptionLanguage()) return;
      if (!publish) return runSave(false, null);

      var task = publicationQueue.add(d.title.trim());
      publicationQueue.setRetry(task, function () { return runSave(true, task); });
      if (resume) resume.clear(key);
      var next = $("#p2-next");
      next.disabled = true;
      next.textContent = "Publication en cours…";
      var work = runSave(true, task);
      ctx.go("#/produits");
      return work;
    }

    $("#p2-next").onclick = function () { if (step === 1) { if (check1(true)) { step = 2; render(); root.scrollIntoView(); } return; } save(!partner); };
    $("#p2-back").onclick = function () { step = 1; render(); };
    $("#p2-draft").onclick = function () {
      persistLocal();
      if (d.title.trim().length >= 2 && cat() && d.description.trim() && (combos().length ? combos().every(function (x) { return +vd(x.k).price > 0; }) : +d.price > 0 && d.stock !== "")) return save(false);
      ctx.toast("Brouillon gardé sur ce téléphone.");
    };
    render();
    if (saved && saved.d && resume) resume.notice(function () { done = true; resume.clear(key); ctx.route(); });
  }

  window.VAlexPublish2 = view;
})();

/* Charge l'importateur vendeur en plus du formulaire unitaire. */
(function loadBulkProductImport() {
  if (document.querySelector('script[data-valex-bulk-import]')) return;
  var script = document.createElement("script");
  script.src = "/bulk-product-import.js?v=20261225-bulk1";
  script.async = true;
  script.dataset.valexBulkImport = "1";
  document.head.appendChild(script);
})();
