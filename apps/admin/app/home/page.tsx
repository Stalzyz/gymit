'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';

const inputClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-2.5 text-sm text-slate-100 outline-none transition focus:border-accent';

export default function HomePage() {
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    company: '',
    projectType: 'Gym Management Setup',
    estimatedBudget: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  async function submitEnquiry(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const response = await fetch(
        'https://garage.grekam.in/api/v1/crm/public/leads/ws_default_admin',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: form.name.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
            company: form.company.trim() || 'Gym Enquiry',
            projectType: form.projectType.trim() || 'Gym Management Setup',
            source: 'WEBSITE',
            ...(form.estimatedBudget
              ? { estimatedBudget: Number(form.estimatedBudget) || 0 }
              : {}),
            notes: form.notes.trim() || 'Website enquiry from gymit.grekam.in/home',
          }),
        },
      );
      if (!response.ok) {
        throw new Error(`Unable to submit enquiry (${response.status})`);
      }
      setForm({
        name: '',
        phone: '',
        email: '',
        company: '',
        projectType: 'Gym Management Setup',
        estimatedBudget: '',
        notes: '',
      });
      setStatusMessage('Thank you! Your enquiry has been submitted. Our team will reach out shortly.');
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error ? cause.message : 'Unable to submit enquiry right now.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-surface text-slate-100">
      <nav className="border-b border-white/10 py-5">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <p className="text-xs uppercase tracking-[0.2em] text-accent">GYMIT</p>
            <p className="text-xs text-slate-500">Fitness Operating System</p>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <Link href="/login" className="text-slate-300 transition-colors hover:text-accent">
              Staff login
            </Link>
            <Link
              href="/register"
              className="rounded-full bg-accent px-4 py-2 font-semibold text-surface transition hover:opacity-90"
            >
              Start free trial
            </Link>
          </div>
        </div>
      </nav>

      <section className="mx-auto max-w-7xl px-6 py-14">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            The Complete Gym Management Platform
          </p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight md:text-6xl">
            Run Your Gym. Not Behind It.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-400">
            Everything you need to manage members, memberships, attendance, GST invoices,
            payments, trainers, and multi-branch operations — all from one connected platform.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-4 sm:flex-row">
            <Link
              href="/register"
              className="rounded-full bg-accent px-8 py-3 text-base font-semibold text-surface transition hover:opacity-90"
            >
              Get Started
            </Link>
            <a
              href="#enquiry"
              className="rounded-full border border-white/15 px-8 py-3 text-base font-semibold text-slate-200 transition hover:border-accent hover:text-accent"
            >
              Book a Demo
            </a>
          </div>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-panel p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">01 / Hero</p>
            <h2 className="mt-2 text-xl font-semibold">Built for Modern Gyms</h2>
            <p className="mt-2 text-sm text-slate-300">
              QR &amp; selfie attendance, automated renewals, member PWA, and multi-outlet control
              in one fast workspace.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-panel p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">02 / Problem</p>
            <h2 className="mt-2 text-xl font-semibold">Better Than Spreadsheets</h2>
            <p className="mt-2 text-sm text-slate-300">
              Stop juggling Excel sheets, missed renewal reminders, and manual receipts. GYMIT
              automates your front desk and billing.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-panel p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">03 / Platform</p>
            <h2 className="mt-2 text-xl font-semibold">One Connected Workspace</h2>
            <p className="mt-2 text-sm text-slate-300">
              Dedicated views for Gym Owners, Trainers, and Members with GST-ready themed invoices
              and UPI QR billing.
            </p>
          </div>
        </div>

        {/* Contact & Enquiry Form */}
        <div
          id="enquiry"
          className="mt-16 grid gap-8 rounded-3xl border border-white/10 bg-panel p-6 sm:p-10 lg:grid-cols-[1fr_1.3fr]"
        >
          <div className="space-y-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
              Contact &amp; Demo Enquiry
            </p>
            <h2 className="text-3xl font-bold">Ready to Run a Smarter Fitness Business?</h2>
            <p className="text-sm leading-6 text-slate-400">
              Reach out to our team for onboarding, custom multi-branch setup, or a live product
              walkthrough.
            </p>
            <dl className="space-y-3 border-t border-white/10 pt-5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Phone</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  <a href="tel:+919843199556" className="hover:text-accent">
                    9843199556
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Email</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  <a href="mailto:admin@grekam.in" className="hover:text-accent">
                    admin@grekam.in
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Location</dt>
                <dd className="mt-0.5 font-medium text-slate-100">
                  Coimbatore, Tamilnadu, India
                </dd>
              </div>
            </dl>
          </div>

          <form onSubmit={submitEnquiry} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm text-slate-300">
                Full name
                <input
                  className={inputClass}
                  required
                  placeholder="Arun Kumar"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
              <label className="text-sm text-slate-300">
                Phone
                <input
                  className={inputClass}
                  required
                  placeholder="+91 98765 43210"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </label>
              <label className="text-sm text-slate-300">
                Email
                <input
                  type="email"
                  className={inputClass}
                  required
                  placeholder="you@yourgym.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </label>
              <label className="text-sm text-slate-300">
                Gym / Company name
                <input
                  className={inputClass}
                  placeholder="Iron Core Fitness"
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                />
              </label>
              <label className="text-sm text-slate-300">
                Requirement / Plan
                <input
                  className={inputClass}
                  placeholder="Gym Management Setup"
                  value={form.projectType}
                  onChange={(e) => setForm({ ...form, projectType: e.target.value })}
                />
              </label>
              <label className="text-sm text-slate-300">
                Estimated budget (INR)
                <input
                  type="number"
                  min={0}
                  className={inputClass}
                  placeholder="12500"
                  value={form.estimatedBudget}
                  onChange={(e) => setForm({ ...form, estimatedBudget: e.target.value })}
                />
              </label>
            </div>
            <label className="block text-sm text-slate-300">
              Message / Notes
              <textarea
                rows={3}
                className={inputClass}
                placeholder="Tell us about your gym branches, trainers, or demo timing..."
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>

            {errorMessage ? <p className="text-sm text-rose-300">{errorMessage}</p> : null}
            {statusMessage ? <p className="text-sm text-emerald-300">{statusMessage}</p> : null}

            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-accent px-6 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:opacity-60"
            >
              {busy ? 'Sending enquiry…' : 'Send Enquiry'}
            </button>
          </form>
        </div>

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-slate-500">
          <span>GYMIT · Coimbatore, Tamilnadu, India</span>
          <div className="flex gap-4">
            <Link href="/login" className="hover:text-accent">
              Staff Login
            </Link>
            <Link href="/super-admin/login" className="hover:text-accent">
              Super Admin
            </Link>
          </div>
        </footer>
      </section>
    </main>
  );
}
