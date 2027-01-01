import { isTrustedOrigin } from "./origins";

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TRAILING_NUMERIC_DOT_SUFFIX_REGEX = /(?:\.\d+)+$/;
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

/**
 * Common disposable / throwaway email domains blocked at sign-up to prevent
 * spam, fake accounts, and bot abuse.
 */
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "0-mail.com",
  "0815.ru",
  "10mail.org",
  "10minutemail.co.za",
  "10minutemail.com",
  "10minutemail.de",
  "10minutemail.net",
  "10minutemail.org",
  "20mail.it",
  "20minutemail.com",
  "2prong.com",
  "30minutemail.com",
  "33mail.com",
  "anonbox.net",
  "anonymbox.com",
  "armyspy.com",
  "bccto.me",
  "binkmail.com",
  "bobmail.info",
  "boun.cr",
  "bouncr.com",
  "burnermail.io",
  "byom.de",
  "chacuo.net",
  "cheatmail.de",
  "clrmail.com",
  "cool.fr.nf",
  "courriel.fr.nf",
  "crazymailing.com",
  "cuvox.de",
  "dacoolest.com",
  "dandikmail.com",
  "dayrep.com",
  "deadaddress.com",
  "discard.email",
  "discardmail.com",
  "discardmail.de",
  "disposable-email.ml",
  "disposable.com",
  "disposableaddress.com",
  "disposableemailaddresses.com",
  "disposableinbox.com",
  "disposeamail.com",
  "dispostable.com",
  "dm.w3internet.co.uk",
  "dodgeit.com",
  "dodgit.com",
  "donemail.ru",
  "dontreg.com",
  "dontsendmespam.de",
  "drdrb.net",
  "dropmail.me",
  "dump-email.info",
  "dumpandjunk.com",
  "dumpmail.de",
  "dumpyemail.com",
  "e4ward.com",
  "einrot.com",
  "email60.com",
  "emaildienst.de",
  "emailgo.de",
  "emailias.com",
  "emailinfive.com",
  "emailisvalid.com",
  "emaillime.com",
  "emailmiser.com",
  "emailondeck.com",
  "emailproxsy.com",
  "emailsensei.com",
  "emailtemporanea.com",
  "emailtemporario.com.br",
  "emailthe.net",
  "emailtmp.com",
  "emailwarden.com",
  "emailx.at.hm",
  "emailxfer.com",
  "emz.net",
  "enterto.com",
  "ephemail.net",
  "etranquil.com",
  "explodemail.com",
  "fakeinbox.com",
  "fakemail.fr",
  "fakemailgenerator.com",
  "fastacura.com",
  "filzmail.com",
  "fivemail.de",
  "fleckens.hu",
  "frapmail.com",
  "fux0ringduh.com",
  "garliclife.com",
  "get1mail.com",
  "get2mail.fr",
  "getairmail.com",
  "getmails.eu",
  "getnada.com",
  "getonemail.com",
  "girlsundertheinfluence.com",
  "gishpuppy.com",
  "great-host.in",
  "greensloth.com",
  "grr.la",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "gustr.com",
  "harakirimail.com",
  "hatespam.org",
  "hidemail.de",
  "hidzz.com",
  "hmamail.com",
  "hopemail.biz",
  "ieatspam.eu",
  "ieatspam.info",
  "ihateyoualot.info",
  "imails.info",
  "inboxalias.com",
  "inboxclean.com",
  "inboxclean.org",
  "inboxdesign.me",
  "inboxkitten.com",
  "incognitomail.com",
  "incognitomail.net",
  "incognitomail.org",
  "insorg-mail.info",
  "instant-mail.de",
  "ipoo.org",
  "irish2me.com",
  "iwi.net",
  "jetable.com",
  "jetable.fr.nf",
  "jetable.net",
  "jetable.org",
  "jnxjn.com",
  "jourrapide.com",
  "junk1e.com",
  "kasmail.com",
  "kaspop.com",
  "keepmymail.com",
  "killmail.com",
  "killmail.net",
  "klassmaster.com",
  "klzlk.com",
  "koszmail.pl",
  "kurzepost.de",
  "letthemeatspam.com",
  "lhsdv.com",
  "lifebyfood.com",
  "link2mail.net",
  "litedrop.com",
  "lol.ovpn.to",
  "lookugly.com",
  "lopl.co.cc",
  "lortemail.dk",
  "lr78.com",
  "m4ilweb.info",
  "maboard.com",
  "mail-temporaire.fr",
  "mail.by",
  "mail.mezimages.net",
  "mail2rss.org",
  "mail333.com",
  "mail4trash.com",
  "mailbidon.com",
  "mailblocks.com",
  "mailcatch.com",
  "maildrop.cc",
  "maileater.com",
  "mailexpire.com",
  "mailfa.tk",
  "mailforspam.com",
  "mailfreeonline.com",
  "mailguard.me",
  "mailin8r.com",
  "mailinater.com",
  "mailinator.com",
  "mailinator.net",
  "mailinator.org",
  "mailinator2.com",
  "mailincubator.com",
  "mailismagic.com",
  "mailme.lv",
  "mailmetrash.com",
  "mailmoat.com",
  "mailnator.com",
  "mailnesia.com",
  "mailnull.com",
  "mailorg.org",
  "mailpick.biz",
  "mailproxsy.com",
  "mailquack.com",
  "mailrock.biz",
  "mailscrap.com",
  "mailshell.com",
  "mailsiphon.com",
  "mailslite.com",
  "mailtemp.info",
  "mailtothis.com",
  "mailtrash.net",
  "mailtv.net",
  "mailtv.tv",
  "mailzilla.com",
  "makemetheking.com",
  "manybrain.com",
  "mbx.cc",
  "mega.zik.dj",
  "meinspamschutz.de",
  "meltmail.com",
  "messagebeamer.de",
  "mierdamail.com",
  "mintemail.com",
  "moburl.com",
  "mohmal.com",
  "moncourrier.fr.nf",
  "monemail.fr.nf",
  "monmail.fr.nf",
  "msa.minsmail.com",
  "mt2009.com",
  "mt2014.com",
  "mx0.wwwnew.eu",
  "mycleaninbox.net",
  "mypartyclip.de",
  "myphantomemail.com",
  "myspaceinc.com",
  "myspaceinc.net",
  "myspaceinc.org",
  "myspacepimpedup.com",
  "myspamless.com",
  "mytemp.email",
  "mytrashmail.com",
  "neomailbox.com",
  "nepwk.com",
  "nervmich.net",
  "nervtmich.net",
  "netmails.com",
  "netmails.net",
  "netzidiot.de",
  "neverbox.com",
  "no-spam.ws",
  "nobulk.com",
  "noclickemail.com",
  "nogmailspam.info",
  "nomail.xl.cx",
  "nomail2me.com",
  "nomorespamemails.com",
  "nospam.ze.tc",
  "nospam4.us",
  "nospamfor.us",
  "nospamthanks.info",
  "notmailinator.com",
  "nowmymail.com",
  "nurfuerspam.de",
  "nwldx.com",
  "objectmail.com",
  "obobbo.com",
  "oneoffemail.com",
  "onewaymail.com",
  "online.ms",
  "oopi.org",
  "ordinaryamerican.net",
  "otherinbox.com",
  "ourklips.com",
  "outlawspam.com",
  "ovpn.to",
  "owlpic.com",
  "pancakemail.com",
  "pimpedupmyspace.com",
  "pjjkp.com",
  "politikerclub.de",
  "poofy.org",
  "pookmail.com",
  "privacy.net",
  "proxymail.eu",
  "prtnx.com",
  "punkass.com",
  "putthisinyourspamdatabase.com",
  "quickinbox.com",
  "rcpt.at",
  "recode.me",
  "recursor.net",
  "regbypass.com",
  "rejectmail.com",
  "rklips.com",
  "rmqkr.net",
  "rppkn.com",
  "rtrtr.com",
  "s0ny.net",
  "safe-mail.net",
  "safersignup.de",
  "safetymail.info",
  "safetypost.de",
  "sandelf.de",
  "saynotospams.com",
  "selfdestructingmail.com",
  "sendspamhere.com",
  "sharklasers.com",
  "shieldedmail.com",
  "shiftmail.com",
  "shitmail.me",
  "shortmail.net",
  "sibmail.com",
  "skeefmail.com",
  "slaskpost.se",
  "slopsbox.com",
  "smellfear.com",
  "snakemail.com",
  "sneakemail.com",
  "sofimail.com",
  "sofort-mail.de",
  "sogetthis.com",
  "soodonims.com",
  "spam.la",
  "spam.su",
  "spamavert.com",
  "spambob.net",
  "spambob.org",
  "spambog.com",
  "spambog.de",
  "spambog.ru",
  "spambox.info",
  "spambox.irishspringrealty.com",
  "spambox.us",
  "spamcannon.com",
  "spamcannon.net",
  "spamcon.org",
  "spamcorptastic.com",
  "spamcowboy.com",
  "spamcowboy.net",
  "spamcowboy.org",
  "spamday.com",
  "spamex.com",
  "spamfree24.com",
  "spamfree24.de",
  "spamfree24.eu",
  "spamfree24.info",
  "spamfree24.net",
  "spamfree24.org",
  "spamgourmet.com",
  "spamgourmet.net",
  "spamgourmet.org",
  "spamherelots.com",
  "spamhereplease.com",
  "spamhole.com",
  "spamify.com",
  "spaminator.de",
  "spamkill.info",
  "spaml.com",
  "spaml.de",
  "spammotel.com",
  "spamobox.com",
  "spamoff.de",
  "spamslicer.com",
  "spamspot.com",
  "spamthis.co.uk",
  "spamthisplease.com",
  "spamtrail.com",
  "speed.1s.fr",
  "supergreatmail.com",
  "supermailer.jp",
  "suremail.info",
  "teewars.org",
  "teleworm.com",
  "teleworm.us",
  "temp-mail.org",
  "temp-mail.ru",
  "tempalias.com",
  "tempe-mail.com",
  "tempemail.biz",
  "tempemail.com",
  "tempinbox.co.uk",
  "tempinbox.com",
  "tempmail.com",
  "tempmail.de",
  "tempmail.eu",
  "tempmail.net",
  "tempmail2.com",
  "tempmaildemo.com",
  "tempmailer.com",
  "tempomail.fr",
  "temporarily.de",
  "temporarioemail.com.br",
  "temporaryemail.net",
  "temporaryforwarding.com",
  "temporaryinbox.com",
  "thanksnospam.info",
  "thankyou2010.com",
  "thisisnotmyrealemail.com",
  "throwawayemailaddress.com",
  "tilien.com",
  "tmail.ws",
  "tmailinator.com",
  "tradermail.info",
  "trash-amil.com",
  "trash-mail.at",
  "trash-mail.com",
  "trash-mail.de",
  "trash2009.com",
  "trashemail.de",
  "trashmail.at",
  "trashmail.com",
  "trashmail.de",
  "trashmail.me",
  "trashmail.net",
  "trashmail.org",
  "trashmail.ws",
  "trashmailer.com",
  "trashymail.com",
  "trashymail.net",
  "trillianpro.com",
  "turual.com",
  "twinmail.de",
  "tyldd.com",
  "uggsrock.com",
  "upliftnow.com",
  "uplipht.com",
  "venompen.com",
  "veryrealemail.com",
  "viditag.com",
  "viewcastmedia.com",
  "viewcastmedia.net",
  "viewcastmedia.org",
  "webm4il.info",
  "wegwerfadresse.de",
  "wegwerfemail.de",
  "wegwerfmail.de",
  "wegwerfmail.net",
  "wegwerfmail.org",
  "wetrainbayarea.com",
  "wetrainbayarea.org",
  "wh4f.org",
  "whyspam.me",
  "willselfdestruct.com",
  "winemaven.info",
  "wronghead.com",
  "wuzup.net",
  "wuzupmail.net",
  "www.e4ward.com",
  "www.gishpuppy.com",
  "www.mailinator.com",
  "wwwnew.eu",
  "xagloo.com",
  "xemaps.com",
  "xents.com",
  "xmaily.com",
  "xoxy.net",
  "yep.it",
  "yogamaven.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "yuurok.com",
  "zehnminutenmail.de",
  "zippymail.info",
  "zoaxe.com",
  "zoemail.org",
]);

