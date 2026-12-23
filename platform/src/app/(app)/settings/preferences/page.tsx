import PreferencesPanel from "@/components/PreferencesPanel";
import PasswordPanel from "@/components/PasswordPanel";
import MfaPanel from "@/components/MfaPanel";

export default function PreferencesPage() {
  return (
    <div className="space-y-10">
      <PreferencesPanel />
      <PasswordPanel />
      <MfaPanel />
    </div>
  );
}
