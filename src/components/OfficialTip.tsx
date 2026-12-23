import { Smartphone } from "lucide-react";

/** Instagram's own bulk removal. Steps from help.instagram.com/1542122179895279. */
export default function OfficialTip() {
  return (
    <section className="card p-5 flex items-start gap-3 text-sm text-[#a1a1aa]">
      <Smartphone size={20} className="text-[#22c55e] shrink-0 mt-0.5" />
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-white">Try Instagram&apos;s own button first</h2>
        <p>
          In the Instagram app, open your profile and tap <strong className="text-white">Followers</strong>. If you see <strong className="text-white">Flagged for review</strong>, tap it, look through the list, then tap <strong className="text-white">Remove all</strong>.
          It removes them all at once. Then use this app for the fakes it missed.
        </p>
        <p className="text-xs">
          Instagram offers this to public accounts, and not everyone has it yet. <a className="underline hover:text-white" href="https://help.instagram.com/1542122179895279" target="_blank" rel="noreferrer">Instagram&apos;s help page</a>
        </p>
      </div>
    </section>
  );
}
