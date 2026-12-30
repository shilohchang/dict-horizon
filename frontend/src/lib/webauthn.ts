"use client";

import { api, AuthUser } from "@/lib/api";

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials !== "undefined" &&
    typeof navigator.credentials.create === "function"
  );
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** 调用浏览器原生 WebAuthn（Windows Hello / 生物识别 / 安全密钥）注册并绑定本机 Passkey */
export async function registerPasskeyWithBrowser(deviceLabel: string) {
  if (!isWebAuthnSupported()) {
    throw new Error("当前浏览器或页面环境不支持 Passkey（需在 localhost 或 HTTPS 下使用现代浏览器）");
  }

  const optRes = await api.passkeyRegisterOptions();
  const opts = optRes.data;

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(opts.challenge),
    rp: opts.rp,
    user: {
      id: base64UrlToUint8Array(opts.user.id),
      name: opts.user.name,
      displayName: opts.user.displayName,
    },
    pubKeyCredParams: opts.pubKeyCredParams,
    timeout: opts.timeout,
    attestation: opts.attestation,
    authenticatorSelection: opts.authenticatorSelection,
    excludeCredentials: (opts.excludeCredentials || []).map((c) => ({
      id: base64UrlToUint8Array(c.id),
      type: "public-key",
      transports: c.transports as AuthenticatorTransport[] | undefined,
    })),
  };

  let cred: Credential | null = null;
  try {
    cred = await navigator.credentials.create({ publicKey });
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      throw new Error("已取消 Passkey 绑定或验证超时");
    }
    if (err instanceof DOMException && err.name === "InvalidStateError") {
      throw new Error("当前设备已绑定过此账号的 Passkey");
    }
    throw new Error(err instanceof Error ? err.message : "调用本机 Passkey 验证失败");
  }

  if (!cred || !(cred instanceof PublicKeyCredential)) {
    throw new Error("未获取到有效的 Passkey 凭证");
  }

  const resp = cred.response as AuthenticatorAttestationResponse & {
    getTransports?: () => string[];
    getPublicKey?: () => ArrayBuffer | null;
  };
  const pubKeyBuf = typeof resp.getPublicKey === "function" ? resp.getPublicKey() : null;
  const transports = typeof resp.getTransports === "function" ? resp.getTransports() : [];

  return await api.passkeyRegisterVerify({
    credential_id: cred.id,
    client_data_json: arrayBufferToBase64Url(resp.clientDataJSON),
    attestation_object: arrayBufferToBase64Url(resp.attestationObject),
    public_key_b64: pubKeyBuf ? arrayBufferToBase64Url(pubKeyBuf) : "",
    transports,
    device_label: deviceLabel.trim() || "本机 Passkey",
  });
}

/** 调用浏览器原生 WebAuthn 使用已绑定的 Passkey 完成免密登录 */
export async function loginWithPasskeyBrowser(
  username: string
): Promise<{ access_token: string; user: AuthUser }> {
  if (!isWebAuthnSupported()) {
    throw new Error("当前浏览器或页面环境不支持 Passkey 登录");
  }

  const optRes = await api.passkeyLoginOptions(username);
  const opts = optRes.data;

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(opts.challenge),
    rpId: opts.rpId,
    timeout: opts.timeout,
    userVerification: opts.userVerification,
    allowCredentials: (opts.allowCredentials || []).map((c) => ({
      id: base64UrlToUint8Array(c.id),
      type: "public-key",
      transports: c.transports as AuthenticatorTransport[] | undefined,
    })),
  };

  let cred: Credential | null = null;
  try {
    cred = await navigator.credentials.get({ publicKey });
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      throw new Error("已取消 Passkey 验证或未找到匹配的本机密钥");
    }
    throw new Error(err instanceof Error ? err.message : "调用本机 Passkey 登录失败");
  }

  if (!cred || !(cred instanceof PublicKeyCredential)) {
    throw new Error("未获取到有效的 Passkey 断言");
  }

  const resp = cred.response as AuthenticatorAssertionResponse;
  const verifyRes = await api.passkeyLoginVerify({
    username,
    credential_id: cred.id,
    client_data_json: arrayBufferToBase64Url(resp.clientDataJSON),
    authenticator_data: arrayBufferToBase64Url(resp.authenticatorData),
    signature: arrayBufferToBase64Url(resp.signature),
  });

  return {
    access_token: verifyRes.data.access_token,
    user: verifyRes.data.user,
  };
}
