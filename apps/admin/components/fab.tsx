// Floating Action Button component for admin UI
// Usage: <FloatingActionButton href="/payments/create" label="Add Payment" />

'use client';

import Link from 'next/link';
import { PlusIcon } from './nav-icons'; // Reuse existing icon component

interface FloatingActionButtonProps {
  /** Destination URL for the primary action */
  href: string;
  /** Optional accessible label */
  label?: string;
  /** Optional click handler if you need custom logic */
  onClick?: () => void;
}

export default function FloatingActionButton({ href, label = 'Add', onClick }: FloatingActionButtonProps) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="fixed bottom-6 right-6 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-surface shadow-lg transition-transform hover:scale-105"
      aria-label={label}
    >
      <PlusIcon className="h-6 w-6" />
    </Link>
  );
}
