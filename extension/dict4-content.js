// 将原 DICT4.0 页面被动捕获的项目列表及详情数据转发至插件后台缓存
window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  if (!event.data || event.data.source !== "DICT4_PAGE_HOOK") return;

  if (event.data.kind === "list" && Array.isArray(event.data.list)) {
    chrome.runtime.sendMessage({
      type: "DICT4_CAPTURED_LIST",
      total: event.data.total || event.data.list.length,
      list: event.data.list,
    });
    return;
  }

  if (
    ["title", "process", "nodes"].includes(event.data.kind) &&
    event.data.uniqueProjectInstId
  ) {
    chrome.runtime.sendMessage({
      type: "DICT4_CAPTURED_DETAIL",
      kind: event.data.kind,
      uniqueProjectInstId: String(event.data.uniqueProjectInstId),
      payload: event.data.payload,
    });
  }
});
