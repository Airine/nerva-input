"use client";

import Link from "next/link";
import { useState } from "react";
import { licenseApiUrl } from "./accountApi";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("输入邮箱后，我们会发送一次性登录链接。");
  const [busy, setBusy] = useState(false);

  const requestLogin = async () => {
    if (!email.trim()) {
      setStatus("请先填写邮箱。");
      return;
    }
    setBusy(true);
    setStatus("正在发送登录邮件...");
    try {
      const response = await fetch(`${licenseApiUrl}/v1/auth/request-login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() })
      });
      const payload = (await response.json()) as { status?: string; error?: string };
      if (!response.ok) {
        setStatus(payload.error === "email_not_configured" ? "邮件服务还未配置，请先联系人工客服。" : "登录邮件发送失败。");
        return;
      }
      setStatus("登录链接已发送，请打开邮件完成登录。");
    } catch {
      setStatus("登录邮件发送失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="public-page min-h-screen bg-[#101014] px-5 py-8 text-white md:px-10">
      <div className="mx-auto grid max-w-md gap-6">
        <header className="grid gap-2 border-b border-white/10 pb-5">
          <Link className="text-sm text-[#7fc7a6] hover:text-[#96d9ba]" href="/pricing">
            Nerva Input
          </Link>
          <h1 className="text-3xl font-semibold tracking-normal">登录账户</h1>
          <p className="text-sm leading-6 text-white/58">登录后可以像 API key 一样查看已发放的许可证。</p>
        </header>

        <section className="grid gap-4 rounded-md border border-white/10 bg-white/[0.045] p-5">
          <label className="grid gap-2">
            <span className="text-sm text-white/65">邮箱</span>
            <input
              className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none"
              onChange={(event) => setEmail(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void requestLogin();
                }
              }}
              placeholder="you@example.com"
              type="email"
              value={email}
            />
          </label>
          <button
            className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            onClick={() => void requestLogin()}
            type="button"
          >
            发送登录链接
          </button>
          <div className="text-sm leading-6 text-white/55">{status}</div>
        </section>
      </div>
    </main>
  );
}

