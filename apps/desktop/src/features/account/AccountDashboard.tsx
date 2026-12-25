"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AccountLicensesPayload } from "./accountApi";
import { licenseApiUrl } from "./accountApi";

function formatDate(value: string | null) {
  if (!value) {
    return "-";
  }
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(value));
}

export function AccountDashboard() {
  const [payload, setPayload] = useState<AccountLicensesPayload | null>(null);
  const [status, setStatus] = useState("正在加载许可证...");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch(`${licenseApiUrl}/v1/account/licenses`, {
          credentials: "include"
        });
        const data = (await response.json()) as AccountLicensesPayload | { error?: string };
        if (cancelled) {
          return;
        }
        if (!response.ok) {
          setStatus("请先登录后查看许可证。");
          return;
        }
        setPayload(data as AccountLicensesPayload);
        setStatus("");
      } catch {
        if (!cancelled) {
          setStatus("许可证加载失败，请稍后重试。");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="public-page min-h-screen bg-[#101014] px-5 py-8 text-white md:px-10">
      <div className="mx-auto grid max-w-5xl gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div className="grid gap-2">
            <Link className="text-sm text-[#7fc7a6] hover:text-[#96d9ba]" href="/pricing">
              Nerva Input
            </Link>
            <h1 className="text-3xl font-semibold tracking-normal">许可证</h1>
            <p className="text-sm leading-6 text-white/58">
              {payload?.user.email ?? "登录后可以查看当前账户名下的许可证。"}
            </p>
          </div>
          <Link
            className="rounded-md border border-white/12 px-4 py-2 text-sm text-white/72 hover:bg-white/10"
            href="/login"
          >
            邮箱登录
          </Link>
        </header>

        {status ? (
          <section className="grid gap-4 rounded-md border border-white/10 bg-white/[0.045] p-5">
            <div className="text-sm leading-6 text-white/62">{status}</div>
            <Link
              className="w-fit rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
              href="/login"
            >
              登录
            </Link>
          </section>
        ) : null}

        {payload ? (
          <section className="grid gap-3">
            {payload.licenses.length === 0 ? (
              <div className="rounded-md border border-white/10 bg-white/[0.045] p-5 text-sm leading-6 text-white/58">
                当前账户还没有许可证。微信付款审核通过后，许可证会自动出现在这里。
              </div>
            ) : (
              payload.licenses.map((license) => (
                <article
                  className="grid gap-4 rounded-md border border-white/10 bg-white/[0.045] p-5 md:grid-cols-[1fr_auto]"
                  key={license.id}
                >
                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-white px-2 py-1 text-xs font-semibold uppercase text-black">
                        {license.plan}
                      </span>
                      <span className="rounded-md border border-white/12 px-2 py-1 text-xs text-white/65">
                        {license.status}
                      </span>
                    </div>
                    <code className="break-all rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-[#bde7ff]">
                      {license.id}
                    </code>
                    <div className="text-sm leading-6 text-white/55">{license.note ?? "Nerva Input license"}</div>
                  </div>
                  <dl className="grid min-w-44 gap-2 text-sm text-white/62">
                    <div className="flex justify-between gap-4">
                      <dt>设备数</dt>
                      <dd>{license.max_machines}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt>创建</dt>
                      <dd>{formatDate(license.created_at)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt>到期</dt>
                      <dd>{formatDate(license.expires_at)}</dd>
                    </div>
                  </dl>
                </article>
              ))
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}

