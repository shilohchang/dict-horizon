const STORAGE_ITEMS_KEY = "dict4_captured_items";
const STORAGE_DETAILS_KEY = "dict4_captured_details";
const STORAGE_META_KEY = "dict4_capture_meta";

async function updateBadge(count) {
  try {
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
  } catch {
    // ignore
  }
}

async function saveMeta(itemsMap, detailsMap, remoteTotal) {
  const count = Object.keys(itemsMap).length;
  const detailCount = Object.keys(detailsMap).length;
  await chrome.storage.local.set({
    [STORAGE_ITEMS_KEY]: itemsMap,
    [STORAGE_DETAILS_KEY]: detailsMap,
    [STORAGE_META_KEY]: {
      count,
      detailCount,
      remoteTotal: remoteTotal || count,
      updatedAt: new Date().toISOString(),
    },
  });
  await updateBadge(count || detailCount);
  return { count, detailCount };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "DICT4_CAPTURED_LIST") {
    (async () => {
      const store = await chrome.storage.local.get([
        STORAGE_ITEMS_KEY,
        STORAGE_DETAILS_KEY,
      ]);
      const itemsMap = store[STORAGE_ITEMS_KEY] || {};
      const detailsMap = store[STORAGE_DETAILS_KEY] || {};

      for (const item of message.list || []) {
        const key =
          item.uniqueProjectInstId ||
          item.projectCode ||
          item.oppCode ||
          `${item.custCode || ""}_${item.projectName || ""}`;
        if (key) {
          itemsMap[String(key)] = item;
        }
      }

      const meta = await saveMeta(itemsMap, detailsMap, message.total);
      sendResponse({ ok: true, ...meta });
    })();
    return true;
  }

  if (message.type === "DICT4_CAPTURED_DETAIL") {
    (async () => {
      const store = await chrome.storage.local.get([
        STORAGE_ITEMS_KEY,
        STORAGE_DETAILS_KEY,
        STORAGE_META_KEY,
      ]);
      const itemsMap = store[STORAGE_ITEMS_KEY] || {};
      const detailsMap = store[STORAGE_DETAILS_KEY] || {};
      const uid = String(message.uniqueProjectInstId);

      const current = detailsMap[uid] || { uniqueProjectInstId: uid };
      if (message.kind === "title") current.title_info = message.payload;
      if (message.kind === "process") current.process_info = message.payload;
      if (message.kind === "nodes") current.nodes_info = message.payload;
      current.updatedAt = new Date().toISOString();
      detailsMap[uid] = current;

      const meta = await saveMeta(
        itemsMap,
        detailsMap,
        store[STORAGE_META_KEY]?.remoteTotal
      );
      sendResponse({ ok: true, ...meta });
    })();
    return true;
  }

  if (message.type === "SYNC_TO_HORIZON") {
    (async () => {
      try {
        const { apiBase, token } = message;
        const store = await chrome.storage.local.get([
          STORAGE_ITEMS_KEY,
          STORAGE_DETAILS_KEY,
        ]);
        const items = Object.values(store[STORAGE_ITEMS_KEY] || {});
        const details = store[STORAGE_DETAILS_KEY] || {};
        if (items.length === 0 && Object.keys(details).length === 0) {
          sendResponse({
            ok: false,
            error: "当前未捕获到项目或详情数据，请先在 DICT4.0 刷新项目列表或打开项目详情。",
          });
          return;
        }

        const resp = await fetch(
          `${apiBase.replace(/\/$/, "")}/api/v1/integrations/dict-sync/import`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              list: items,
              details,
              source_label: "DICT4.0浏览器插件 v1.1.0",
            }),
          }
        );

        const body = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          sendResponse({
            ok: false,
            error: body.detail || `同步失败 (${resp.status})`,
          });
          return;
        }

        sendResponse({ ok: true, data: body.data });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || "无法连接到 DICT 远见视界后端",
        });
      }
    })();
    return true;
  }

  if (message.type === "CLEAR_CAPTURED") {
    (async () => {
      await chrome.storage.local.remove([
        STORAGE_ITEMS_KEY,
        STORAGE_DETAILS_KEY,
        STORAGE_META_KEY,
      ]);
      await updateBadge(0);
      sendResponse({ ok: true });
    })();
    return true;
  }
});
