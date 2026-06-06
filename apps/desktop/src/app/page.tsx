import Link from "next/link";

export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#111116] px-8 text-white">
      <section className="w-full max-w-xl">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.22em] text-white/40">
          Best Input
        </p>
        <h1 className="text-3xl font-semibold tracking-normal">Desktop shell</h1>
        <p className="mt-4 text-base leading-7 text-white/60">
          Electron and Next.js renderer shell for the Flow Bar companion.
        </p>
        <div className="mt-8 flex gap-3">
          <Link
            className="rounded-md border border-white/15 px-4 py-2 text-sm text-white/80 hover:bg-white/10"
            href="/dev/prototype"
          >
            Open prototype
          </Link>
          <Link
            className="rounded-md border border-white/15 px-4 py-2 text-sm text-white/80 hover:bg-white/10"
            href="/overlay/flow"
          >
            Open overlay route
          </Link>
        </div>
      </section>
    </main>
  );
}
