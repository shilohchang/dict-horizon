// 向 DICT 远见视界前端宣告插件已安装，并监听同步完成事件
(function announceExtension() {
  const version = "1.1.0";
  const markReady = () => {
    try {
      document.documentElement.setAttribute("data-dict-horizon-ext", version);
      window.dispatchEvent(
        new CustomEvent("dict-horizon-ext-ready", { detail: { version } })
      );
    } catch {
      // ignore
    }
  };

  markReady();
  document.addEventListener("DOMContentLoaded", markReady);

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.type === "DICT_HORIZON_PING_EXT") {
      markReady();
    }
  });
})();
