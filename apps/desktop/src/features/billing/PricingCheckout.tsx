"use client";

import Link from "next/link";
import { useState } from "react";

const licenseApiUrl =
  process.env.NEXT_PUBLIC_NERVA_LICENSE_API_URL ?? "https://licensing.example.com";
const paymentProvider =
  process.env.NEXT_PUBLIC_NERVA_PAYMENT_PROVIDER ?? "wechat_manual";
const wechatQrImageUrl = process.env.NEXT_PUBLIC_NERVA_WECHAT_QR_IMAGE_URL ?? "";
const supportContactValue = process.env.NEXT_PUBLIC_NERVA_SUPPORT_CONTACT ?? "";

const plans = [
  {
    name: "License",
    price: "¥199",
    cadence: "perpetual",
    summary: "本地输入增强 + 自带 DeepSeek Key",
    features: ["1 台设备激活", "Rime baseline 和本地 Flow", "BYOK DeepSeek", "适合先买断试用"]
  },
  {
    name: "Subscription",
    price: "¥29",
    cadence: "monthly",
    summary: "内置 DeepSeek proxy + 持续更新",
    features: ["1 台设备激活", "托管 DeepSeek rewrite", "后台可续期/换机", "适合日常高频使用"]
  }
];

export function PricingCheckout() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState(
    paymentProvider === "stripe"
      ? "License is offline + BYOK. Subscription includes hosted DeepSeek rewrite."
      : "微信付款后人工发货；请在付款备注里写邮箱或微信名。"
  );
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportPlan, setSupportPlan] = useState("subscription");
  const [supportEmail, setSupportEmail] = useState("");
  const [supportContact, setSupportContact] = useState("");
  const [supportAmount, setSupportAmount] = useState("29");
  const [supportNote, setSupportNote] = useState("");
  const [supportFile, setSupportFile] = useState<File | null>(null);
  const [supportStatus, setSupportStatus] = useState("上传付款截图后，我们会人工审核并发放 license key。");

  const startCheckout = async () => {
    setStatus("Creating Stripe Checkout session");
    try {
      const origin = window.location.origin;
      const response = await fetch(`${licenseApiUrl}/v1/billing/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          success_url: `${origin}/checkout/success`,
          cancel_url: `${origin}/pricing`
        })
      });
      const payload = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !payload.url) {
        setStatus(payload.error ?? "Checkout failed");
        return;
      }
      window.location.href = payload.url;
    } catch {
      setStatus("Checkout failed");
    }
  };

  const submitPaymentScreenshot = async () => {
    if (!supportEmail.trim() || !supportFile) {
      setSupportStatus("请填写邮箱并上传付款截图。");
      return;
    }
    setSupportStatus("正在提交付款信息...");
    const form = new FormData();
    form.set("email", supportEmail.trim());
    form.set("contact", supportContact.trim());
    form.set("plan", supportPlan);
    form.set("amount", supportAmount.trim());
    form.set("note", supportNote.trim());
    form.set("screenshot", supportFile);
    try {
      const response = await fetch(`${licenseApiUrl}/v1/payment-submissions`, {
        method: "POST",
        credentials: "include",
        body: form
      });
      const payload = (await response.json()) as { id?: string; error?: string };
      if (!response.ok || !payload.id) {
        setSupportStatus(payload.error ?? "提交失败，请稍后重试。");
        return;
      }
      setSupportStatus(`已提交，审核编号 ${payload.id.slice(0, 8)}。付款确认后会发放 license key。`);
      setSupportFile(null);
      setSupportNote("");
    } catch {
      setSupportStatus("提交失败，请稍后重试。");
    }
  };

  if (paymentProvider === "stripe") {
    return (
      <section className="public-page grid min-h-screen gap-8 bg-[#101014] px-6 py-12 text-white md:px-12">
        <div className="mx-auto grid w-full max-w-5xl gap-8">
          <header className="grid gap-3">
            <div className="text-sm uppercase tracking-[0.18em] text-white/45">Nerva Input</div>
            <h1 className="text-3xl font-semibold tracking-normal">Pricing</h1>
            <p className="max-w-2xl text-sm leading-6 text-white/55">
              许可证和订阅并行：许可证适合纯离线与 BYOK，订阅适合直接使用内置 DeepSeek 代理。
            </p>
          </header>

          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-md border border-white/10 bg-white/[0.045] p-5">
              <h2 className="text-lg font-semibold">License</h2>
              <div className="mt-2 text-sm text-white/55">Offline + BYOK DeepSeek</div>
              <div className="mt-5 text-3xl font-semibold">Seed</div>
              <ul className="mt-5 grid gap-2 text-sm text-white/65">
                <li>One machine activation</li>
                <li>Rime baseline and local Flow</li>
                <li>Your own DeepSeek API key</li>
              </ul>
            </article>

            <article className="rounded-md border border-white/20 bg-white/[0.08] p-5">
              <h2 className="text-lg font-semibold">Subscription</h2>
              <div className="mt-2 text-sm text-white/55">Hosted DeepSeek proxy included</div>
              <div className="mt-5 text-3xl font-semibold">Stripe</div>
              <label className="mt-5 grid gap-2">
                <span className="text-sm text-white/65">Email</span>
                <input
                  className="rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none"
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  type="email"
                  value={email}
                />
              </label>
              <button
                className="mt-4 rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
                onClick={() => void startCheckout()}
                type="button"
              >
                Start Checkout
              </button>
            </article>
          </div>

          <div className="rounded-md border border-white/10 bg-white/[0.045] p-4 text-sm text-white/55">
            {status}
          </div>
        </div>
      </section>
    );
  }

  if (!wechatQrImageUrl) {
    return (
      <section className="public-page min-h-screen bg-[#101014] px-5 py-16 text-white">
        <div className="mx-auto grid max-w-xl gap-5 rounded-md border border-white/10 p-7">
          <p className="text-sm text-[#7fc7a6]">Nerva Input</p>
          <h1 className="text-2xl font-semibold">暂未开放微信收款</h1>
          <p className="leading-7 text-white/70">
            当前版本没有配置收款码。请勿转账或上传付款截图。已有许可证仍可在桌面端的设置中激活。
          </p>
          <Link className="text-[#7fc7a6] underline" href="/account">查看我的许可证</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="public-page min-h-screen bg-[#101014] px-5 py-8 text-white md:px-10">
      <div className="mx-auto grid w-full max-w-6xl gap-7">
        <header className="grid gap-2 border-b border-white/10 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm uppercase tracking-[0.16em] text-[#7fc7a6]">Nerva Input</div>
            <div className="flex items-center gap-2">
              <Link className="rounded-md border border-white/12 px-3 py-1.5 text-sm text-white/72 hover:bg-white/10" href="/account">
                我的许可证
              </Link>
              <Link className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-black hover:bg-white/90" href="/login">
                邮箱登录
              </Link>
            </div>
          </div>
          <h1 className="text-3xl font-semibold tracking-normal">Pricing</h1>
          <p className="max-w-3xl text-sm leading-6 text-white/58">
            当前先使用微信收款码和人工发货。付款确认后会生成许可证密钥，你可以在桌面端激活；后续迁移到 Stripe 时许可证系统不需要重做。
          </p>
        </header>

        <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
          <div className="grid gap-4 md:grid-cols-2">
            {plans.map((plan) => (
              <article
                className="grid content-start gap-5 rounded-md border border-white/10 bg-white/[0.045] p-5"
                key={plan.name}
              >
                <div>
                  <h2 className="text-lg font-semibold">{plan.name}</h2>
                  <p className="mt-2 min-h-10 text-sm leading-5 text-white/58">{plan.summary}</p>
                </div>
                <div className="flex items-end gap-2">
                  <span className="text-3xl font-semibold">{plan.price}</span>
                  <span className="pb-1 text-sm text-white/45">{plan.cadence}</span>
                </div>
                <ul className="grid gap-2 text-sm text-white/68">
                  {plan.features.map((feature) => (
                    <li className="flex gap-2" key={feature}>
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#7fc7a6]" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <aside className="rounded-md border border-[#7fc7a6]/35 bg-[#11201a] p-5">
            <h2 className="text-lg font-semibold">微信付款</h2>
            <p className="mt-2 text-sm leading-6 text-white/62">
              扫码付款后，在备注里写邮箱或微信名。人工确认后会发放许可证密钥。
            </p>
            <div className="mt-5 grid aspect-square place-items-center rounded-md border border-white/12 bg-white p-3">
              {wechatQrImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- QR URL is operator-configured and may not be in Next image remotePatterns.
                <img
                  alt="Nerva Input WeChat payment QR code"
                  className="h-full w-full object-contain"
                  src={wechatQrImageUrl}
                />
              ) : (
                <div className="grid h-full w-full place-items-center border border-dashed border-black/20 text-center text-sm leading-6 text-black/55">
                  <span>微信收款码</span>
                </div>
              )}
            </div>
            <div className="mt-5 grid gap-2 text-sm text-white/68">
              <div>发货方式：人工生成 license key</div>
              <div>激活方式：桌面端输入 license key</div>
              {supportContactValue && <div>联系邮箱：{supportContactValue}</div>}
            </div>
          </aside>
        </div>

        <div className="rounded-md border border-white/10 bg-white/[0.045] p-4 text-sm leading-6 text-white/58">
          {status}
        </div>
      </div>

      <div className="fixed bottom-5 right-5 z-50 grid justify-items-end gap-3">
        {supportOpen ? (
          <div className="w-[min(360px,calc(100vw-40px))] rounded-md border border-white/12 bg-[#18181d] p-4 shadow-2xl shadow-black/50">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold">付款信息提交</h2>
                <p className="mt-1 text-xs leading-5 text-white/52">上传微信付款截图，后台审核后自动生成许可证。</p>
              </div>
              <button
                className="rounded-md border border-white/10 px-2 py-1 text-xs text-white/65 hover:bg-white/10"
                onClick={() => setSupportOpen(false)}
                type="button"
              >
                Close
              </button>
            </div>
            <div className="mt-4 grid gap-3">
              <label className="grid gap-1.5">
                <span className="text-xs text-white/55">购买计划</span>
                <select
                  className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none"
                  onChange={(event) => {
                    setSupportPlan(event.target.value);
                    setSupportAmount(event.target.value === "license" ? "199" : "29");
                  }}
                  value={supportPlan}
                >
                  <option value="subscription">Subscription ¥29</option>
                  <option value="license">License ¥199</option>
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs text-white/55">邮箱</span>
                <input
                  className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none"
                  onChange={(event) => setSupportEmail(event.target.value)}
                  placeholder="you@example.com"
                  type="email"
                  value={supportEmail}
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs text-white/55">微信或联系方式</span>
                <input
                  className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none"
                  onChange={(event) => setSupportContact(event.target.value)}
                  placeholder="微信名 / 手机 / 其他联系方式"
                  value={supportContact}
                />
              </label>
              <div className="grid grid-cols-[96px_1fr] gap-3">
                <label className="grid gap-1.5">
                  <span className="text-xs text-white/55">金额</span>
                  <input
                    className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none"
                    onChange={(event) => setSupportAmount(event.target.value)}
                    value={supportAmount}
                  />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-xs text-white/55">付款备注</span>
                  <input
                    className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none"
                    onChange={(event) => setSupportNote(event.target.value)}
                    placeholder="付款时间 / 备注名"
                    value={supportNote}
                  />
                </label>
              </div>
              <label className="grid gap-1.5">
                <span className="text-xs text-white/55">付款截图</span>
                <input
                  accept="image/*"
                  className="rounded-md border border-white/10 bg-black/25 px-3 py-2 text-sm text-white file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-sm file:text-black"
                  onChange={(event) => setSupportFile(event.target.files?.[0] ?? null)}
                  type="file"
                />
              </label>
              <button
                className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
                onClick={() => void submitPaymentScreenshot()}
                type="button"
              >
                提交审核
              </button>
              <div className="text-xs leading-5 text-white/52">{supportStatus}</div>
            </div>
          </div>
        ) : null}
        <button
          className="rounded-full bg-[#7fc7a6] px-5 py-3 text-sm font-semibold text-[#07130e] shadow-xl shadow-black/40 hover:bg-[#96d9ba]"
          onClick={() => setSupportOpen((value) => !value)}
          type="button"
        >
          付款客服
        </button>
      </div>
    </section>
  );
}