/**
 * Produces a canonical email key used to prevent duplicate accounts via
 * `+tag` subaddressing, Gmail dot-tricks, `googlemail.com`, or trailing
 * numeric dot-extensions such as `.01` / `.02`.
 */
export function canonicalizeEmail(rawEmail: string): string {
  const trimmed = rawEmail.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0) {
    return trimmed;
  }

  let local = trimmed.slice(0, atIndex);
  let domain = trimmed.slice(atIndex + 1);

  if (domain === "googlemail.com") {
    domain = "gmail.com";
  }

  const plusIndex = local.indexOf("+");
  if (plusIndex >= 0) {
    local = local.slice(0, plusIndex);
  }

  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replaceAll(".", "");
  } else {
    local = local.replace(TRAILING_NUMERIC_DOT_SUFFIX_REGEX, "");
  }

  return `${local}@${domain}`;
}

export type EmailValidationResult =
  | { canonicalEmail: string; ok: true }
  | { message: string; ok: false };

export function validateSignupEmail(rawEmail: string): EmailValidationResult {
  const trimmed = rawEmail.trim().toLowerCase();
  if (!EMAIL_FORMAT_REGEX.test(trimmed)) {
    return { message: "Please enter a valid email address.", ok: false };
  }

  const atIndex = trimmed.lastIndexOf("@");
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);

  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return { message: "Please enter a valid email address.", ok: false };
  }

  if (local.includes("+")) {
    return {
      message:
        "Email aliases with '+' are not allowed. Please use your primary email address.",
      ok: false,
    };
  }

  if (TRAILING_NUMERIC_DOT_SUFFIX_REGEX.test(local)) {
    return {
      message:
        "Numeric email extensions (like .01) are not allowed. Please use your primary email address.",
      ok: false,
    };
  }

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return {
      message:
        "Disposable or temporary email addresses are not allowed on Kira.",
      ok: false,
    };
  }

  return {
    canonicalEmail: canonicalizeEmail(trimmed),
    ok: true,
  };
}

export type AntiBotValidationResult =
  | { ok: true }
  | { message: string; ok: false };

export function validateAntiBotSignals(
  request: Request | undefined,
  trustedOrigins: readonly string[],
  nowMs = Date.now()
): AntiBotValidationResult {
  if (!request) {
    return { ok: true };
  }

  const origin = request.headers.get("origin");
  if (origin && !isTrustedOrigin(origin, trustedOrigins)) {
    return {
      message: "Untrusted request origin.",
      ok: false,
    };
  }

  const honeypot = request.headers.get("x-kira-hp");
  if (honeypot && honeypot.trim().length > 0) {
    return {
      message: "Sign-up request rejected.",
      ok: false,
    };
  }

  const tsHeader = request.headers.get("x-kira-form-ts");
  if (tsHeader) {
    const parsedTs = Number(tsHeader);
    if (!Number.isFinite(parsedTs)) {
      return {
        message: "Invalid form submission.",
        ok: false,
      };
    }
    const elapsedMs = nowMs - parsedTs;
    if (elapsedMs < 1500 || parsedTs > nowMs + 60_000) {
      return {
        message: "Please take a moment before submitting the form.",
        ok: false,
      };
    }
  }

  return { ok: true };
}
