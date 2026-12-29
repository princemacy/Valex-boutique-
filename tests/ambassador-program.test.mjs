import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const account = read("site/account-programs.js");
const appCss = read("site/app.css");
const mailer = read("supabase/functions/valex-influencer-mailer/index.ts");
const migration = read("sql/2026-12-16-ambassador-program-end-to-end.sql");
const applicationV2 = read("sql/2026-12-17-ambassador-application-details.sql");
const commissionMigration = read("sql/2026-12-17-ambassador-seller-selected-commission-2-25.sql");
const installPage = read("site/ambassadeur-install.html");
const ambassadorAndroidWorkflow = read(".github/workflows/build-ambassador-android.yml");
const installManifest = JSON.parse(read("site/ambassador.webmanifest"));
const accessManagementMigration = read("supabase/migrations/20261226003000_ambassador_access_management_pwa.sql");
const accessInstallPage = read("site/gestion-acces-install.html");
const accessInstallScript = read("site/gestion-acces-install.js");
const accessStartPage = read("site/gestion-acces.html");
const accessStartScript = read("site/gestion-acces.js");
const accessManifest = JSON.parse(read("site/gestion-acces.webmanifest"));
const serviceWorker = read("site/sw.js");
const publicWorker = read("site/_worker.js");

const ambassadorReview = read("supabase/functions/valex-ambassador-review/index.ts");
const ambassadorPolicy = read("supabase/functions/valex-ambassador-review/policy.mjs");
const applicationRulesMigration = read("sql/2026-12-18-ambassador-application-rules-v2.sql");
const profileLinkMigration = read("sql/2026-12-19-ambassador-profile-link-validation.sql");
const ambassadorInputGuardMigration = read("supabase/migrations/20261222055030_ambassador_application_input_guard.sql");


test("ambassador applications use the dedicated table and server review RPC", () => {
  assert.match(account, /influencer_ambassador_applications/);
  assert.match(account, /influencer_ambassador_apply/);
  assert.match(account, /Programme Ambassadeur/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.influencer_ambassador_review/);
  assert.match(migration, /status = 'approved'/);
  assert.match(migration, /Votre candidature est déjà en cours d’examen/);
  assert.match(migration, /Votre candidature est déjà approuvée/);
});

test("approved ambassadors can use the seller invitation path only after server approval", () => {
  assert.match(migration, /private\.influencer_program_user_is_approved/);
  assert.match(migration, /influencer_shop_invite_create/);
  assert.match(migration, /influencer_shop_request_access/);
  assert.match(migration, /influencer_shop_access_decide/);
  assert.match(mailer, /influencer_ambassador_applications/);
  assert.match(account, /action: "invite_seller"/);
  assert.match(account, /action: "request_access"/);
});

test("a seller explicitly decides permissions and can revoke granted access", () => {
  assert.match(account, /influencer_shop_access_decide/);
  assert.match(account, /influencer_shop_access_revoke/);
  assert.match(migration, /p_permissions <@ v_req\.requested_permissions/);
});

