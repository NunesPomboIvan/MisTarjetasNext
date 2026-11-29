import { SecurityClient } from "./security-client";
import { SectionHeader } from "@/components/shared/section-header";

export const metadata = { title: "Privacidad y seguridad" };

export default function SecurityPage() {
  return (
    <div className="space-y-5">
      <SectionHeader title="Privacidad y seguridad" />
      <SecurityClient />
    </div>
  );
}
