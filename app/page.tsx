import { LiquidGlass } from "@/components/liquid-glass";

// Foundation smoke-test screen. Proves the LiquidGlass primitive + tokens +
// dark theme render before the real studio screen is built from Figma 323-4.
export default function Home() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center gap-6 overflow-hidden p-6">
      {/* placeholder reactive-gradient backdrop so the glass has something to refract */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(120% 80% at 30% 20%, #1a62ff55 0%, transparent 60%), radial-gradient(120% 80% at 80% 90%, #ff434355 0%, transparent 55%), #050505",
        }}
      />

      <h1 className="text-center text-2xl font-semibold tracking-tight">
        WAVstract — Next.js foundation
      </h1>
      <p className="max-w-sm text-center text-sm text-[var(--white-50)]">
        LiquidGlass primitive + glass tokens are live. The studio screen gets
        built from Figma next.
      </p>

      <div className="flex items-center gap-4">
        <LiquidGlass radius={20} className="grid h-14 w-14 place-items-center text-sm">
          ▶
        </LiquidGlass>
        <LiquidGlass
          as="button"
          radius={34}
          className="px-6 py-4 text-sm font-medium"
          style={{ ["--glass-fill" as string]: "var(--accent)" }}
        >
          Extract audio
        </LiquidGlass>
      </div>

      <LiquidGlass radius={34} className="h-40 w-full max-w-sm p-5">
        <span className="text-sm text-[var(--white-80)]">Timeline card</span>
      </LiquidGlass>
    </main>
  );
}
