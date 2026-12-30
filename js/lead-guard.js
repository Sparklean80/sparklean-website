/**
 * Shared submit helper for the contact form and guided quote.
 * Runs Cloudflare Turnstile quietly, shows it only when a click is needed,
 * and refreshes expired checks without touching the customer's entries.
 */
(function () {
  if (window.SparkleanLeadGuard) return;

  var PHONE = "(239) 888-3588";
  var TOKEN_MAX_AGE = 270000; // Turnstile tokens last 5 minutes.
  var PUBLIC_CODES = { RATE_LIMITED: 1, VERIFY_RETRY: 1, INVALID_FIELD: 1, IDEMPOTENCY_IN_FLIGHT: 1 };
  var configPromise = null;
  var apiPromise = null;

  function readJson(r) {
    return r.text().then(function (t) {
      var j = {};
      try { j = t ? JSON.parse(t) : {}; } catch (e) { j = {}; }
      return { ok: r.ok, status: r.status, j: j || {} };
    });
  }

  function loadConfig() {
    if (!configPromise) {
      configPromise = fetch("/api/lead-config", { credentials: "same-origin" })
        .then(readJson)
        .then(function (res) {
          if (!res.ok) throw new Error("config");
          return String(res.j.turnstileSiteKey || "");
        })
        .catch(function () {
          configPromise = null;
          return null;
        });
    }
    return configPromise;
  }

  function loadApi() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!apiPromise) {
      apiPromise = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        var timer = setTimeout(function () { reject(new Error("timeout")); }, 12000);
        window.sparkleanTurnstileReady = function () { clearTimeout(timer); resolve(window.turnstile); };
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=sparkleanTurnstileReady";
        s.async = true;
        s.onerror = function () { clearTimeout(timer); reject(new Error("load")); };
        document.head.appendChild(s);
      }).catch(function (e) { apiPromise = null; throw e; });
    }
    return apiPromise;
  }

  /* One ID per request. Retries of the same answers reuse it until the request is accepted. */
  var PENDING_MAX_AGE = 24 * 60 * 60 * 1000;
  var CONTACT_FIELDS = ["fullName", "phone", "email", "propertyType", "serviceNeeded", "cityArea", "preferredTiming", "message", "consentContact", "consentMarketing"];

  function newSubmissionId() {
    var bytes = new Uint8Array(16);
    var out = "";
    var i;
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    for (i = 0; i < 16; i++) out += (bytes[i] + 256).toString(16).slice(1);
    return out;
  }

  function answersOf(action, payload) {
    var out = [];
    var k;
    if (action === "quote") {
      var a = payload.answers || {};
      var keys = Object.keys(a).sort();
      out.push(payload.intakePreset || "");
      for (k = 0; k < keys.length; k++) out.push([keys[k], a[keys[k]]]);
    } else {
      for (k = 0; k < CONTACT_FIELDS.length; k++) out.push(payload[CONTACT_FIELDS[k]] || "");
    }
    return JSON.stringify(out);
  }

  // Only a fingerprint is kept in session storage, never the answers themselves.
  function fingerprint(s) {
    var h1 = 0x811c9dc5, h2 = 0x1b873593;
    for (var i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193);
      h2 = Math.imul(h2 ^ s.charCodeAt(i), 0x5bd1e995);
    }
    return (h1 >>> 0).toString(16) + "-" + (h2 >>> 0).toString(16) + "-" + s.length;
  }

  function pendingStore(action) {
    var key = "sparklean_pending_" + action;
    var mem = null;
    return {
      get: function () {
        if (mem) return mem;
        try { mem = JSON.parse(window.sessionStorage.getItem(key) || "null"); } catch (e) { mem = null; }
        return mem;
      },
      set: function (v) {
        mem = v;
        try {
          if (v) window.sessionStorage.setItem(key, JSON.stringify({ id: v.id, print: v.print, at: v.at }));
          else window.sessionStorage.removeItem(key);
        } catch (e) { /* private mode */ }
      }
    };
  }

  function create(host, action) {
    var state = "idle"; // idle | off | loading | ready | failed
    var widget = null;
    var token = "";
    var issued = 0;
    var interactive = false;
    var waiters = [];
    var started = Date.now();
    var pending = pendingStore(action);

    host.innerHTML = "";
    var note = document.createElement("p");
    note.setAttribute("role", "status");
    note.style.cssText = "margin:12px 0 8px;font-size:15px;line-height:1.5;color:#f4f0e8;font-family:inherit;";
    note.hidden = true;
    note.textContent = "One quick step: please check the box below to confirm you're a person.";
    var box = document.createElement("div");
    host.appendChild(note);
    host.appendChild(box);

    function settle(result) {
      var list = waiters;
      waiters = [];
      list.forEach(function (w) { w(result); });
    }
    function setInteractive(on) {
      interactive = on;
      note.hidden = !on;
      box.style.margin = on ? "0 0 12px" : "0";
      if (on) {
        try { host.scrollIntoView({ block: "nearest" }); } catch (e) { /* ignore */ }
      }
    }
    function fail() {
      state = "failed";
      token = "";
      setInteractive(false);
      settle({ unavailable: true });
    }

    function start() {
      if (state !== "idle" && state !== "failed") return;
      state = "loading";
      loadConfig().then(function (key) {
        if (key === null) return fail();
        if (!key) { state = "off"; return settle({}); }
        return loadApi().then(function (api) {
          if (widget !== null) {
            api.reset(widget);
            return;
          }
          widget = api.render(box, {
            sitekey: key,
            action: action,
            theme: "dark",
            size: host.clientWidth && host.clientWidth < 300 ? "compact" : "flexible",
            appearance: "interaction-only",
            "refresh-expired": "auto",
            "refresh-timeout": "auto",
            "response-field": false,
            callback: function (t) {
              token = t;
              issued = Date.now();
              state = "ready";
              setInteractive(false);
              settle({ token: t });
            },
            "expired-callback": function () { token = ""; state = "loading"; },
            "timeout-callback": function () { token = ""; state = "loading"; },
            "error-callback": function () { fail(); return true; },
            "unsupported-callback": fail,
            "before-interactive-callback": function () { setInteractive(true); },
            "after-interactive-callback": function () { setInteractive(false); }
          });
        });
      }).catch(fail);
    }

    function reset() {
      token = "";
      if (widget !== null && window.turnstile) {
        state = "loading";
        try { window.turnstile.reset(widget); } catch (e) { fail(); }
      } else if (state !== "off" && state !== "loading") {
        start();
      }
    }

    function getToken() {
      if (state === "off") return Promise.resolve({});
      if (token && Date.now() - issued > TOKEN_MAX_AGE) reset();
      if (token) return Promise.resolve({ token: token });
      if (state === "idle" || state === "failed") start();
      return new Promise(function (resolve) {
        var done = false;
        var waited = 0;
        var finish = function (r) {
          if (done) return;
          done = true;
          clearInterval(timer);
          resolve(r);
        };
        // Give people all the time they need while the checkbox is showing.
        var timer = setInterval(function () {
          if (interactive) return;
          waited += 500;
          if (waited >= 15000) finish({ unavailable: true });
        }, 500);
        waiters.push(finish);
      });
    }

    function post(url, payload) {
      return fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload)
      }).then(readJson);
    }

    function attempt(url, payload, tries) {
      return getToken().then(function (v) {
        var body = {};
        for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
        body.elapsedMs = Date.now() - started;
        if (v.token) body.turnstileToken = v.token;
        if (v.unavailable) body.turnstileUnavailable = true;
        token = ""; // Each token works once.
        return post(url, body).then(function (res) {
          var code = res.j.code;
          if (res.ok) return res;
          if (code === "VERIFY_RETRY" && tries.verify < 1) {
            tries.verify++;
            if (state === "off") { configPromise = null; state = "idle"; }
            reset();
            return attempt(url, payload, tries);
          }
          if (code === "IDEMPOTENCY_IN_FLIGHT" && tries.wait < 3) {
            tries.wait++;
            reset();
            return new Promise(function (r) { setTimeout(r, 2000); }).then(function () { return attempt(url, payload, tries); });
          }
          reset();
          return res;
        }, function (err) {
          reset();
          if (tries.net < 1) {
            tries.net++;
            return new Promise(function (r) { setTimeout(r, 1500); }).then(function () { return attempt(url, payload, tries); });
          }
          throw err;
        });
      });
    }

    return {
      start: start,
      restart: function () {
        started = Date.now();
        if (state === "loading" && widget !== null && !token) return;
        if (state === "idle" || state === "failed") start();
        else if (state === "ready" && !token) reset();
      },
      submit: function (url, payload) {
        var print = fingerprint(answersOf(action, payload));
        var p = pending.get();
        if (!p || p.print !== print || Date.now() - p.at > PENDING_MAX_AGE) p = { id: newSubmissionId(), print: print, at: Date.now() };
        if (!p.payload) {
          p.payload = JSON.parse(JSON.stringify(payload));
          p.payload.submissionId = p.id;
        }
        pending.set(p);
        return attempt(url, p.payload, { verify: 0, wait: 0, net: 0 }).then(function (res) {
          if ((res.ok && res.j.ok) || res.status === 409) pending.set(null);
          if (res.status === 429 && !res.j.error) {
            res.j = { code: "RATE_LIMITED", error: "We've received several requests from your connection. Please wait a few minutes and try again, or call us at " + PHONE + "." };
          } else if (res.status === 429) {
            res.j.code = "RATE_LIMITED";
          }
          if (!res.ok && PUBLIC_CODES[res.j.code] && res.j.error) res.publicMessage = String(res.j.error);
          return res;
        });
      }
    };
  }

  window.SparkleanLeadGuard = { create: create };
})();
