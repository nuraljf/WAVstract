// Demo route for the Dark Default Button (Figma 1-139). Mirrors the Figma frame:
// the two button variants over the studio backdrop so the glass has something
// real to refract.

import { DarkButton } from "@/components/studio";

export default function DarkButtonPage() {
  return (
    <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-[402px] flex-col items-center justify-center gap-[40px] overflow-hidden">
      {/* backdrop — dark base + photo on top, same pattern as StudioScreen */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[#272727]">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url(/studio-bg.jpg)" }}
        />
      </div>

      <DarkButton variant="glass">Dark Default Button</DarkButton>
      <DarkButton variant="solid">Dark Default Button</DarkButton>
    </div>
  );
}
