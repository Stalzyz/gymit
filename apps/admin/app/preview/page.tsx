import Link from 'next/link';

const METRICS = [
  { label: 'Active members', value: '—', hint: 'Loaded after sign-in' },
  { label: 'Check-ins today', value: '—', hint: 'Loaded after sign-in' },
  { label: 'Active trainers', value: '—', hint: 'Loaded after sign-in' },
  { label: 'Monthly revenue', value: '—', hint: 'Loaded after sign-in' },
];

const SECTIONS = [
  { id: 'members', title: 'Members', description: 'Search, profile, medical notes and membership history.' },
  { id: 'plans', title: 'Plans', description: 'Membership plans and immutable price versions.' },
  { id: 'memberships', title: 'Memberships', description: 'Activate, renew, freeze and cancel member plans.' },
  { id: 'attendance', title: 'Attendance', description: 'Check-ins, check-outs and daily attendance reports.' },
  { id: 'inside-now', title: 'Inside now', description: 'Who is currently checked in, scoped by outlet.' },
  { id: 'devices', title: 'Devices', description: 'Attendance device adapters and test events.' },
  { id: 'trainers', title: 'Trainers', description: 'Trainer profiles, availability and assignments.' },
  { id: 'classes', title: 'Classes', description: 'Class schedules, bookings and waitlists.' },
  { id: 'workout-plans', title: 'Workout plans', description: 'Exercise libraries and assigned workout plans.' },
  { id: 'diet-plans', title: 'Diet plans', description: 'Meal plans and member assignments.' },
  { id: 'automation', title: 'Automation', description: 'Workflows, schedules and execution history.' },
];

const AFTER_SIGN_IN = [
  { href: '/login?next=%2Fmembers', label: 'Open Members', description: 'Requires a staff session' },
  { href: '/login?next=%2Fattendance', label: 'Open Attendance', description: 'Requires a staff session' },
  { href: '/login?next=%2Ffitness%2Ftrainers', label: 'Open Trainers', description: 'Requires a staff session' },
  { href: '/super-admin/login', label: 'Platform console', description: 'Separate Super Admin sign-in' },
];

export const dynamic = 'force-dynamic';

export default function PreviewPage() {
  return (
    <div className="space-y-6 pb-10">
      <section aria-label="Preview metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {METRICS.map((metric) => (
          <article key={metric.label} className="rounded-2xl border border-white/10 bg-panel p-4">
            <p className="text-xs uppercase tracking-wider text-slate-500">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-300">{metric.value}</p>
            <p className="mt-1 text-[11px] text-slate-600">{metric.hint}</p>
          </article>
        ))}
      </section>

      <section aria-label="Preview sections" className="grid gap-4 lg:grid-cols-2">
        {SECTIONS.map((section) => (
          <article
            key={section.id}
            id={section.id}
            className="scroll-mt-6 rounded-2xl border border-white/10 bg-panel p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-medium">{section.title}</h2>
                <p className="mt-1 text-sm text-slate-400">{section.description}</p>
              </div>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-500">
                Preview
              </span>
            </div>
            <div className="mt-5 rounded-xl border border-dashed border-white/10 bg-surface/40 px-4 py-8 text-center">
              <p className="text-sm text-slate-500">No {section.title.toLowerCase()} records are loaded in preview.</p>
              <p className="mt-1 text-xs text-slate-600">Sign in to load real, organization-scoped data.</p>
            </div>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-white/10 bg-panel p-5">
        <h2 className="text-lg font-medium">Available after sign-in</h2>
        <p className="mt-1 text-sm text-slate-400">
          These links return to the normal sign-in flow. No session or data is created by the preview.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {AFTER_SIGN_IN.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-xl border border-white/10 px-4 py-3 transition hover:border-accent"
            >
              <p className="text-sm font-medium text-slate-200">{item.label}</p>
              <p className="mt-1 text-xs text-slate-500">{item.description}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
