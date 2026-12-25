"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { licenseApiUrl } from "./accountApi";

export function LoginVerify() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [status, setStatus] = useState("正在验证登录链接...");
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function verify() {
      if (!token) {
        setStatus("登录链接缺少 token。");
        return;
      }
      try {
        const response = await fetch(`${licenseApiUrl}/v1/auth/verify`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token })
        });
        const payload = (await response.json()) as { user?: { email: string }; error?: string };
        if (cancelled) {
          return;
        }
        if (!response.ok) {
          setStatus(payload.error === "invalid_or_expired_token" ? "登录链接已失效，请重新发送。" : "登录验证失败。");
          return;
        }
        setVerified(true);
        setStatus(`已登录：${payload.user?.email ?? ""}`);
      } catch {
        if (!cancelled) {
          setStatus("登录验证失败，请稍后重试。");
        }
      }
    }

    void verify();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <main className="public-page min-h-screen bg-[#101014] px-5 py-8 text-white md:px-10">
      <div className="mx-auto grid max-w-md gap-6">
        <header className="grid gap-2 border-b border-white/10 pb-5">
          <Link className="text-sm text-[#7fc7a6] hover:text-[#96d9ba]" href="/pricing">
            Nerva Input
          </Link>
          <h1 className="text-3xl font-semibold tracking-normal">验证登录</h1>
        </header>
        <section className="grid gap-4 rounded-md border border-white/10 bg-white/[0.045] p-5">
          <div className="text-sm leading-6 text-white/62">{status}</div>
          <Link
            className="rounded-md bg-white px-4 py-2 text-center text-sm font-medium text-black hover:bg-white/90"
            href={verified ? "/account" : "/login"}
          >
            {verified ? "查看许可证" : "重新登录"}
          </Link>
        </section>
      </div>
    </main>
  );
}