test("invitation email state does not claim guaranteed mailbox delivery", () => {
  assert.match(migration, /accepted_by_provider/);
  assert.match(mailer, /email_status: "accepted_by_provider"/);
  assert.match(account, /ne garantit pas la réception dans la boîte/);
  assert.match(mailer, /L’opération n’a pas pu être finalisée/);
  assert.doesNotMatch(mailer, /return json\(\{ error: msg\.slice\(0, 240\) \}/);
});

test("ambassador display data falls back to the approved TikTok profile", () => {
  assert.match(migration, /'Ambassadeur ' \|\| amb\.tiktok_handle/);
  assert.match(migration, /'profile_url',amb\.profile_url/);
});

test("seller email invitations have an accepting route and safe shop association", () => {
  assert.match(account, /sellerInvitationRoute\(\)/);
  assert.match(account, /influencer_shop_invitation_accept/);
  assert.match(account, /influencer_shop_invitation_complete_setup/);
  assert.match(account, /Aucun accès n’est accordé à l’influenceur sans votre décision/);
  assert.match(migration, /v_inv\.status IN \('accepted','shop_created','authorized'\)/);
});

test("shop association can finish after timely invitation acceptance and is idempotent", () => {
  assert.match(migration, /v_inv\.accepted_at > v_inv\.expires_at/);
  assert.match(migration, /IF v_inv\.status = 'shop_created' THEN\s+IF v_inv\.shop_id = p_shop_id THEN RETURN true/);
});

test("ambassador and seller invitation routes use page-specific render guards", () => {
  assert.match(account, /valex-program-page valex-ambassador-page/);
  assert.match(account, /const pageSelector = accessManagementRoute\(\) \? "\.valex-access-management-page" : "\.valex-ambassador-page"/);
  assert.match(account, /!host\.querySelector\(pageSelector\)/);
  assert.match(account, /!host\.querySelector\("\.valex-seller-invitation-page"\)/);
});

test("ambassador application is independent from the legacy influencer and partnership screen", () => {
  assert.doesNotMatch(account, /Partenariats & influence/);
  assert.doesNotMatch(account, /Programmes Influenceur & Ambassadeur/);
  assert.match(account, /make\("h1", accessOnly \? "Gestion des accès" : "Programme Ambassadeur"\)/);
  assert.match(account, /influencer_ambassador_apply_v2/);
});

test("ambassador application collects verifiable profile information and a clear objective", () => {
  for (const label of ["Nom et prénom", "Numéro de téléphone", "Plateforme", "Lien direct vers votre profil",
    "Nombre actuel d’abonnés", "Quel contenu publiez-vous habituellement ?", "Expliquez votre objectif et votre plan de promotion"]) {
    assert.ok(account.includes(label), "Champ absent: " + label);
  }
  assert.match(applicationRulesMigration, /email_confirmed_at IS NULL/);
  assert.ok(applicationV2.includes("ADD COLUMN IF NOT EXISTS application_data jsonb NOT NULL DEFAULT '{}'::jsonb"));
  assert.match(applicationRulesMigration, /collaboration_goal/);
  assert.match(applicationRulesMigration, /truthful_information/);
  assert.ok(profileLinkMigration.includes("v_url_path := regexp_replace(v_url"), "share-link tracking parameters must be stripped server-side");
  assert.ok(applicationV2.includes("ADD COLUMN IF NOT EXISTS application_data jsonb NOT NULL"));
});

test("ambassador form has one promotion plan answer instead of duplicated free-text questions", () => {
  assert.doesNotMatch(account, /Quels contenus précis prévoyez-vous de publier pour les boutiques partenaires VAlex/);
  assert.doesNotMatch(account, /Quels produits aimeriez-vous particulièrement mettre en avant/);
  assert.doesNotMatch(account, /productInterests|contentPlan/);
  assert.ok(account.includes("store_content_plan: cleanGoal,"));
  assert.ok(account.includes("collaboration_goal: cleanGoal,"));
  assert.ok(account.includes("primary_partnership_objective: primaryObjective.value,"));
  assert.ok(account.includes("normalizeAmbassadorProfileUrl(url.value, platform.value, cleanHandle)"));
  assert.match(account, /Les paramètres de partage ajoutés automatiquement/);
  assert.ok(account.includes("store_content_plan: cleanGoal,"));
  assert.ok(account.includes("collaboration_goal: cleanGoal,"));
  assert.ok(account.includes("primary_partnership_objective: primaryObjective.value,"));
  assert.ok(account.includes("normalizeAmbassadorProfileUrl(url.value, platform.value, cleanHandle)"));
});
test("applicant receives the stated review window without mentioning AI review", () => {
  assert.match(account, /en moins de 12 heures/);
  assert.match(account, /24 heures ou davantage/);
  assert.doesNotMatch(account, /intelligence artificielle|\bIA\b/i);
});

test("approved ambassador email points to the distinct install experience", () => {
  assert.match(mailer, /ambassador_review_notice/);
  assert.match(mailer, /ambassadeur-install\.html/);
  assert.match(mailer, /approval_email_status/);
});

test("Ambassadeur VAlex has a separate install identity and entry point", () => {
  assert.equal(installManifest.name, "Ambassadeur VAlex");
  assert.equal(installManifest.short_name, "Ambassadeur");
  assert.equal(installManifest.start_url, "/#/programme-ambassadeur");
  assert.ok(installManifest.icons.some(icon => icon.src === "/ambassador-icon.svg"));
  assert.match(installPage, /Installer l’application/);
  assert.match(installPage, /ambassador\.webmanifest/);
  assert.match(installPage, /ambassador-icon\.svg/);
});


test("Ambassadeur install page offers a real public APK download only after verified assets exist", () => {
  assert.match(installPage, /id="download-apk"/);
  assert.match(installPage, /Télécharger l’application Android/);
  assert.match(installPage, /candidature Ambassadeur est approuvée/);
  const apkExists = existsSync(new URL("../site/downloads/ambassadeur-valex-android-test.apk", import.meta.url));
  if (apkExists) {
    assert.match(installPage, /href="\/downloads\/ambassadeur-valex-android-test\.apk"/);
    assert.doesNotMatch(installPage, /github\.com\/princemacy\/Valex-boutique-\/releases\/download/);
  } else {
    assert.match(installPage, /id="download-apk"[^>]*aria-disabled="true"/);
    assert.doesNotMatch(installPage, /github\.com\/princemacy\/Valex-boutique-\/releases\/download/);
  }
  assert.match(ambassadorAndroidWorkflow, /site\/downloads/);
  assert.match(ambassadorAndroidWorkflow, /scripts\/activate-android-downloads\.mjs/);
  assert.match(ambassadorAndroidWorkflow, /APK-ASSETS/);
  assert.doesNotMatch(ambassadorAndroidWorkflow, /gh release create/i);
});

test("le vendeur choisit librement le taux Ambassadeur entre 2 % et 25 % inclus", () => {
  assert.match(account, /Taux de commission que vous choisissez/);
  assert.match(account, /commissionRate\.min = "2"/);
  assert.match(account, /commissionRate\.max = "25"/);
  assert.match(account, /commissionRate\.step = "0\.01"/);
  assert.match(account, /p_commission_rate_bps: commissionRateBps/);
  assert.match(commissionMigration, /commission_rate_bps BETWEEN 200 AND 2500/);
  assert.match(commissionMigration, /rate_bps BETWEEN 200 AND 2500/);
  assert.match(commissionMigration, /v_rate integer := p_commission_rate_bps/);
  assert.match(commissionMigration, /p_commission_rate_bps integer/);
  assert.match(commissionMigration, /taux vendeur choisi/);
  assert.doesNotMatch(commissionMigration, /NEW\.commission_rate_bps := 500/);
});

test("le taux est enregistré par boutique et communiqué à l’ambassadeur", () => {
  assert.match(commissionMigration, /INSERT INTO public\.influencer_shop_attributions/);
  assert.match(commissionMigration, /p_commission_rate_bps/);
  assert.match(mailer, /commission_rate_bps/);
  assert.match(mailer, /après réductions et hors frais de livraison/);
  assert.match(mailer, /commande annulée ou remboursée/);
});

test("candidate submits the application to the private review service without seeing AI terminology", () => {
  assert.match(account, /client\.functions\.invoke\("valex-ambassador-review"/);
  assert.match(ambassadorReview, /application\.user_id !== applicant\.id/);
  assert.match(ambassadorReview, /status: "manual_review"/);
  assert.doesNotMatch(account, /intelligence artificielle|\bIA\b/i);
});

test("automatic approval requires exact public profile evidence and has no follower threshold", () => {
  assert.match(ambassadorPolicy, /exactProfileEvidence/);
  assert.match(ambassadorPolicy, /normalizedConfidence >= 0\.92/);
  assert.match(ambassadorPolicy, /risk_flags/);
  assert.match(ambassadorReview, /aucun nombre minimum d'abonnés/i);
  assert.doesNotMatch(ambassadorPolicy, /follower_count/);
});

test("uncertainty is routed to manual review and an automatic rejection is never applied", () => {
  assert.match(ambassadorPolicy, /status: "manual_review"/);
  assert.match(ambassadorPolicy, /recommendation === "reject"/);
  assert.doesNotMatch(ambassadorPolicy, /status: "rejected"/);
});

test("only the internal service-role review can request a decision email without AAL2 user auth", () => {
  assert.match(mailer, /internalDecisionMail/);
  assert.match(mailer, /action === "ambassador_review_notice"/);
  assert.match(mailer, /if \(!auth\.internal\)/);
  assert.match(ambassadorReview, /Authorization: "Bearer " \+ SERVICE_ROLE/);
});

test("Ambassador application asks about shop categories, planned boutique content and objectives", () => {
  assert.match(account, /Vous pouvez postuler même sans avoir encore trouvé de boutique partenaire/);
  assert.match(account, /Quels types de boutiques aimeriez-vous parrainer/);
  assert.match(account, /Votre objectif/);
  assert.match(account, /Expliquez votre objectif et votre plan de promotion/);
  assert.doesNotMatch(account, /Quels contenus précis prévoyez-vous de publier pour les boutiques partenaires VAlex/);
  assert.doesNotMatch(account, /Quel est votre objectif principal avec ces partenariats/);
  assert.match(account, /Avez-vous déjà identifié une boutique/);
  assert.match(account, /shop_search_status/);
  assert.match(account, /preferred_shop_categories/);
  assert.match(account, /store_content_plan/);
  assert.match(account, /primary_partnership_objective/);
  assert.match(account, /partnership_objectives/);
  assert.match(account, /posting_frequency/);
  for (const category of ["mode","chaussures","sacs","tech","beaute","maison","bebe","autre","all"]) {
    assert.match(account, new RegExp('\\["' + category + '"'));
  }
});

test("Ambassador partnership rules must be accepted and acceptance is recorded as an immutable versioned snapshot", () => {
  assert.match(account, /Règles de partenariat Ambassadeur VAlex/);
  assert.match(account, /termsAccepted\.required = true/);
  assert.match(account, /partnership_rules_accepted: termsAccepted\.checked/);
  assert.match(account, /partnership_rules_version: RULES_VERSION/);
  assert.match(applicationRulesMigration, /influencer_ambassador_terms_acceptances/);
  assert.match(applicationRulesMigration, /terms_snapshot jsonb NOT NULL/);
  assert.match(applicationRulesMigration, /IF NOT v_rules_accepted OR v_rules_version <> v_current_rules_version/);
  assert.match(applicationRulesMigration, /v_current_rules_version constant text := '2026-12-18-v2'/);
  assert.match(applicationRulesMigration, /partnership_rules_accepted_at/);
  assert.match(applicationRulesMigration, /v_primary_objective/);
  assert.match(applicationRulesMigration, /shop_search_status/);
  assert.match(applicationRulesMigration, /BEFORE UPDATE OR DELETE ON private\.influencer_ambassador_terms_acceptances/);
  assert.match(applicationRulesMigration, /REVOKE ALL ON TABLE private\.influencer_ambassador_terms_acceptances FROM PUBLIC, anon, authenticated/);
});


test("la WebView sans session affiche la connexion au lieu de propager Auth session missing", () => {
  assert.match(account, /await auth\.getSession\(\)/);
  assert.match(account, /!sessionResult\.data\?\.session\?\.access_token/);
  assert.match(account, /auth session missing\|session missing/i);
  assert.match(account, /Connectez-vous à votre compte VAlex pour accéder à votre espace Ambassadeur/);
});

test("une candidature approuvée ouvre le tableau de bord et ne rend plus le formulaire", () => {
  assert.match(account, /const isApproved = application\?\.status === "approved"/);
  assert.match(account, /isApproved \? "Tableau de bord Ambassadeur"/);
  assert.match(account, /if \(!application \|\| application\.status === "rejected" \|\| needsRulesUpdate\)/);
  assert.match(account, /heading\.textContent = "Tableau de bord Ambassadeur"/);
});


test("le téléphone Ambassadeur impose un préfixe +509 verrouillé et huit chiffres", () => {
  assert.match(account, /make\("span", "\+509", "ambassador-phone-prefix"\)/);
  assert.match(account, /function normalizeHaitiPhoneDigits\(/);
  assert.match(account, /phone\.maxLength\s*=\s*8/);
  assert.match(account, /phone\.pattern\s*=\s*"\[0-9\]\{8\}"/);
  assert.match(account, /phone\.addEventListener\("input"/);
  assert.match(account, /phone\.addEventListener\("paste"/);
  assert.match(account, /phone:\s*"\+509"\s*\+\s*phone\.value/);
  assert.match(ambassadorInputGuardMigration, /ambassador_application_guard/);
});

test("le brouillon Ambassadeur est restauré et enregistré par utilisateur", () => {
  assert.match(account, /AMBASSADOR_DRAFT_TTL_MS\s*=\s*7\s*\*\s*24\s*\*\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.match(account, /function loadAmbassadorDraft\(/);
  assert.match(account, /function saveAmbassadorDraft\(/);
  assert.match(account, /localStorage\.getItem\(/);
  assert.match(account, /localStorage\.setItem\(/);
  assert.match(account, /valex-ambassador-draft-v1:/);
  assert.match(account, /clearAmbassadorDraft\(user\?\.id\)/);
  assert.match(account, /Brouillon enregistré sur cet appareil/);
  assert.match(account, /Brouillon restauré/);
});

test("la validation de l’objectif compte les caractères utiles après normalisation", () => {
  assert.match(account, /function normalizeAmbassadorText\(/);
  assert.match(account, /normalizeField\(goal\)/);
  assert.match(account, /goal\.minLength\s*=\s*40/);
  assert.match(account, /Le plan doit contenir au moins 40 caractères utiles/);
  assert.match(account, /Indiquez un nombre entier d’abonnés/);
  assert.match(account, /if \(!\/\^\\d\+\$\/\.test\(String\(followers\.value/);
  assert.match(ambassadorInputGuardMigration, /collaboration_goal/);
  assert.match(ambassadorInputGuardMigration, /store_content_plan/);
});

test("les erreurs du formulaire Ambassadeur sont reliées au champ et au résumé rouge", () => {
  assert.match(account, /form\.noValidate\s*=\s*true/);
  assert.match(account, /function reportAmbassadorFieldError\(/);
  assert.match(account, /aria-invalid/);
  assert.match(account, /ambassador-form-error-summary/);
  assert.match(account, /scrollIntoView/);
  assert.match(account, /\.focus\(/);
  assert.match(appCss, /\.field\.is-bad \.err/);
});

test("la section Votre objectif contient le choix et le plan concret", () => {
  assert.match(account, /card\(projectCard\.body, "Votre objectif"/);
  assert.match(account, /const goal = field\(\s*objectiveCard\.body,/);
  assert.match(account, /Objectif prioritaire/);
  assert.match(account, /plan concret/);
});


test("l’identifiant technique de version des règles reste interne", () => {
  assert.match(account, /const RULES_VERSION = "2026-12-18-v2"/);
  assert.match(account, /partnership_rules_version: RULES_VERSION/);
  assert.ok(account.includes('add(termsRow, make("span", "J’ai lu, compris et j’accepte les Règles de partenariat Ambassadeur VAlex. Je comprends qu’une candidature acceptée ne garantit ni partenariat avec une boutique ni revenu."));'));
  assert.doesNotMatch(account, /Règles de partenariat Ambassadeur VAlex, version/);
});


test("le propriétaire peut augmenter et réduire les droits déjà accordés dans la limite demandée", () => {
  assert.match(account, /influencer_seller_access_management_list/);
  assert.match(account, /influencer_shop_access_adjust/);
  assert.match(account, /influencer_shop_access_revoke/);
  assert.match(account, /Modifier les autorisations/);
  assert.match(account, /requestedPermissions/);
  assert.match(account, /edit\.disabled = requestedPermissions\.length === 0/);
  assert.match(accessManagementMigration, /CREATE OR REPLACE FUNCTION public\.influencer_shop_access_adjust/);
  assert.match(accessManagementMigration, /requested\.requested_permissions/);
  assert.match(accessManagementMigration, /v_request\.seller_id <> v_user/);
  assert.match(accessManagementMigration, /v_request\.status <> 'approved'/);
  assert.match(accessManagementMigration, /owner_id = \(SELECT auth\.uid\(\)\)/i);
  assert.match(accessManagementMigration, /REVOKE ALL ON FUNCTION public\.influencer_seller_access_management_list\(uuid\) FROM PUBLIC, anon/i);
  assert.match(accessManagementMigration, /GRANT EXECUTE ON FUNCTION public\.influencer_seller_access_management_list\(uuid\) TO authenticated/i);
});

test("la migration et le smoke test protègent la frontière des droits d'origine", () => {
  const smoke = read("scripts/ambassador-migration-smoke.sql");
  assert.match(accessManagementMigration, /influencer_shop_access_requests requested/);
  assert.match(smoke, /influencer_shop_access_adjust/);
  assert.match(smoke, /droit non demandé a été accepté/);
  assert.match(smoke, /influencer_seller_access_management_list/);
  assert.match(smoke, /La réduction des droits n’a pas été enregistrée/);
  assert.match(smoke, /Un partenaire a consulté la gestion privée du propriétaire/);
});

test("VAlex Gestion des accès est une PWA installable distincte, avec un seul point d’entrée", () => {
  assert.equal(accessManifest.name, "VAlex — Gestion des accès");
  assert.equal(accessManifest.short_name, "VAlex Accès");
  assert.equal(accessManifest.id, "/gestion-acces-app");
  assert.equal(accessManifest.start_url, "/gestion-acces.html");
  assert.equal(accessManifest.scope, "/");
  assert.equal(accessManifest.display, "standalone");
  assert.match(accessInstallPage, /gestion-acces\.webmanifest/);
  assert.match(accessInstallPage, /gestion-acces-install\.js/);
  assert.match(accessInstallPage, /name="robots" content="noindex,nofollow"/);
  assert.match(accessInstallScript, /beforeinstallprompt/);
  assert.match(accessInstallScript, /appinstalled/);
  assert.match(accessStartPage, /gestion-acces\.webmanifest/);
  assert.match(accessStartScript, /#\/programme-ambassadeur\?access=manage/);
  assert.match(serviceWorker, /valex-static-v122/);
  assert.match(serviceWorker, /gestion-acces-install\.html/);
  assert.match(serviceWorker, /gestion-acces\.webmanifest/);
  assert.match(publicWorker, /valex-static-v122/);
  assert.match(publicWorker, /gestion-acces-install\.html/);
  assert.match(publicWorker, /account-programs\.js\?v=20261226-access-manager1/);
  assert.match(account, /gestion-acces-install\.html/);
  assert.match(account, /accessManagementRoute/);
  assert.match(account, /access=manage/);
});

test("la route historique d’invitation vendeur affiche les actions après association", () => {
  assert.match(publicWorker, /function sellerAccessActions\(\)/);
  assert.match(publicWorker, /Gérer les autorisations/);
  assert.match(publicWorker, /programme-ambassadeur\?access=manage/);
  assert.match(publicWorker, /gestion-acces-install\.html/);
  const start = publicWorker.indexOf("async function acceptSeller(){");
  const end = publicWorker.indexOf("async function consent()", start);
  assert.ok(start >= 0 && end > start, "le gestionnaire historique des invitations doit rester identifiable");
  const legacyInvitation = publicWorker.slice(start, end);
  assert.equal((legacyInvitation.match(/sellerAccessActions\(\)/g) || []).length, 2);
  assert.match(legacyInvitation, /Aucun droit n’est accordé sans une demande distincte et votre accord/);
  assert.doesNotMatch(legacyInvitation, /influencer_shop_access_decide/);
});

test("l’écran après association ouvre le gestionnaire sans accorder de droits", () => {
  assert.match(account, /Aucun accès n’est actif avant votre accord explicite/);
  assert.match(account, /manageAccess\.href = "#\/programme-ambassadeur\?access=manage"/);
  assert.match(account, /installAccess\.href = "\/gestion-acces-install\.html"/);
  assert.match(account, /valex-access-management-page/);
  assert.match(account, /if \(!accessOnly\) \{\s*const result = await client\.from\("influencer_ambassador_applications"\)/);
});

test("les invitations inconnues saluent le destinataire sans lui attribuer un faux rôle", () => {
  assert.match(mailer, /recipientName \? "Bonjour " \+ esc\(recipientName\) \+ "," : "Bonjour,"/);
  assert.match(mailer, /const recipient: Record<string, string> = \{ email: to \}/);
  assert.match(mailer, /to: \[recipient\]/);
  const inviteSellerStart = mailer.indexOf('if (action === "invite_seller")');
  const inviteSellerEnd = mailer.indexOf('if (action === "request_access")', inviteSellerStart);
  const inviteSeller = mailer.slice(inviteSellerStart, inviteSellerEnd);
  assert.match(inviteSeller, /sendEmail\(\s*secrets,\s*invitation\.email,\s*""/);
  assert.doesNotMatch(inviteSeller, /invitation\.email,\s*"Vendeur"/);
});
