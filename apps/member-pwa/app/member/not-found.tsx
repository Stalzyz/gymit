import Link from 'next/link';

export default function MemberNotFound() {
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
      <h1 className="mt-3 text-3xl font-semibold">Page not found</h1>
      <p className="mt-3 text-sm text-slate-400">
        That member page isn&apos;t available. Return to the member portal to continue.
      </p>
      <div className="mt-6">
        <Link href="/" className="button-primary">
          Back to member portal
        </Link>
      </div>
    </main>
  );
}
