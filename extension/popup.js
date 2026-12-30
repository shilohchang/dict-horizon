const countEl = document.getElementById("count");
const metaEl = document.getElementById("meta");
const apiBaseEl = document.getElementById("apiBase");
const usernameEl = document.getElementById("username");
const passwordEl = document.getElementById("password");
const syncBtn = document.getElementById("syncBtn");
const clearBtn = document.getElementById("clearBtn");
const statusMsg = document.getElementById("statusMsg");

function showMsg(text, ok) {
  statusMsg.textContent = text;
  statusMsg.className = `msg ${ok ? "ok" : "err"}`;
}

async function refreshState() {
  const store = await chrome.storage.local.get([
    "dict4_capture_meta",
    "horizon_api_base",
    "horizon_username",
  ]);
  const meta = store.dict4_capture_meta;
  if (meta && (meta.count > 0 || meta.detailCount > 0)) {
    countEl.textContent = `${meta.count || 0} 条项目 · ${meta.detailCount || 0} 条详情`;
    metaEl.textContent = `最近捕获：${new Date(meta.updatedAt).toLocaleTimeString()}（点开项目详情会自动累加）`;
  } else {
    countEl.textContent = "0 条";
    metaEl.textContent = "请先在 DICT4.0 刷新项目列表或点开项目详情";
  }
  if (store.horizon_api_base) apiBaseEl.value = store.horizon_api_base;
  if (store.horizon_username) usernameEl.value = store.horizon_username;
}

syncBtn.addEventListener("click", async () => {
  const apiBase = apiBaseEl.value.trim().replace(/\/$/, "");
  const username = usernameEl.value.trim();
  const password = passwordEl.value;

  syncBtn.disabled = true;
  syncBtn.textContent = "正在同步...";
  statusMsg.className = "msg";

  try {
    await chrome.storage.local.set({
      horizon_api_base: apiBase,
      horizon_username: username,
    });

    const loginResp = await fetch(`${apiBase}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const loginBody = await loginResp.json().catch(() => ({}));
    if (!loginResp.ok || !loginBody?.data?.access_token) {
      throw new Error(loginBody?.detail || "登录 DICT 远见视界失败，请检查账号密码");
    }

    const token = loginBody.data.access_token;
    const result = await chrome.runtime.sendMessage({
      type: "SYNC_TO_HORIZON",
      apiBase,
      token,
    });

    if (!result?.ok) {
      throw new Error(result?.error || "同步失败");
    }

    showMsg(result.data?.summary || "同步成功！请返回 DICT 远见视界查看最新数据。", true);
  } catch (err) {
    showMsg(err?.message || "同步失败", false);
  } finally {
    syncBtn.disabled = false;
    syncBtn.textContent = "一键上传至远见视界";
  }
});

clearBtn.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CAPTURED" });
  statusMsg.className = "msg";
  await refreshState();
});

refreshState();
