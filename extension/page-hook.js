// 在原 DICT4.0 页面（含嵌套 iframe）主世界被动监听项目列表与 3 个详情接口，不篡改原请求与签名
(function hookDict4Responses() {
  if (window.__DICT4_HOOK_INSTALLED__) return;
  window.__DICT4_HOOK_INSTALLED__ = true;

  function classifyEndpoint(url) {
    if (!url) return null;
    const s = String(url);
    if (s.includes("PubProjectInfoController/queryPageList")) return "list";
    if (s.includes("OppInfoController/getOppInfoByOppIdForTitle")) return "title";
    if (s.includes("SceneController/getScenarioProcessInformation")) return "process";
    if (s.includes("scene/node/page/mapByUniqueId")) return "nodes";
    if (s.includes("queryPageList")) return "list";
    return null;
  }

  function extractUniqueId(url, reqBody, respPayload) {
    try {
      const m = String(url || "").match(/[?&]uniqueProjectInstId=([^&#]+)/);
      if (m && m[1]) return decodeURIComponent(m[1]);
    } catch {
      // ignore
    }
    try {
      if (typeof reqBody === "string" && reqBody.trim().startsWith("{")) {
        const parsed = JSON.parse(reqBody);
        if (parsed?.uniqueProjectInstId) return String(parsed.uniqueProjectInstId);
      }
    } catch {
      // ignore
    }
    try {
      if (respPayload && typeof respPayload === "object") {
        const direct =
          respPayload.uniqueProjectInstId ||
          respPayload.data?.uniqueProjectInstId ||
          respPayload.result?.uniqueProjectInstId;
        if (direct) return String(direct);
      }
    } catch {
      // ignore
    }
    return "";
  }

  function extractList(payload) {
    if (!payload || typeof payload !== "object") return null;
    if (Array.isArray(payload.list)) {
      return { total: payload.total || payload.list.length, list: payload.list };
    }
    if (payload.data && Array.isArray(payload.data.list)) {
      return {
        total: payload.data.total || payload.data.list.length,
        list: payload.data.list,
      };
    }
    if (payload.result && Array.isArray(payload.result.list)) {
      return {
        total: payload.result.total || payload.result.list.length,
        list: payload.result.list,
      };
    }
    return null;
  }

  function handleCaptured(kind, url, reqBody, payload) {
    try {
      if (!payload || typeof payload !== "object") return;
      if (kind === "list") {
        const extracted = extractList(payload);
        if (!extracted || extracted.list.length === 0) return;
        const first = extracted.list[0];
        if (
          !first ||
          typeof first !== "object" ||
          !(
            "projectName" in first ||
            "oppName" in first ||
            "oppCode" in first ||
            "custCode" in first
          )
        ) {
          return;
        }
        window.postMessage(
          {
            source: "DICT4_PAGE_HOOK",
            kind: "list",
            total: extracted.total,
            list: extracted.list,
          },
          "*"
        );
        return;
      }

      const uniqueId = extractUniqueId(url, reqBody, payload);
      if (!uniqueId) return;
      window.postMessage(
        {
          source: "DICT4_PAGE_HOOK",
          kind,
          uniqueProjectInstId: uniqueId,
          payload,
        },
        "*"
      );
    } catch {
      // ignore
    }
  }

  // 1. 被动监听 fetch
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (...args) {
      const resp = await origFetch.apply(this, args);
      try {
        const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
        const kind = classifyEndpoint(url);
        if (kind) {
          const reqBody = args[1]?.body || null;
          resp
            .clone()
            .json()
            .then((data) => handleCaptured(kind, url, reqBody, data))
            .catch(() => {});
        }
      } catch {
        // ignore
      }
      return resp;
    };
  }

  // 2. 被动监听 XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__dict4Url = typeof url === "string" ? url : String(url || "");
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body, ...rest) {
    this.__dict4ReqBody = typeof body === "string" ? body : null;
    this.addEventListener("load", function () {
      try {
        const kind = classifyEndpoint(this.__dict4Url);
        if (!kind) return;
        let parsed = null;
        if (this.responseType === "json" && this.response) {
          parsed = this.response;
        } else if (
          (!this.responseType || this.responseType === "text") &&
          this.responseText
        ) {
          parsed = JSON.parse(this.responseText);
        }
        if (parsed) {
          handleCaptured(kind, this.__dict4Url, this.__dict4ReqBody, parsed);
        }
      } catch {
        // ignore
      }
    });
    return origSend.call(this, body, ...rest);
  };
})();
