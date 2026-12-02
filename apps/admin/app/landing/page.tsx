'use client';

import Link from 'next/link';
import { useState } from 'react';

export default function LandingPage() {
  const [showLogin, setShowLogin] = useState(false);

  return (
    <main className="min-h-screen bg-surface text-slate-100">
      <nav className="border-b border-white/10 pb-6">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <p className="text-xs uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
              <p className="mt-1 text-xs text-slate-500">Platform console</p>
            </div>
            <div className="hidden sm:flex items-center gap-4">
              <Link href="/super-admin?section=home" className="text-slate-300 hover:text-accent transition-colors">
                Log in as Super Admin
              </Link>
              <Link href="/super-admin/login" className="text-slate-300 hover:text-accent transition-colors">
                Staff login
              </Link>
            </div>
          </div>
        </div>
      </nav>

      <section className="min-h-screen">
        <div className="max-w-7xl mx-auto px-6 py-12">
          <div className="text-center">
            <h1 className="text-5xl md:text-6xl font-bold tracking-tight mb-6">
              GYMIT — The Operating System for Your Fitness Business
            </h1>
            <p className="text-lg md:text-xl text-slate-400 mb-8 max-w-2xl mx-auto">
              Complete gym management platform. From member onboarding to payments, attendance, trainers and business growth.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
            <!-- HERO Card -->
            <div className="bg-panel rounded-2xl p-6 hover:bg-slate-900 transition-colors">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded bg-accent/10 flex items-center justify-center">
                  <svg className="w-6 h-6 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M12 2v20M2 12h20M4.93 4.93l2.83 2.83a1 1 0 0 1 1.42 0l2.12-2.12a1 1 0 1 1 1.42 1.42L12 7.07l-5.06 5.06a1 1 0 0 1-1.42 0l-2.12-2.12a1 1 0 0 1 0-1.42z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-xl font-medium text-slate-100 mb-1">01 / HERO</h3>
                  <p className="text-slate-300 text-sm">
                    Eyebrow: THE COMPLETE GYM MANAGEMENT PLATFORM<br/>
                    # Run Your Gym. Not Behind It.<br/>
                    Everything you need to manage members, memberships, attendance, payments, trainers and daily operations — all from one powerful platform.
                  </p>
                </div>
              </div>
            </div>

            <!-- PROBLEM Card -->
            <div className="bg-panel rounded-2xl p-6 hover:bg-slate-900 transition-colors">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded bg-accent/10 flex items-center justify-center">
                  <svg className="w-6 h-6 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="15" x2="15" y2="9" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-xl font-medium text-slate-100 mb-1">02 / THE PROBLEM</h3>
                  <p className="text-slate-300 text-sm">
                    Your gym deserves better than spreadsheets. Managing memberships, payments, attendance, staff and reports can become overwhelming. GYMIT brings everything together.
                  </p>
                </div>
              </div>
            </div>

            <!-- ONE PLATFORM Card -->
            <div className="bg-panel rounded-2xl p-6 hover:bg-slate-900 transition-colors">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded bg-accent/10 flex items-center justify-center">
                  <svg className="w-6 h-6 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                    <line x1="3" y1="9" x2="21" y2="9" />
                    <line x1="9" y1="21" x2="21" y2="3" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-xl font-medium text-slate-100 mb-1">03 / ONE PLATFORM</h3>
                  <p className="text-slate-300 text-sm">
                    One connected workspace to manage your entire fitness business — from the front desk to the management office.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <!-- CTA Section -->
          <div className="mt-12 text-center">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">Ready to Run a Smarter Fitness Business?</h2>
            <p className="text-slate-400 mb-8 max-w-2xl mx-auto">
              Bring your members, team, payments and operations together with GYMIT.
            </p>

            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Link href="/super-admin?section=home" className="rounded-full bg-accent px-8 py-3 text-lg font-semibold text-surface hover:bg-opacity-90 transition-colors">
                Get Started
              </Link>
              <Link href="/super-admin/login" className="rounded-full border border-white/10 px-8 py-3 text-lg font-semibold text-slate-300 hover:text-accent transition-colors">
                Book a Demo
              </Link>
            </div>

            <div className="mt-6 text-sm text-slate-500">
              <span>Already have an account? </span>
              <a href="/super-admin/login" className="font-medium text-accent hover:underline">Login</a>
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
