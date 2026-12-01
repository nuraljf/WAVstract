import { StudioProvider } from "@/lib/use-studio";
import { StudioScreen } from "@/components/studio/StudioScreen";

export default function Home() {
  return (
    <StudioProvider>
      <StudioScreen />
    </StudioProvider>
  );
}
